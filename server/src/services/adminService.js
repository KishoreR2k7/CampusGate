import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { getMcp } from '../mcp/index.js';
import { audit } from '../utils/audit.js';

export class AdminServiceError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

// ---------- A1: Campuses & Hostel Blocks ----------

export async function listCampusesAdmin() {
  const [campuses] = await pool.query(`SELECT * FROM campuses ORDER BY id ASC`);
  const [blocks] = await pool.query(`SELECT * FROM hostel_blocks ORDER BY campus_id ASC, id ASC`);
  const [windows] = await pool.query(`SELECT * FROM windows ORDER BY campus_id ASC, id ASC`);
  const [userCounts] = await pool.query(
    `SELECT campus_id, COUNT(*) AS cnt FROM users WHERE campus_id IS NOT NULL GROUP BY campus_id`
  );

  const countMap = new Map(userCounts.map((u) => [Number(u.campus_id), Number(u.cnt)]));
  const blocksByCampus = new Map();
  for (const b of blocks) {
    const list = blocksByCampus.get(Number(b.campus_id)) || [];
    list.push({
      id: Number(b.id),
      campusId: Number(b.campus_id),
      name: b.name,
      accessEnabled: Boolean(b.access_enabled),
    });
    blocksByCampus.set(Number(b.campus_id), list);
  }
  const winsByCampus = new Map();
  for (const w of windows) {
    const list = winsByCampus.get(Number(w.campus_id)) || [];
    list.push({
      id: Number(w.id),
      label: w.label,
      startTime: String(w.start_time),
      endTime: String(w.end_time),
      active: Boolean(w.active),
    });
    winsByCampus.set(Number(w.campus_id), list);
  }

  return campuses.map((c) => ({
    id: Number(c.id),
    name: c.name,
    city: c.city,
    gateName: c.gate_name,
    gateLat: Number(c.gate_lat),
    gateLng: Number(c.gate_lng),
    timezone: c.timezone,
    userCount: countMap.get(Number(c.id)) || 0,
    blocks: blocksByCampus.get(Number(c.id)) || [],
    windows: winsByCampus.get(Number(c.id)) || [],
  }));
}

export async function createCampusAdmin(payload, req) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query(
      `INSERT INTO campuses (name, city, gate_name, gate_lat, gate_lng, timezone)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        payload.name.trim(),
        payload.city.trim(),
        payload.gateName.trim(),
        payload.gateLat,
        payload.gateLng,
        payload.timezone || 'Asia/Kolkata',
      ]
    );
    const campusId = ins.insertId;

    const initialBlocks =
      Array.isArray(payload.blocks) && payload.blocks.length > 0
        ? payload.blocks
        : ['Main Hostel Block A'];
    for (const blockName of initialBlocks) {
      if (String(blockName).trim()) {
        await conn.query(
          `INSERT INTO hostel_blocks (campus_id, name, access_enabled) VALUES (?, ?, TRUE)`,
          [campusId, String(blockName).trim()]
        );
      }
    }

    await conn.query(
      `INSERT INTO windows (campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active)
       VALUES (?, 'Daily Evening Gate (7:00-8:15 PM)', NULL, '19:00:00', '20:15:00', 30, TRUE)`,
      [campusId]
    );

    await conn.commit();

    const list = await listCampusesAdmin();
    const created = list.find((c) => c.id === Number(campusId));
    if (req) {
      await audit(req, 'admin.campus.create', 'campuses', String(campusId), null, created);
    }
    return created;
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      throw new AdminServiceError(409, 'CAMPUS_EXISTS', 'A campus with this name already exists');
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function updateCampusAdmin(campusId, payload, req) {
  const [rows] = await pool.query(`SELECT * FROM campuses WHERE id = ? LIMIT 1`, [campusId]);
  if (rows.length === 0) throw new AdminServiceError(404, 'CAMPUS_NOT_FOUND', 'Campus not found');
  const before = rows[0];

  const next = {
    name: payload.name?.trim() ?? before.name,
    city: payload.city?.trim() ?? before.city,
    gate_name: payload.gateName?.trim() ?? before.gate_name,
    gate_lat: payload.gateLat ?? before.gate_lat,
    gate_lng: payload.gateLng ?? before.gate_lng,
    timezone: payload.timezone ?? before.timezone,
  };

  await pool.query(
    `UPDATE campuses SET name = ?, city = ?, gate_name = ?, gate_lat = ?, gate_lng = ?, timezone = ? WHERE id = ?`,
    [next.name, next.city, next.gate_name, next.gate_lat, next.gate_lng, next.timezone, campusId]
  );

  if (req) await audit(req, 'admin.campus.update', 'campuses', String(campusId), before, next);
  const list = await listCampusesAdmin();
  return list.find((c) => c.id === Number(campusId));
}

export async function deleteCampusAdmin(campusId, req) {
  const [rows] = await pool.query(`SELECT * FROM campuses WHERE id = ? LIMIT 1`, [campusId]);
  if (rows.length === 0) throw new AdminServiceError(404, 'CAMPUS_NOT_FOUND', 'Campus not found');
  const before = rows[0];

  await pool.query(`DELETE FROM campuses WHERE id = ?`, [campusId]);
  if (req) await audit(req, 'admin.campus.delete', 'campuses', String(campusId), before, null);
  return { ok: true, id: Number(campusId) };
}

export async function addBlockAdmin(campusId, name, req) {
  const [camp] = await pool.query(`SELECT id FROM campuses WHERE id = ? LIMIT 1`, [campusId]);
  if (camp.length === 0) throw new AdminServiceError(404, 'CAMPUS_NOT_FOUND', 'Campus not found');
  try {
    const [ins] = await pool.query(
      `INSERT INTO hostel_blocks (campus_id, name, access_enabled) VALUES (?, ?, TRUE)`,
      [campusId, name.trim()]
    );
    const created = { id: Number(ins.insertId), campusId: Number(campusId), name: name.trim(), accessEnabled: true };
    if (req) await audit(req, 'admin.block.create', 'hostel_blocks', String(created.id), null, created);
    return created;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      throw new AdminServiceError(409, 'BLOCK_EXISTS', 'Block already exists on this campus');
    }
    throw err;
  }
}

export async function updateBlockAdmin(blockId, payload, req) {
  const [rows] = await pool.query(`SELECT * FROM hostel_blocks WHERE id = ? LIMIT 1`, [blockId]);
  if (rows.length === 0) throw new AdminServiceError(404, 'BLOCK_NOT_FOUND', 'Hostel block not found');
  const before = rows[0];
  const nextName = payload.name?.trim() ?? before.name;
  const nextAccess = payload.accessEnabled !== undefined ? payload.accessEnabled : Boolean(before.access_enabled);
  await pool.query(`UPDATE hostel_blocks SET name = ?, access_enabled = ? WHERE id = ?`, [
    nextName,
    nextAccess,
    blockId,
  ]);
  const after = { id: Number(blockId), campusId: Number(before.campus_id), name: nextName, accessEnabled: nextAccess };
  if (req) await audit(req, 'admin.block.update', 'hostel_blocks', String(blockId), before, after);
  return after;
}

export async function deleteBlockAdmin(blockId, req) {
  const [rows] = await pool.query(`SELECT * FROM hostel_blocks WHERE id = ? LIMIT 1`, [blockId]);
  if (rows.length === 0) throw new AdminServiceError(404, 'BLOCK_NOT_FOUND', 'Hostel block not found');
  await pool.query(`DELETE FROM hostel_blocks WHERE id = ?`, [blockId]);
  if (req) await audit(req, 'admin.block.delete', 'hostel_blocks', String(blockId), rows[0], null);
  return { ok: true, id: Number(blockId) };
}

// ---------- A2: Users (Search, Filter, Invite, Role, Enable/Disable) ----------

export async function listUsersAdmin({ search = '', role = '', campusId = '' } = {}) {
  const where = [];
  const params = [];

  if (search.trim()) {
    const like = `%${search.trim()}%`;
    where.push(`(u.name ILIKE ? OR u.email ILIKE ? OR u.phone ILIKE ?)`);
    params.push(like, like, like);
  }
  if (role && role !== 'all') {
    where.push(`u.role = ?`);
    params.push(role);
  }
  if (campusId && campusId !== 'all') {
    where.push(`u.campus_id = ?`);
    params.push(Number(campusId));
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.campus_id, u.hostel_block_id,
            u.room_no, u.language, u.status, u.verified_student, u.created_at,
            c.name AS campus_name, hb.name AS block_name
     FROM users u
     LEFT JOIN campuses c ON c.id = u.campus_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     ${clause}
     ORDER BY CASE u.role
       WHEN 'super_admin' THEN 1
       WHEN 'ops' THEN 2
       WHEN 'warden' THEN 3
       WHEN 'gate_staff' THEN 4
       WHEN 'student' THEN 5
       ELSE 6
     END, u.id ASC
     LIMIT 200`,
    params
  );

  return rows.map((u) => ({
    id: Number(u.id),
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    campusId: u.campus_id ? Number(u.campus_id) : null,
    campusName: u.campus_name || null,
    hostelBlockId: u.hostel_block_id ? Number(u.hostel_block_id) : null,
    blockName: u.block_name || null,
    roomNo: u.room_no,
    language: u.language,
    status: u.status,
    verifiedStudent: Boolean(u.verified_student),
    createdAt: u.created_at,
  }));
}

export async function createUserAdmin(payload, req) {
  const passwordHash = await bcrypt.hash(payload.password || 'demo1234', 10);
  const email = payload.email ? payload.email.trim().toLowerCase() : null;
  const phone = payload.phone ? payload.phone.trim() : null;

  try {
    const [ins] = await pool.query(
      `INSERT INTO users (name, email, phone, password_hash, role, campus_id, hostel_block_id, room_no, language, status, verified_student)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'en', 'active', ?)`,
      [
        payload.name.trim(),
        email,
        phone,
        passwordHash,
        payload.role,
        payload.campusId || null,
        payload.hostelBlockId || null,
        payload.roomNo || null,
        payload.role === 'student',
      ]
    );
    const list = await listUsersAdmin({});
    const created = list.find((u) => u.id === Number(ins.insertId));
    if (req) await audit(req, 'admin.user.create', 'users', String(ins.insertId), null, created);
    return created;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      throw new AdminServiceError(409, 'USER_EXISTS', 'Email or phone is already registered');
    }
    throw err;
  }
}

export async function updateUserAdmin(userId, payload, req) {
  const [rows] = await pool.query(
    `SELECT id, name, email, phone, role, campus_id, hostel_block_id, room_no, status FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  if (rows.length === 0) throw new AdminServiceError(404, 'USER_NOT_FOUND', 'User not found');
  const before = rows[0];

  const nextRole = payload.role ?? before.role;
  const nextStatus = payload.status ?? before.status;
  const nextCampusId = payload.campusId !== undefined ? payload.campusId : before.campus_id;
  const nextName = payload.name?.trim() ?? before.name;

  // Guard: never remove or disable the last active super_admin
  if (before.role === 'super_admin' && (nextRole !== 'super_admin' || nextStatus !== 'active')) {
    const [[cntRow]] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND status = 'active' AND id != ?`,
      [userId]
    );
    if (Number(cntRow.cnt) === 0) {
      throw new AdminServiceError(
        409,
        'LAST_SUPER_ADMIN',
        'Cannot demote or disable the last active super_admin account'
      );
    }
  }

  await pool.query(
    `UPDATE users SET name = ?, role = ?, campus_id = ?, status = ? WHERE id = ?`,
    [nextName, nextRole, nextCampusId || null, nextStatus, userId]
  );

  const list = await listUsersAdmin({});
  const after = list.find((u) => u.id === Number(userId));
  if (req) await audit(req, 'admin.user.update', 'users', String(userId), before, after);
  return after;
}

// ---------- A3: Master Restaurants & MCP Import ----------

export async function listRestaurantsAdmin() {
  const [rows] = await pool.query(
    `SELECT r.*,
            (SELECT COUNT(*) FROM campus_restaurants cr WHERE cr.restaurant_id = r.id AND cr.approved = TRUE) AS approved_campuses
     FROM restaurants r
     ORDER BY r.id ASC`
  );
  return rows.map((r) => ({
    id: Number(r.id),
    mcpRestaurantId: r.mcp_restaurant_id,
    name: r.name,
    cuisine: r.cuisine,
    vegOnly: Boolean(r.veg_only),
    lat: Number(r.lat),
    lng: Number(r.lng),
    avgPrepMin: Number(r.avg_prep_min),
    rating: Number(r.rating),
    imageUrl: r.image_url,
    approvedCampusesCount: Number(r.approved_campuses || 0),
  }));
}

export async function createRestaurantAdmin(payload, req) {
  const mcpId = payload.mcpRestaurantId?.trim() || `mcp-custom-${Date.now()}`;
  try {
    const [ins] = await pool.query(
      `INSERT INTO restaurants (mcp_restaurant_id, name, cuisine, veg_only, lat, lng, avg_prep_min, rating, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        mcpId,
        payload.name.trim(),
        payload.cuisine.trim(),
        Boolean(payload.vegOnly),
        payload.lat,
        payload.lng,
        payload.avgPrepMin ?? 18,
        payload.rating ?? 4.3,
        payload.imageUrl || `https://placehold.co/320x200/FFF3EA/E8650A?text=${encodeURIComponent(payload.name.split(' ')[0])}`,
      ]
    );
    const list = await listRestaurantsAdmin();
    const created = list.find((r) => r.id === Number(ins.insertId));
    if (req) await audit(req, 'admin.restaurant.create', 'restaurants', String(ins.insertId), null, created);
    return created;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      throw new AdminServiceError(409, 'RESTAURANT_EXISTS', 'Restaurant MCP ID already exists');
    }
    throw err;
  }
}

export async function updateRestaurantAdmin(restaurantId, payload, req) {
  const [rows] = await pool.query(`SELECT * FROM restaurants WHERE id = ? LIMIT 1`, [restaurantId]);
  if (rows.length === 0) {
    throw new AdminServiceError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');
  }
  const before = rows[0];

  const next = {
    name: payload.name?.trim() ?? before.name,
    cuisine: payload.cuisine?.trim() ?? before.cuisine,
    veg_only: payload.vegOnly !== undefined ? Boolean(payload.vegOnly) : Boolean(before.veg_only),
    lat: payload.lat ?? before.lat,
    lng: payload.lng ?? before.lng,
    avg_prep_min: payload.avgPrepMin ?? before.avg_prep_min,
    rating: payload.rating ?? before.rating,
  };

  await pool.query(
    `UPDATE restaurants SET name = ?, cuisine = ?, veg_only = ?, lat = ?, lng = ?, avg_prep_min = ?, rating = ? WHERE id = ?`,
    [
      next.name,
      next.cuisine,
      next.veg_only,
      next.lat,
      next.lng,
      next.avg_prep_min,
      next.rating,
      restaurantId,
    ]
  );

  const list = await listRestaurantsAdmin();
  const after = list.find((r) => r.id === Number(restaurantId));
  if (req) await audit(req, 'admin.restaurant.update', 'restaurants', String(restaurantId), before, after);
  return after;
}

export async function importRestaurantsFromMcp({ query = '', vegOnly = false, campusId = null } = {}, req) {
  let centerLat = 11.497;
  let centerLng = 77.277;
  if (campusId) {
    const [cRows] = await pool.query(`SELECT gate_lat, gate_lng FROM campuses WHERE id = ? LIMIT 1`, [campusId]);
    if (cRows[0]) {
      centerLat = Number(cRows[0].gate_lat);
      centerLng = Number(cRows[0].gate_lng);
    }
  }

  const mcp = getMcp();
  const mcpRes = await mcp.searchRestaurants({ lat: centerLat, lng: centerLng, query, vegOnly });
  const incoming = mcpRes.restaurants || [];

  let inserted = 0;
  let updated = 0;

  for (const r of incoming) {
    const mcpId = r.mcp_restaurant_id || `mcp-imp-${r.id}`;
    const [existing] = await pool.query(`SELECT id FROM restaurants WHERE mcp_restaurant_id = ? LIMIT 1`, [mcpId]);
    await pool.query(
      `INSERT INTO restaurants (mcp_restaurant_id, name, cuisine, veg_only, lat, lng, avg_prep_min, rating, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (mcp_restaurant_id) DO UPDATE SET name = EXCLUDED.name, cuisine = EXCLUDED.cuisine, lat = EXCLUDED.lat, lng = EXCLUDED.lng, avg_prep_min = EXCLUDED.avg_prep_min`,
      [
        mcpId,
        r.name,
        r.cuisine,
        Boolean(r.veg_only),
        r.lat,
        r.lng,
        r.avg_prep_min ?? 18,
        r.rating ?? 4.3,
        r.image_url || null,
      ]
    );
    if (existing.length === 0) inserted += 1;
    else updated += 1;

    if (campusId) {
      const [[row]] = await pool.query(`SELECT id FROM restaurants WHERE mcp_restaurant_id = ? LIMIT 1`, [mcpId]);
      await pool.query(
        `INSERT INTO campus_restaurants (campus_id, restaurant_id, approved, approved_by, approved_at)
         VALUES (?, ?, TRUE, ?, NOW())
         ON CONFLICT (campus_id, restaurant_id) DO NOTHING`,
        [campusId, row.id, req?.user?.sub || null]
      );
    }
  }

  if (req) {
    await audit(req, 'admin.restaurant.import_mcp', 'restaurants', String(campusId || 'all'), null, {
      query,
      source: mcpRes.source,
      inserted,
      updated,
    });
  }

  return {
    source: mcpRes.source,
    totalFetched: incoming.length,
    inserted,
    updated,
    restaurants: await listRestaurantsAdmin(),
  };
}

// ---------- A4: Audit Logs ----------

export async function listAuditLogsAdmin({ actor = '', action = '', entity = '', date = '' } = {}) {
  const where = [];
  const params = [];

  if (actor.trim()) {
    const like = `%${actor.trim()}%`;
    where.push(`(u.name ILIKE ? OR u.email ILIKE ? OR CAST(a.actor_id AS TEXT) = ?)`);
    params.push(like, like, actor.trim());
  }
  if (action.trim()) {
    where.push(`a.action ILIKE ?`);
    params.push(`%${action.trim()}%`);
  }
  if (entity.trim()) {
    where.push(`a.entity = ?`);
    params.push(entity.trim());
  }
  if (date.trim()) {
    where.push(`(a.created_at AT TIME ZONE 'Asia/Kolkata')::date = ?`);
    params.push(date.trim());
  }

  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT a.*, u.name AS actor_name, u.email AS actor_email
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_id
     ${clause}
     ORDER BY a.id DESC
     LIMIT 150`,
    params
  );

  return rows.map((row) => ({
    id: Number(row.id),
    actorId: row.actor_id ? Number(row.actor_id) : null,
    actorName: row.actor_name || 'System',
    actorEmail: row.actor_email || null,
    actorRole: row.actor_role,
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id,
    beforeJson: typeof row.before_json === 'string' ? JSON.parse(row.before_json) : row.before_json,
    afterJson: typeof row.after_json === 'string' ? JSON.parse(row.after_json) : row.after_json,
    ip: row.ip,
    createdAt: row.created_at,
  }));
}
