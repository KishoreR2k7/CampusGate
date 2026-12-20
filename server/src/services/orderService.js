import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { getNow } from '../utils/demoClock.js';
import { haversine } from '../utils/geo.js';
import { quote, quoteAllModes } from './pricingService.js';
import { computeSlotTimestamps, listWindowSlots } from './windowService.js';

export class OrderServiceError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    if (details) this.details = details;
  }
}

export async function findComboAlternatives(campusId, selectedRestaurants = [], excludeIds = []) {
  const anchor = selectedRestaurants[0] || null;
  const excludeSet = new Set([
    ...selectedRestaurants.map((r) => Number(r.id)),
    ...excludeIds.map((id) => Number(id)),
  ]);

  const [campRows] = await pool.query(`SELECT gate_lat, gate_lng FROM campuses WHERE id = ? LIMIT 1`, [
    campusId,
  ]);
  const gate = campRows[0];

  const [rows] = await pool.query(
    `SELECT r.id, r.name, r.cuisine, r.veg_only, r.lat, r.lng, r.rating
     FROM campus_restaurants cr
     INNER JOIN restaurants r ON r.id = cr.restaurant_id
     WHERE cr.campus_id = ? AND cr.approved = TRUE
     ORDER BY r.rating DESC, r.id ASC`,
    [campusId]
  );

  const candidates = rows
    .filter((r) => !excludeSet.has(Number(r.id)))
    .map((r) => {
      const distFromAnchor = anchor
        ? haversine(anchor.lat, anchor.lng, Number(r.lat), Number(r.lng))
        : gate
        ? haversine(Number(gate.gate_lat), Number(gate.gate_lng), Number(r.lat), Number(r.lng))
        : 0;
      return {
        id: Number(r.id),
        name: r.name,
        cuisine: r.cuisine,
        vegOnly: Boolean(r.veg_only),
        rating: Number(r.rating),
        distanceKm: distFromAnchor,
      };
    });

  const withinLimit = anchor ? candidates.filter((c) => c.distanceKm <= 1.5) : candidates;
  const list = (withinLimit.length > 0 ? withinLimit : candidates)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 3);

  return list;
}

export async function loadPricingConfigForCampus(campusId) {
  const [rows] = await pool.query(
    `SELECT * FROM economics_config WHERE campus_id = ? OR campus_id IS NULL ORDER BY campus_id DESC LIMIT 1`,
    [campusId || null]
  );
  const econ = rows[0] || {};
  return {
    baseDelivery: 40,
    platformFee: econ.platform_fee_net ? Math.round(Number(econ.platform_fee_net) * 1.18 * 100) / 100 : 17.58,
    nudgeDiscount: econ.nudge_discount !== undefined ? Number(econ.nudge_discount) : 10,
  };
}

/**
 * Resolves authoritative menu_items and restaurants from MySQL (never trusting client prices).
 */
export async function resolveAndValidateCartItems(campusId, clientItems) {
  if (!Array.isArray(clientItems) || clientItems.length === 0) {
    throw new OrderServiceError(400, 'EMPTY_CART', 'Cart has no items');
  }

  const itemIds = Array.from(new Set(clientItems.map((i) => Number(i.itemId))));
  const [menuRows] = await pool.query(
    `SELECT m.id, m.restaurant_id, m.name, m.price, m.available,
            r.name AS restaurant_name, r.lat, r.lng,
            cr.approved
     FROM menu_items m
     INNER JOIN restaurants r ON r.id = m.restaurant_id
     LEFT JOIN campus_restaurants cr ON cr.restaurant_id = r.id AND cr.campus_id = ?
     WHERE m.id IN (?)`,
    [campusId, itemIds]
  );

  const menuById = new Map(menuRows.map((m) => [Number(m.id), m]));
  const resolvedItems = [];
  const restMap = new Map();

  for (const ci of clientItems) {
    const dbItem = menuById.get(Number(ci.itemId));
    if (!dbItem) {
      throw new OrderServiceError(404, 'MENU_ITEM_NOT_FOUND', `Menu item ${ci.itemId} not found`);
    }
    if (Number(dbItem.restaurant_id) !== Number(ci.restaurantId)) {
      throw new OrderServiceError(400, 'RESTAURANT_ITEM_MISMATCH', `Item ${ci.itemId} does not belong to restaurant ${ci.restaurantId}`);
    }
    if (!dbItem.available) {
      const alternatives = await findComboAlternatives(campusId, [], [dbItem.restaurant_id]);
      throw new OrderServiceError(400, 'ITEM_UNAVAILABLE', `${dbItem.name} is currently unavailable`, {
        alternatives,
        unavailableRestaurantName: dbItem.restaurant_name,
      });
    }
    if (!dbItem.approved) {
      const alternatives = await findComboAlternatives(campusId, [], [dbItem.restaurant_id]);
      throw new OrderServiceError(
        403,
        'RESTAURANT_NOT_APPROVED',
        `${dbItem.restaurant_name} is closed or not approved for this campus. Try a nearby approved kitchen instead.`,
        {
          alternatives,
          unavailableRestaurantName: dbItem.restaurant_name,
        }
      );
    }

    resolvedItems.push({
      itemId: Number(dbItem.id),
      restaurantId: Number(dbItem.restaurant_id),
      name: dbItem.name,
      price: Number(dbItem.price),
      qty: Number(ci.qty),
    });

    if (!restMap.has(Number(dbItem.restaurant_id))) {
      restMap.set(Number(dbItem.restaurant_id), {
        id: Number(dbItem.restaurant_id),
        name: dbItem.restaurant_name,
        lat: Number(dbItem.lat),
        lng: Number(dbItem.lng),
      });
    }
  }

  const restaurants = Array.from(restMap.values());
  if (restaurants.length > 3) {
    throw new OrderServiceError(400, 'MAX_RESTAURANTS_EXCEEDED', 'Maximum 3 restaurants allowed per order');
  }

  return { resolvedItems, restaurants };
}

export async function quoteComboAllModes(campusId, clientItems) {
  const { resolvedItems, restaurants } = await resolveAndValidateCartItems(campusId, clientItems);
  const config = await loadPricingConfigForCampus(campusId);
  const quotes = quoteAllModes({
    items: resolvedItems,
    restaurants,
    config,
  });

  let alternatives = [];
  if (!quotes.combo_run?.eligible && restaurants.length >= 2) {
    alternatives = await findComboAlternatives(campusId, [restaurants[0]], restaurants.slice(1).map((r) => r.id));
  }

  return {
    ...quotes,
    items: resolvedItems,
    restaurants,
    config,
    alternatives,
  };
}

export async function createOrder(studentId, campusId, payload) {
  const { mode, windowInstanceId, squadId, items } = payload;
  const { resolvedItems, restaurants } = await resolveAndValidateCartItems(campusId, items);
  const config = await loadPricingConfigForCampus(campusId);

  const serverQuote = quote({
    items: resolvedItems,
    mode,
    restaurants,
    config,
  });

  if (!serverQuote.eligible) {
    throw new OrderServiceError(400, 'ORDER_INELIGIBLE', serverQuote.reasons[0] || 'Order is not eligible');
  }

  if (mode === 'window') {
    if (!windowInstanceId) {
      throw new OrderServiceError(400, 'WINDOW_REQUIRED', 'Select a Campus Gate window slot');
    }
    const [wiRows] = await pool.query(
      `SELECT wi.id, wi.date, wi.status, w.campus_id, w.start_time, w.end_time, w.cutoff_minutes
       FROM window_instances wi
       INNER JOIN windows w ON w.id = wi.window_id
       WHERE wi.id = ? LIMIT 1`,
      [windowInstanceId]
    );
    if (wiRows.length === 0) {
      throw new OrderServiceError(404, 'WINDOW_NOT_FOUND', 'Window slot not found');
    }
    const wi = wiRows[0];
    if (Number(wi.campus_id) !== Number(campusId)) {
      throw new OrderServiceError(403, 'FORBIDDEN_CAMPUS_WINDOW', 'Window slot belongs to another campus');
    }

    const now = getNow();
    const { cutoffAt } = computeSlotTimestamps(wi.date, wi.start_time, wi.end_time, wi.cutoff_minutes);
    if (wi.status !== 'open' || now.getTime() > cutoffAt.getTime()) {
      const slots = await listWindowSlots(campusId, now);
      const nextWindow = slots.find((s) => s.eligible && Number(s.id) !== Number(windowInstanceId)) || null;
      const suggestionText = nextWindow
        ? ` Next open slot: ${nextWindow.label} (${nextWindow.date}).`
        : ' Try Combo Run (outside window) or check upcoming slots.';
      throw new OrderServiceError(
        409,
        'WINDOW_CUTOFF_PASSED',
        `Order cut-off passed (${wi.cutoff_minutes} minutes before window start).${suggestionText}`,
        { nextWindow, cutoffMinutes: Number(wi.cutoff_minutes) }
      );
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const paymentRef = `UPI-${Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const tempQr = `PENDING-${crypto.randomUUID()}`;

    const [ordRes] = await conn.query(
      `INSERT INTO orders (user_id, campus_id, window_instance_id, squad_id, mode, status, subtotal, delivery_fee, platform_fee, discount, total, otp, qr_token, payment_ref)
       VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        studentId,
        campusId,
        mode === 'window' ? windowInstanceId : null,
        squadId || null,
        mode,
        serverQuote.subtotal,
        serverQuote.deliveryFee,
        serverQuote.platformFee,
        serverQuote.discount,
        serverQuote.total,
        otp,
        tempQr,
        paymentRef,
      ]
    );

    const orderId = ordRes.insertId;
    const qrToken = jwt.sign({ orderId }, env.jwtSecret, { expiresIn: '48h' });

    await conn.query(`UPDATE orders SET qr_token = ? WHERE id = ?`, [qrToken, orderId]);

    for (const it of resolvedItems) {
      await conn.query(
        `INSERT INTO order_items (order_id, restaurant_id, menu_item_id, name_snapshot, price_snapshot, qty)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, it.restaurantId, it.itemId, it.name, it.price, it.qty]
      );
    }

    for (const r of restaurants) {
      await conn.query(
        `INSERT INTO combo_legs (order_id, restaurant_id, run_id, status) VALUES (?, ?, NULL, 'pending')`,
        [orderId, r.id]
      );
    }

    await conn.commit();

    return {
      order: {
        id: orderId,
        status: 'paid',
        mode,
        windowInstanceId: mode === 'window' ? windowInstanceId : null,
        subtotal: serverQuote.subtotal,
        deliveryFee: serverQuote.deliveryFee,
        platformFee: serverQuote.platformFee,
        discount: serverQuote.discount,
        total: serverQuote.total,
        savingsVsSeparate: serverQuote.savingsVsSeparate,
        otp,
        qrToken,
        paymentRef,
        legsCount: restaurants.length,
      },
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getOrderByIdForStudent(orderId, studentId) {
  const [rows] = await pool.query(
    `SELECT o.*, c.gate_name FROM orders o INNER JOIN campuses c ON c.id = o.campus_id WHERE o.id = ? LIMIT 1`,
    [orderId]
  );
  if (rows.length === 0) {
    throw new OrderServiceError(404, 'ORDER_NOT_FOUND', 'Order not found');
  }
  const order = rows[0];
  if (Number(order.user_id) !== Number(studentId)) {
    throw new OrderServiceError(403, 'FORBIDDEN_ORDER', 'You can only view your own orders');
  }

  const [legs] = await pool.query(
    `SELECT cl.*, r.name AS restaurant_name FROM combo_legs cl INNER JOIN restaurants r ON r.id = cl.restaurant_id WHERE cl.order_id = ?`,
    [orderId]
  );
  const [items] = await pool.query(`SELECT * FROM order_items WHERE order_id = ?`, [orderId]);

  return { order, legs, items };
}
