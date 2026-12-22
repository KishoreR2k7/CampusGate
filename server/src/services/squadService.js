import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { emitToRoom } from '../realtime/socket.js';
import { createOrder, loadPricingConfigForCampus, resolveAndValidateCartItems } from './orderService.js';
import { quote } from './pricingService.js';
import { computeSlotTimestamps } from './windowService.js';

export const MAX_SQUAD_MEMBERS = 8;

export class SquadServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function getInitials(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function generateInviteCode() {
  return `SQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function parseDraftItems(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function resolveSquadRow(squadId) {
  const [rows] = await pool.query(
    `SELECT s.*, wi.date AS window_date, wi.status AS window_status,
            w.label AS window_label, w.start_time, w.end_time, w.cutoff_minutes
     FROM squads s
     INNER JOIN window_instances wi ON wi.id = s.window_instance_id
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE s.id = ?
     LIMIT 1`,
    [squadId]
  );
  return rows[0] || null;
}

export async function listMySquads(studentId, campusId) {
  const [rows] = await pool.query(
    `SELECT s.id, s.name, s.invite_code, s.owner_id, s.window_instance_id, s.lock_at, s.status,
            w.label AS window_label, wi.date AS window_date, wi.status AS window_status,
            w.start_time, w.end_time,
            (SELECT COUNT(*) FROM squad_members sm2 WHERE sm2.squad_id = s.id) AS member_count,
            (SELECT COUNT(*) FROM orders o WHERE o.squad_id = s.id AND o.status != 'cancelled') AS paid_count,
            (SELECT o2.id FROM orders o2 WHERE o2.squad_id = s.id AND o2.user_id = ? AND o2.status != 'cancelled' LIMIT 1) AS my_order_id
     FROM squad_members sm
     INNER JOIN squads s ON s.id = sm.squad_id
     INNER JOIN window_instances wi ON wi.id = s.window_instance_id
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE sm.user_id = ? AND s.campus_id = ?
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT 20`,
    [studentId, studentId, campusId]
  );

  return rows.map((r) => {
    const lockAtDate = r.lock_at ? new Date(r.lock_at) : null;
    const isLocked =
      r.status !== 'open' ||
      r.window_status !== 'open' ||
      (lockAtDate ? Date.now() > lockAtDate.getTime() : false);

    return {
      id: Number(r.id),
      name: r.name,
      inviteCode: r.invite_code,
      ownerId: Number(r.owner_id),
      windowInstanceId: Number(r.window_instance_id),
      windowLabel: r.window_label,
      lockAt: lockAtDate ? lockAtDate.toISOString() : null,
      isLocked,
      status: r.status,
      memberCount: Number(r.member_count || 0),
      paidCount: Number(r.paid_count || 0),
      myPaid: Boolean(r.my_order_id),
    };
  });
}

export async function createSquad(studentId, campusId, { name, windowInstanceId }) {
  const [wiRows] = await pool.query(
    `SELECT wi.id, wi.date, wi.status, w.campus_id, w.label, w.start_time, w.end_time, w.cutoff_minutes
     FROM window_instances wi
     INNER JOIN windows w ON w.id = wi.window_id
     WHERE wi.id = ? LIMIT 1`,
    [windowInstanceId]
  );
  if (wiRows.length === 0) {
    throw new SquadServiceError(404, 'WINDOW_NOT_FOUND', 'Window slot not found');
  }
  const wi = wiRows[0];
  if (Number(wi.campus_id) !== Number(campusId)) {
    throw new SquadServiceError(403, 'FORBIDDEN_CAMPUS_WINDOW', 'Window belongs to another campus');
  }

  const { cutoffAt } = computeSlotTimestamps(wi.date, wi.start_time, wi.end_time, wi.cutoff_minutes);
  if (wi.status !== 'open' || Date.now() > cutoffAt.getTime()) {
    throw new SquadServiceError(
      409,
      'WINDOW_CUTOFF_PASSED',
      'Cannot start a squad after the window cut-off has passed'
    );
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let squadId = null;
    let inviteCode = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generateInviteCode();
      try {
        const [ins] = await conn.query(
          `INSERT INTO squads (campus_id, owner_id, window_instance_id, name, invite_code, lock_at, status)
           VALUES (?, ?, ?, ?, ?, ?, 'open')`,
          [campusId, studentId, windowInstanceId, name.trim(), candidate, cutoffAt]
        );
        squadId = ins.insertId;
        inviteCode = candidate;
        break;
      } catch (err) {
        if ((err.code !== 'ER_DUP_ENTRY' && err.code !== '23505') || attempt === 4) throw err;
      }
    }

    await conn.query(
      `INSERT INTO squad_members (squad_id, user_id, draft_items_json) VALUES (?, ?, ?)`,
      [squadId, studentId, JSON.stringify([])]
    );

    await conn.commit();

    return {
      id: Number(squadId),
      name: name.trim(),
      inviteCode,
      campusId: Number(campusId),
      windowInstanceId: Number(windowInstanceId),
      lockAt: cutoffAt.toISOString(),
      status: 'open',
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getSquadDetails(squadId, studentId, campusId, { requireMember = true } = {}) {
  const squad = await resolveSquadRow(squadId);
  if (!squad) {
    throw new SquadServiceError(404, 'SQUAD_NOT_FOUND', 'Squad not found');
  }
  if (Number(squad.campus_id) !== Number(campusId)) {
    throw new SquadServiceError(403, 'FORBIDDEN_CAMPUS_SQUAD', 'Squad belongs to another campus');
  }

  const [memberRows] = await pool.query(
    `SELECT sm.user_id, sm.draft_items_json, sm.joined_at,
            u.name, u.room_no, hb.name AS block_name
     FROM squad_members sm
     INNER JOIN users u ON u.id = sm.user_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     WHERE sm.squad_id = ?
     ORDER BY sm.joined_at ASC, sm.user_id ASC`,
    [squadId]
  );

  if (requireMember && !memberRows.some((m) => Number(m.user_id) === Number(studentId))) {
    throw new SquadServiceError(403, 'NOT_SQUAD_MEMBER', 'Join this squad with its invite link first');
  }

  const [orderRows] = await pool.query(
    `SELECT id, user_id, status, subtotal, delivery_fee, platform_fee, discount, total, otp, payment_ref, created_at
     FROM orders
     WHERE squad_id = ? AND status != 'cancelled'
     ORDER BY id DESC`,
    [squadId]
  );
  const orderByUserId = new Map();
  for (const o of orderRows) {
    if (!orderByUserId.has(Number(o.user_id))) {
      orderByUserId.set(Number(o.user_id), o);
    }
  }

  const orderIds = Array.from(orderByUserId.values()).map((o) => o.id);
  const orderItemsByOrderId = new Map();
  if (orderIds.length > 0) {
    const [oiRows] = await pool.query(
      `SELECT oi.order_id, oi.restaurant_id, oi.menu_item_id, oi.name_snapshot, oi.price_snapshot, oi.qty,
              r.name AS restaurant_name
       FROM order_items oi
       INNER JOIN restaurants r ON r.id = oi.restaurant_id
       WHERE oi.order_id IN (?)`,
      [orderIds]
    );
    for (const oi of oiRows) {
      const list = orderItemsByOrderId.get(Number(oi.order_id)) || [];
      list.push({
        restaurantId: Number(oi.restaurant_id),
        restaurantName: oi.restaurant_name,
        itemId: Number(oi.menu_item_id),
        name: oi.name_snapshot,
        price: Number(oi.price_snapshot),
        qty: Number(oi.qty),
      });
      orderItemsByOrderId.set(Number(oi.order_id), list);
    }
  }

  // Resolve menu items for any unpaid draft carts in one query
  const draftItemIds = new Set();
  for (const m of memberRows) {
    if (!orderByUserId.has(Number(m.user_id))) {
      for (const di of parseDraftItems(m.draft_items_json)) {
        if (di?.itemId) draftItemIds.add(Number(di.itemId));
      }
    }
  }

  const menuLookup = new Map();
  if (draftItemIds.size > 0) {
    const [mRows] = await pool.query(
      `SELECT m.id, m.restaurant_id, m.name, m.price, r.name AS restaurant_name, r.lat, r.lng
       FROM menu_items m
       INNER JOIN restaurants r ON r.id = m.restaurant_id
       WHERE m.id IN (?)`,
      [Array.from(draftItemIds)]
    );
    for (const r of mRows) {
      menuLookup.set(Number(r.id), r);
    }
  }

  const config = await loadPricingConfigForCampus(campusId);
  const { startsAt, endsAt, cutoffAt } = computeSlotTimestamps(
    squad.window_date,
    squad.start_time,
    squad.end_time,
    squad.cutoff_minutes
  );
  const lockAt = squad.lock_at ? new Date(squad.lock_at) : cutoffAt;
  const nowMs = Date.now();
  const isLocked = squad.status !== 'open' || squad.window_status !== 'open' || nowMs > lockAt.getTime();
  const secondsToLock = Math.max(0, Math.floor((lockAt.getTime() - nowMs) / 1000));

  let paidCount = 0;
  let squadTotal = 0;

  const members = memberRows.map((m) => {
    const uid = Number(m.user_id);
    const paidOrder = orderByUserId.get(uid) || null;
    const roomLabel = m.block_name
      ? `${m.block_name} · ${m.room_no || 'Room'}`
      : m.room_no || 'Hostel';

    if (paidOrder) {
      paidCount += 1;
      const items = orderItemsByOrderId.get(Number(paidOrder.id)) || [];
      const shareAmount = Number(paidOrder.total);
      squadTotal = Math.round((squadTotal + shareAmount) * 100) / 100;

      return {
        userId: uid,
        name: m.name,
        initials: getInitials(m.name),
        room: roomLabel,
        joinedAt: m.joined_at,
        paid: true,
        items,
        quote: {
          subtotal: Number(paidOrder.subtotal),
          deliveryFee: Number(paidOrder.delivery_fee),
          platformFee: Number(paidOrder.platform_fee),
          discount: Number(paidOrder.discount),
          total: shareAmount,
          eligible: true,
          reasons: [],
        },
        shareAmount,
        order: {
          id: Number(paidOrder.id),
          status: paidOrder.status,
          total: shareAmount,
          otp: paidOrder.otp,
          paymentRef: paidOrder.payment_ref,
          createdAt: paidOrder.created_at,
        },
      };
    }

    const rawDraft = parseDraftItems(m.draft_items_json);
    const items = [];
    const restMap = new Map();
    for (const di of rawDraft) {
      const dbMenu = menuLookup.get(Number(di.itemId));
      if (!dbMenu) continue;
      items.push({
        restaurantId: Number(dbMenu.restaurant_id),
        restaurantName: dbMenu.restaurant_name,
        itemId: Number(dbMenu.id),
        name: dbMenu.name,
        price: Number(dbMenu.price),
        qty: Math.max(1, Number(di.qty || 1)),
      });
      if (!restMap.has(Number(dbMenu.restaurant_id))) {
        restMap.set(Number(dbMenu.restaurant_id), {
          id: Number(dbMenu.restaurant_id),
          name: dbMenu.restaurant_name,
          lat: Number(dbMenu.lat),
          lng: Number(dbMenu.lng),
        });
      }
    }

    let memberQuote = null;
    let shareAmount = 0;
    if (items.length > 0) {
      memberQuote = quote({
        items,
        mode: 'window',
        restaurants: Array.from(restMap.values()),
        config,
      });
      shareAmount = memberQuote.total;
      squadTotal = Math.round((squadTotal + shareAmount) * 100) / 100;
    }

    return {
      userId: uid,
      name: m.name,
      initials: getInitials(m.name),
      room: roomLabel,
      joinedAt: m.joined_at,
      paid: false,
      items,
      quote: memberQuote,
      shareAmount,
      order: null,
    };
  });

  return {
    id: Number(squad.id),
    name: squad.name,
    inviteCode: squad.invite_code,
    ownerId: Number(squad.owner_id),
    campusId: Number(squad.campus_id),
    windowInstanceId: Number(squad.window_instance_id),
    windowLabel: squad.window_label,
    windowStartsAt: startsAt.toISOString(),
    windowEndsAt: endsAt.toISOString(),
    lockAt: lockAt.toISOString(),
    secondsToLock,
    isLocked,
    status: squad.status,
    maxMembers: MAX_SQUAD_MEMBERS,
    members,
    totals: {
      memberCount: members.length,
      paidCount,
      unpaidCount: members.length - paidCount,
      squadTotal,
    },
  };
}

export async function joinSquadByCode(inviteCode, studentId, campusId) {
  const normalizedCode = String(inviteCode || '').trim().toUpperCase();
  const [sqRows] = await pool.query(
    `SELECT s.*, wi.status AS window_status
     FROM squads s
     INNER JOIN window_instances wi ON wi.id = s.window_instance_id
     WHERE UPPER(s.invite_code) = ?
     LIMIT 1`,
    [normalizedCode]
  );

  if (sqRows.length === 0) {
    throw new SquadServiceError(404, 'SQUAD_NOT_FOUND', 'Squad invite code not found');
  }
  const squadRow = sqRows[0];

  if (Number(squadRow.campus_id) !== Number(campusId)) {
    throw new SquadServiceError(
      403,
      'FORBIDDEN_CAMPUS_SQUAD',
      'Only students from the same campus can join this squad'
    );
  }

  const lockAt = squadRow.lock_at ? new Date(squadRow.lock_at) : null;
  if (
    squadRow.status !== 'open' ||
    squadRow.window_status !== 'open' ||
    (lockAt && Date.now() > lockAt.getTime())
  ) {
    throw new SquadServiceError(
      409,
      'SQUAD_LOCKED',
      'Squad lock time (cut-off) has passed — joining is closed'
    );
  }

  const conn = await pool.getConnection();
  let joinedNew = false;
  try {
    await conn.beginTransaction();

    const [existing] = await conn.query(
      `SELECT 1 FROM squad_members WHERE squad_id = ? AND user_id = ? LIMIT 1`,
      [squadRow.id, studentId]
    );

    if (existing.length === 0) {
      await conn.query(`SELECT id FROM squads WHERE id = ? FOR UPDATE`, [squadRow.id]);
      const [cntRows] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM squad_members WHERE squad_id = ?`,
        [squadRow.id]
      );
      if (Number(cntRows[0].cnt) >= MAX_SQUAD_MEMBERS) {
        throw new SquadServiceError(
          409,
          'SQUAD_FULL',
          `Squad already has the maximum ${MAX_SQUAD_MEMBERS} members`
        );
      }
      await conn.query(
        `INSERT INTO squad_members (squad_id, user_id, draft_items_json) VALUES (?, ?, ?)`,
        [squadRow.id, studentId, JSON.stringify([])]
      );
      joinedNew = true;
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const squad = await getSquadDetails(squadRow.id, studentId, campusId);
  if (joinedNew) {
    emitToRoom(`squad:${squad.id}`, 'squad:updated', {
      squad,
      reason: 'member_joined',
      actorId: Number(studentId),
    });
  }
  return { squad };
}

export async function updateMySquadItems(squadId, studentId, campusId, rawItems = []) {
  const current = await getSquadDetails(squadId, studentId, campusId);
  const me = current.members.find((m) => Number(m.userId) === Number(studentId));

  if (me?.paid) {
    throw new SquadServiceError(409, 'ALREADY_PAID', 'You have already paid your share in this squad');
  }
  if (current.isLocked) {
    throw new SquadServiceError(409, 'SQUAD_LOCKED', 'Squad lock time has passed; items cannot be edited');
  }

  let compactItems = [];
  if (rawItems.length > 0) {
    const { resolvedItems } = await resolveAndValidateCartItems(campusId, rawItems);
    compactItems = resolvedItems.map((it) => ({
      restaurantId: it.restaurantId,
      itemId: it.itemId,
      qty: it.qty,
    }));
  }

  await pool.query(
    `UPDATE squad_members SET draft_items_json = ? WHERE squad_id = ? AND user_id = ?`,
    [JSON.stringify(compactItems), squadId, studentId]
  );

  const squad = await getSquadDetails(squadId, studentId, campusId);
  emitToRoom(`squad:${squad.id}`, 'squad:updated', {
    squad,
    reason: 'items_updated',
    actorId: Number(studentId),
  });

  return { squad };
}

export async function payMySquadShare(squadId, studentId, campusId, optionalItems) {
  const current = await getSquadDetails(squadId, studentId, campusId);
  const me = current.members.find((m) => Number(m.userId) === Number(studentId));

  if (me?.paid) {
    throw new SquadServiceError(409, 'ALREADY_PAID', 'You have already paid your share in this squad');
  }
  if (current.isLocked) {
    throw new SquadServiceError(409, 'SQUAD_LOCKED', 'Squad lock time (window cut-off) has passed');
  }

  let itemsToOrder = me?.items || [];
  if (Array.isArray(optionalItems) && optionalItems.length > 0) {
    const updated = await updateMySquadItems(squadId, studentId, campusId, optionalItems);
    const updatedMe = updated.squad.members.find((m) => Number(m.userId) === Number(studentId));
    itemsToOrder = updatedMe?.items || [];
  }

  if (!itemsToOrder || itemsToOrder.length === 0) {
    throw new SquadServiceError(400, 'EMPTY_SQUAD_ITEMS', 'Add at least one item before paying your share');
  }

  const orderRes = await createOrder(studentId, campusId, {
    mode: 'window',
    windowInstanceId: current.windowInstanceId,
    squadId: current.id,
    paymentMethod: 'upi_simulated',
    items: itemsToOrder.map((it) => ({
      restaurantId: it.restaurantId,
      itemId: it.itemId,
      qty: it.qty,
    })),
  });

  const squad = await getSquadDetails(squadId, studentId, campusId);
  emitToRoom(`squad:${squad.id}`, 'squad:updated', {
    squad,
    reason: 'member_paid',
    actorId: Number(studentId),
  });

  return { order: orderRes.order, squad };
}
