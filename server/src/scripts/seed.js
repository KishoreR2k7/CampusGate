import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { makeUtcFromIst, toCampusDateParts } from '../services/windowService.js';

const __filename = fileURLToPath(import.meta.url);

function getIstDateString() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
}

async function resolveSeedTargetWindow(conn, campusId, fallbackWindowId) {
  const [windowRows] = await conn.query(
    `SELECT id, campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active
     FROM windows
     WHERE campus_id = ? AND active = TRUE
     ORDER BY start_time ASC`,
    [campusId]
  );

  const now = new Date();
  const candidates = [];
  for (let offsetDays = 0; offsetDays <= 7; offsetDays++) {
    const probe = new Date(now.getTime() + offsetDays * 86_400_000);
    const parts = toCampusDateParts(probe);
    for (const w of windowRows) {
      if (w.day_of_week !== null && Number(w.day_of_week) !== parts.dayOfWeek) continue;
      const startsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.start_time);
      const endsAt = makeUtcFromIst(parts.year, parts.month, parts.day, w.end_time);
      const cutoffAt = new Date(startsAt.getTime() - Number(w.cutoff_minutes) * 60_000);
      if (endsAt.getTime() > now.getTime()) {
        candidates.push({ windowId: w.id, date: parts.isoDate, startsAt, cutoffAt });
      }
    }
  }

  candidates.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const chosen = candidates.find((c) => c.cutoffAt.getTime() > now.getTime()) || candidates[0];
  return chosen
    ? { windowId: chosen.windowId, date: chosen.date }
    : { windowId: fallbackWindowId, date: getIstDateString() };
}

const RESTAURANTS = [
  // Cluster 1: Main Gate East (~0.35 km from BIT Sathy Gate, tightly clustered <= 0.4 km)
  {
    mcpId: 'mcp-bit-01',
    cluster: 1,
    name: 'Annapoorna Gowrishankar Express',
    cuisine: 'South Indian Tiffin',
    vegOnly: true,
    lat: 11.4982,
    lng: 77.2784,
    avgPrepMin: 14,
    rating: 4.6,
    items: [
      ['Ghee Roast Dosa', 90, true, 'Tiffin'],
      ['Idli (3 pcs) + Sambar', 55, true, 'Tiffin'],
      ['Ven Pongal + Vada', 75, true, 'Tiffin'],
      ['Masala Dosa', 85, true, 'Tiffin'],
      ['Rava Kichadi', 70, true, 'Tiffin'],
      ['Poori Masala (3 pcs)', 80, true, 'Tiffin'],
      ['Podi Uttapam', 95, true, 'Tiffin'],
      ['Mini Tiffin Combo', 120, true, 'Combos'],
      ['Filter Coffee Flask', 45, true, 'Beverages'],
      ['Rava Kesari Cup', 50, true, 'Dessert'],
    ],
  },
  {
    mcpId: 'mcp-bit-02',
    cluster: 1,
    name: 'Sathyam Madurai Bun Parotta',
    cuisine: 'Parotta, Chettinad',
    vegOnly: false,
    lat: 11.4991,
    lng: 77.2792,
    avgPrepMin: 18,
    rating: 4.5,
    items: [
      ['Madurai Bun Parotta (2 pcs) + Salna', 85, true, 'Parotta'],
      ['Chicken Kothu Parotta', 150, false, 'Parotta'],
      ['Egg Kothu Parotta', 125, false, 'Parotta'],
      ['Veg Chilli Parotta', 110, true, 'Parotta'],
      ['Nool Parotta (2 pcs) + Kurma', 95, true, 'Parotta'],
      ['Pepper Chicken Fry', 145, false, 'Starters'],
      ['Kalaki (2 pcs)', 50, false, 'Sides'],
      ['Coin Parotta + Mutton Gravy', 165, false, 'Parotta'],
      ['Paneer Salna Parotta Bowl', 130, true, 'Parotta'],
      ['Mutton Sukka Mini', 175, false, 'Starters'],
    ],
  },
  {
    mcpId: 'mcp-bit-03',
    cluster: 1,
    name: 'Kongu Thalappakatti Biryani',
    cuisine: 'Biryani, South Indian',
    vegOnly: false,
    lat: 11.4976,
    lng: 77.2798,
    avgPrepMin: 20,
    rating: 4.4,
    items: [
      ['Seeraga Samba Chicken Biryani', 170, false, 'Biryani'],
      ['Chicken Biryani Mini Pack', 115, false, 'Biryani'],
      ['Egg Biryani + Boiled Egg', 110, false, 'Biryani'],
      ['Mutton Biryani Half', 220, false, 'Biryani'],
      ['Mushroom Biryani Bowl', 120, true, 'Biryani'],
      ['Paneer Dum Biryani', 155, true, 'Biryani'],
      ['Chicken 65 Boneless (Half)', 130, false, 'Starters'],
      ['Gobi 65 Crispy', 105, true, 'Starters'],
      ['Bread Halwa Cup', 60, true, 'Dessert'],
      ['Onion Raita + Salna Extra', 35, true, 'Sides'],
    ],
  },
  {
    mcpId: 'mcp-bit-04',
    cluster: 1,
    name: 'Kovai Pazhamudir Fresh Juice',
    cuisine: 'Juice, Shakes, Snacks',
    vegOnly: true,
    lat: 11.4986,
    lng: 77.2775,
    avgPrepMin: 10,
    rating: 4.6,
    items: [
      ['Fresh Watermelon Juice', 45, true, 'Juice'],
      ['Pomegranate Pure Juice', 90, true, 'Juice'],
      ['Sathukudi Mosambi Juice', 55, true, 'Juice'],
      ['Mango Thick Milkshake', 95, true, 'Shakes'],
      ['Oreo Cold Shake', 110, true, 'Shakes'],
      ['Rose Milk Chill Bottle', 40, true, 'Beverages'],
      ['ABC Detox Juice', 85, true, 'Juice'],
      ['Cut Fruit Bowl', 75, true, 'Healthy'],
      ['Veg Cheese Sandwich', 90, true, 'Snacks'],
      ['Chocolate Brownie Shake', 120, true, 'Shakes'],
    ],
  },

  // Cluster 2: Sathy College Road (~1.85 km northeast, >1.5 km from Cluster 1, <= 0.45 km within cluster)
  {
    mcpId: 'mcp-bit-05',
    cluster: 2,
    name: 'Ibaco & Cream Scoop Sathy',
    cuisine: 'Dessert, Ice Cream',
    vegOnly: true,
    lat: 11.5105,
    lng: 77.2905,
    avgPrepMin: 12,
    rating: 4.7,
    items: [
      ['Belgian Dark Chocolate Scoop', 115, true, 'Dessert'],
      ['Death By Chocolate Sundae', 145, true, 'Dessert'],
      ['Mango Alphanso Ice Cream Tub', 120, true, 'Dessert'],
      ['Hot Brownie + Vanilla Scoop', 135, true, 'Dessert'],
      ['KitKat Crunch Thickshake', 130, true, 'Shakes'],
      ['Butterscotch Praline Cup', 105, true, 'Dessert'],
      ['Strawberry Cheesecake Scoop', 125, true, 'Dessert'],
      ['Choco Lava Cake', 90, true, 'Dessert'],
      ['Waffle Stick Nutella', 110, true, 'Dessert'],
      ['Cold Coffee Ice Cream Float', 100, true, 'Beverages'],
    ],
  },
  {
    mcpId: 'mcp-bit-06',
    cluster: 2,
    name: 'Wok & Dragon Tamil Chinese',
    cuisine: 'Chinese, Fast Food',
    vegOnly: false,
    lat: 11.5116,
    lng: 77.2914,
    avgPrepMin: 19,
    rating: 4.3,
    items: [
      ['Chicken Fried Rice', 140, false, 'Chinese'],
      ['Egg Schezwan Fried Rice', 125, false, 'Chinese'],
      ['Veg Hakka Noodles', 115, true, 'Chinese'],
      ['Chicken Schezwan Noodles', 150, false, 'Chinese'],
      ['Gobi Manchurian Dry', 110, true, 'Starters'],
      ['Chilli Paneer Gravy', 135, true, 'Chinese'],
      ['Chilli Chicken Dry', 155, false, 'Starters'],
      ['Veg Spring Rolls (4 pcs)', 95, true, 'Starters'],
      ['Sweet Corn Veg Soup', 75, true, 'Soups'],
      ['Chicken Lollipop (4 pcs)', 160, false, 'Starters'],
    ],
  },
  {
    mcpId: 'mcp-bit-07',
    cluster: 2,
    name: 'A2B Sathy Tiffin Corner',
    cuisine: 'South Indian Tiffin, Sweets',
    vegOnly: true,
    lat: 11.5096,
    lng: 77.2896,
    avgPrepMin: 15,
    rating: 4.5,
    items: [
      ['Adai Avial (2 pcs)', 95, true, 'Tiffin'],
      ['Ghee Podi Idli (12 mini)', 105, true, 'Tiffin'],
      ['Onion Rava Dosa', 100, true, 'Tiffin'],
      ['Chapathi (2 pcs) + Kurma', 80, true, 'Tiffin'],
      ['Curd Rice + Pomegranate', 75, true, 'Meals'],
      ['Sambar Sadam Bowl', 85, true, 'Meals'],
      ['Mysore Pak (2 pcs)', 70, true, 'Dessert'],
      ['Badam Milk Hot/Cold', 65, true, 'Beverages'],
      ['Veg Pulao + Raita', 120, true, 'Meals'],
      ['Medu Vada (2 pcs)', 50, true, 'Tiffin'],
    ],
  },

  // Cluster 3: Sathy Town West (~2.3 km west, >1.5 km from Clusters 1/2, <= 0.45 km within cluster)
  {
    mcpId: 'mcp-bit-08',
    cluster: 3,
    name: 'Dindigul Venu Biryani Hub',
    cuisine: 'Biryani, Grill',
    vegOnly: false,
    lat: 11.4910,
    lng: 77.2585,
    avgPrepMin: 22,
    rating: 4.4,
    items: [
      ['Venu Chicken Dum Biryani', 175, false, 'Biryani'],
      ['Kuska + Chicken Chukka', 125, false, 'Biryani'],
      ['Egg Dum Biryani', 115, false, 'Biryani'],
      ['Veg Jackfruit Biryani', 120, true, 'Biryani'],
      ['Al-Faham Quarter Chicken', 180, false, 'Grill'],
      ['Grill Chicken Half', 210, false, 'Grill'],
      ['Garlic Naan (2 pcs) + Paneer', 140, true, 'Combos'],
      ['Pepper Egg Fry (2 pcs)', 65, false, 'Sides'],
      ['Elaneer Payasam Cup', 80, true, 'Dessert'],
      ['Mint Lime Soda', 45, true, 'Beverages'],
    ],
  },
  {
    mcpId: 'mcp-bit-09',
    cluster: 3,
    name: 'Madurai Famous Jigarthanda & Juice',
    cuisine: 'Juice, Dessert',
    vegOnly: true,
    lat: 11.4922,
    lng: 77.2598,
    avgPrepMin: 9,
    rating: 4.7,
    items: [
      ['Special Madurai Jigarthanda', 95, true, 'Dessert'],
      ['Classic Jigarthanda Regular', 75, true, 'Dessert'],
      ['Basundi Ice Cream Cup', 85, true, 'Dessert'],
      ['Nannari Sarbath Lemon', 40, true, 'Juice'],
      ['Muskmelon Fresh Juice', 50, true, 'Juice'],
      ['Avocado Honey Shake', 120, true, 'Shakes'],
      ['Tender Coconut Shake', 90, true, 'Juice'],
      ['Falooda Royal Glass', 125, true, 'Dessert'],
      ['Dry Fruit Lassi', 100, true, 'Beverages'],
      ['Paneer Puff + Lime Juice', 70, true, 'Snacks'],
    ],
  },
  {
    mcpId: 'mcp-bit-10',
    cluster: 3,
    name: 'Salem RR Parotta & Dragon',
    cuisine: 'Parotta, Chinese',
    vegOnly: false,
    lat: 11.4903,
    lng: 77.2572,
    avgPrepMin: 18,
    rating: 4.2,
    items: [
      ['Veechu Parotta (2 pcs) + Gravy', 90, true, 'Parotta'],
      ['Mutton Kothu Parotta', 185, false, 'Parotta'],
      ['Chicken Fried Rice + Manchurian', 165, false, 'Chinese'],
      ['Veg Schezwan Fried Rice', 120, true, 'Chinese'],
      ['Egg Noodles Classic', 115, false, 'Chinese'],
      ['Paneer Fried Rice', 140, true, 'Chinese'],
      ['Ceylon Egg Parotta', 125, false, 'Parotta'],
      ['Chicken Shawarma Plate', 150, false, 'Starters'],
      ['Crispy Corn Pepper', 110, true, 'Starters'],
      ['Gulab Jamun (2 pcs)', 55, true, 'Dessert'],
    ],
  },
];

const STUDENT_NAMES = [
  ['Karthik V', 'karthik@demo.com', 'en'],
  ['Priya Dharshini', 'priya.s@demo.com', 'ta'],
  ['Aravindhan K', 'aravind@demo.com', 'en'],
  ['Divya Bharathi', 'divya@demo.com', 'ta'],
  ['Surya Prakash', 'surya@demo.com', 'en'],
  ['Meenakshi R', 'meenakshi@demo.com', 'ta'],
  ['Vigneshwaran M', 'vignesh@demo.com', 'en'],
  ['Keerthana S', 'keerthana@demo.com', 'ta'],
  ['Harish Kumar', 'harish@demo.com', 'en'],
  ['Janani P', 'janani@demo.com', 'en'],
  ['Nandha Gopal', 'nandha@demo.com', 'ta'],
  ['Swathi Lakshmi', 'swathi@demo.com', 'en'],
  ['Praveen Raj', 'praveen@demo.com', 'en'],
  ['Pavithra N', 'pavithra@demo.com', 'ta'],
  ['Dinesh Babu', 'dinesh@demo.com', 'en'],
  ['Anitha Velu', 'anitha@demo.com', 'ta'],
  ['Gowtham S', 'gowtham@demo.com', 'en'],
  ['Nivetha K', 'nivetha@demo.com', 'en'],
  ['Santhosh R', 'santhosh@demo.com', 'ta'],
  ['Monika T', 'monika@demo.com', 'en'],
];

export async function seed({ closePool = true } = {}) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Campus: BIT Sathy (Demo)
    await conn.query(
      `INSERT INTO campuses (id, name, city, gate_name, gate_lat, gate_lng, timezone)
       VALUES (1, 'BIT Sathy (Demo)', 'Sathyamangalam', 'Main Gate Security Post', 11.497000, 77.277000, 'Asia/Kolkata')
       ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, city = EXCLUDED.city, gate_name = EXCLUDED.gate_name, gate_lat = EXCLUDED.gate_lat, gate_lng = EXCLUDED.gate_lng`
    );
    await conn.rawQuery(
      `SELECT setval(pg_get_serial_sequence('public.campuses', 'id'), COALESCE((SELECT MAX(id) FROM public.campuses), 1), true)`
    );
    const [campRows] = await conn.query(`SELECT id FROM campuses WHERE name = 'BIT Sathy (Demo)' LIMIT 1`);
    const campusId = campRows[0].id;

    // 2. 3 Hostel Blocks
    const blockNames = ['Bharathi Block', 'Kaveri Block', 'Vaigai Block'];
    for (const bName of blockNames) {
      await conn.query(
        `INSERT INTO hostel_blocks (campus_id, name) VALUES (?, ?) ON CONFLICT (campus_id, name) DO NOTHING`,
        [campusId, bName]
      );
    }
    const [blockRows] = await conn.query(
      `SELECT id, name FROM hostel_blocks WHERE campus_id = ? ORDER BY id ASC`,
      [campusId]
    );
    const blockIds = blockRows.map((b) => b.id);

    // 3. Users (password "demo1234")
    const passwordHash = await bcrypt.hash('demo1234', 10);
    const staffUsers = [
      ['Campus Gate Super Admin', 'admin@demo.com', '+919840000001', 'super_admin', null, null, null, 'en', false],
      ['Ops Controller', 'ops@demo.com', '+919840000002', 'ops', campusId, null, null, 'en', false],
      ['Hostel Warden (BIT Sathy)', 'warden@demo.com', '+919840000003', 'warden', campusId, null, 'W-01', 'ta', false],
      ['Gate Security Staff', 'gate@demo.com', '+919840000004', 'gate_staff', campusId, null, 'POST-1', 'ta', false],
    ];
    for (const u of staffUsers) {
      await conn.query(
        `INSERT INTO users (name, email, phone, password_hash, role, campus_id, hostel_block_id, room_no, language, status, verified_student)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, campus_id = EXCLUDED.campus_id`,
        [u[0], u[1], u[2], passwordHash, u[3], u[4], u[5], u[6], u[7], u[8]]
      );
    }
    const [wardenRows] = await conn.query(`SELECT id FROM users WHERE email = 'warden@demo.com' LIMIT 1`);
    const wardenId = wardenRows[0].id;

    // 20 Students across 3 blocks (Karthik is student #1)
    for (let i = 0; i < STUDENT_NAMES.length; i++) {
      const [sName, sEmail, sLang] = STUDENT_NAMES[i];
      const blockId = blockIds[i % blockIds.length];
      const roomNo = `${Math.floor(i / 3) + 1}0${(i % 6) + 1}`;
      const phone = `+9198401000${String(i + 1).padStart(2, '0')}`;
      const verified = i < STUDENT_NAMES.length - 1; // Student #20 starts unverified for S1 onboarding demo
      await conn.query(
        `INSERT INTO users (name, email, phone, password_hash, role, campus_id, hostel_block_id, room_no, language, status, verified_student)
         VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, 'active', ?)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, campus_id = EXCLUDED.campus_id, hostel_block_id = EXCLUDED.hostel_block_id, room_no = EXCLUDED.room_no`,
        [sName, sEmail, phone, passwordHash, campusId, blockId, roomNo, sLang, verified]
      );
    }

    const [studentRows] = await conn.query(
      `SELECT id, name, email FROM users WHERE campus_id = ? AND role = 'student' ORDER BY id ASC`,
      [campusId]
    );
    const karthik = studentRows.find((s) => s.email === 'karthik@demo.com') || studentRows[0];

    // 4. Windows: daily 19:00-20:15 & Sunday 12:30-13:30
    await conn.query(
      `INSERT INTO windows (campus_id, label, day_of_week, start_time, end_time, cutoff_minutes, active)
       VALUES
         (?, 'Daily Evening Gate (7:00-8:15 PM)', NULL, '19:00:00', '20:15:00', 30, TRUE),
         (?, 'Sunday Lunch Gate (12:30-1:30 PM)', 0, '12:30:00', '13:30:00', 30, TRUE)
       ON CONFLICT (campus_id, label) DO UPDATE SET start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time, active = TRUE`,
      [campusId, campusId]
    );
    const [dailyWinRows] = await conn.query(
      `SELECT id FROM windows WHERE campus_id = ? AND day_of_week IS NULL LIMIT 1`,
      [campusId]
    );
    const dailyWindowId = dailyWinRows[0].id;

    // Next/Tonight's active window_instance (matches windowService.getNextWindow so FillBar/tests align at any hour)
    const targetWin = await resolveSeedTargetWindow(conn, campusId, dailyWindowId);
    const todayIst = targetWin.date;
    await conn.query(
      `INSERT INTO window_instances (window_id, date, status)
       VALUES (?, ?, 'open')
       ON CONFLICT (window_id, date) DO UPDATE SET status = EXCLUDED.status`,
      [targetWin.windowId, todayIst]
    );
    const [wiRows] = await conn.query(
      `SELECT id FROM window_instances WHERE window_id = ? AND date = ? LIMIT 1`,
      [targetWin.windowId, todayIst]
    );
    const tonightWiId = wiRows[0].id;

    // 5. 10 Restaurants (3 clusters) + 10 Menu Items each + Campus Approval
    const restByCluster = { 1: [], 2: [], 3: [] };
    for (const r of RESTAURANTS) {
      await conn.query(
        `INSERT INTO restaurants (mcp_restaurant_id, name, cuisine, veg_only, lat, lng, avg_prep_min, rating, image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (mcp_restaurant_id) DO UPDATE SET name = EXCLUDED.name, cuisine = EXCLUDED.cuisine, lat = EXCLUDED.lat, lng = EXCLUDED.lng`,
        [
          r.mcpId,
          r.name,
          r.cuisine,
          r.vegOnly,
          r.lat,
          r.lng,
          r.avgPrepMin,
          r.rating,
          `https://placehold.co/320x200/FFF3EA/E8650A?text=${encodeURIComponent(r.name.split(' ')[0])}`,
        ]
      );
      const [rRow] = await conn.query(`SELECT id FROM restaurants WHERE mcp_restaurant_id = ? LIMIT 1`, [r.mcpId]);
      const restId = rRow[0].id;

      await conn.query(
        `INSERT INTO campus_restaurants (campus_id, restaurant_id, approved, approved_by, approved_at)
         VALUES (?, ?, TRUE, ?, NOW())
         ON CONFLICT (campus_id, restaurant_id) DO UPDATE SET approved = TRUE, approved_by = EXCLUDED.approved_by`,
        [campusId, restId, wardenId]
      );

      const seededItems = [];
      for (let idx = 0; idx < r.items.length; idx++) {
        const [itemName, price, isVeg, category] = r.items[idx];
        const mcpItemId = `${r.mcpId}-item-${idx + 1}`;
        await conn.query(
          `INSERT INTO menu_items (restaurant_id, mcp_item_id, name, price, is_veg, category, available)
           VALUES (?, ?, ?, ?, ?, ?, TRUE)
           ON CONFLICT (mcp_item_id) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price, available = TRUE`,
          [restId, mcpItemId, itemName, price, isVeg, category]
        );
        const [mRow] = await conn.query(`SELECT id, name, price FROM menu_items WHERE mcp_item_id = ? LIMIT 1`, [
          mcpItemId,
        ]);
        seededItems.push(mRow[0]);
      }

      restByCluster[r.cluster].push({
        id: restId,
        name: r.name,
        avgPrepMin: r.avgPrepMin,
        items: seededItems,
      });
    }

    // 6. 2 Squads for tonight's window_instance
    const lockAt = new Date(Date.now() + 2 * 3600_000);
    await conn.query(
      `INSERT INTO squads (campus_id, owner_id, window_instance_id, name, invite_code, lock_at, status)
       VALUES
         (?, ?, ?, 'Bharathi Block 2nd Floor Squad', 'BIT-B204', ?, 'open'),
         (?, ?, ?, 'Kaveri Block Biryani Club', 'BIT-K102', ?, 'open')
       ON CONFLICT (invite_code) DO UPDATE SET name = EXCLUDED.name`,
      [campusId, karthik.id, tonightWiId, lockAt, campusId, studentRows[4].id, tonightWiId, lockAt]
    );
    const [sqRows] = await conn.query(
      `SELECT id, invite_code, owner_id FROM squads WHERE invite_code IN ('BIT-B204', 'BIT-K102')`
    );
    for (const sq of sqRows) {
      await conn.query(`INSERT INTO squad_members (squad_id, user_id) VALUES (?, ?) ON CONFLICT (squad_id, user_id) DO NOTHING`, [sq.id, sq.owner_id]);
      const peer1 = studentRows[(sq.owner_id % studentRows.length)];
      const peer2 = studentRows[((sq.owner_id + 1) % studentRows.length)];
      await conn.query(`INSERT INTO squad_members (squad_id, user_id) VALUES (?, ?), (?, ?) ON CONFLICT (squad_id, user_id) DO NOTHING`, [
        sq.id,
        peer1.id,
        sq.id,
        peer2.id,
      ]);
    }

    // 7. 150 Paid Orders for tonight's window_instance (30% = 45 combo orders with 2 restaurants)
    const [existingSeeded] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM orders WHERE window_instance_id = ? AND payment_ref LIKE 'UPI-SEED-%'`,
      [tonightWiId]
    );
    if (existingSeeded[0].cnt === 0) {
      await conn.query(
        `DELETE FROM orders WHERE window_instance_id = ? AND (payment_ref IS NULL OR payment_ref NOT LIKE 'UPI-SEED-%')`,
        [tonightWiId]
      );
      const clusterKeys = [1, 2, 3];
      for (let i = 0; i < 150; i++) {
        const isCombo = i < 45; // 45/150 = 30% combo orders with 2 restaurants
        const student = studentRows[i % studentRows.length];
        const clusterNum = clusterKeys[i % clusterKeys.length];
        const clusterRests = restByCluster[clusterNum];

        const restA = clusterRests[i % clusterRests.length];
        const restB = clusterRests[(i + 1) % clusterRests.length];
        const itemA = restA.items[i % restA.items.length];
        const itemB = restB.items[(i + 2) % restB.items.length];

        const chosenItems = isCombo
          ? [
              { restId: restA.id, item: itemA, qty: 1 },
              { restId: restB.id, item: itemB, qty: 1 },
            ]
          : [{ restId: restA.id, item: itemA, qty: (i % 2) + 1 }];

        const subtotal = chosenItems.reduce((sum, ci) => sum + Number(ci.item.price) * ci.qty, 0);
        const deliveryFee = 0.0;
        const platformFee = 14.9;
        const discount = 10.0;
        const total = Math.max(0, Math.round((subtotal + deliveryFee + platformFee - discount) * 100) / 100);
        const otp = String(100000 + ((i * 7919) % 900000));
        const qrToken = `CG-BIT-${todayIst}-${String(i + 1).padStart(4, '0')}`;
        const paymentRef = `UPI-SEED-${String(i + 1).padStart(5, '0')}`;
        const mode = isCombo ? 'combo_run' : 'window';
        const squadId = i < 2 ? sqRows[i % sqRows.length]?.id || null : null;

        const [ordRes] = await conn.query(
          `INSERT INTO orders (user_id, campus_id, window_instance_id, squad_id, mode, status, subtotal, delivery_fee, platform_fee, discount, total, otp, qr_token, payment_ref)
           VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [student.id, campusId, tonightWiId, squadId, mode, subtotal, deliveryFee, platformFee, discount, total, otp, qrToken, paymentRef]
        );
        const orderId = ordRes.insertId;

        for (const ci of chosenItems) {
          await conn.query(
            `INSERT INTO order_items (order_id, restaurant_id, menu_item_id, name_snapshot, price_snapshot, qty)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [orderId, ci.restId, ci.item.id, ci.item.name, ci.item.price, ci.qty]
          );
        }

        const uniqueRests = isCombo ? [restA.id, restB.id] : [restA.id];
        for (const rId of uniqueRests) {
          await conn.query(
            `INSERT INTO combo_legs (order_id, restaurant_id, run_id, status)
             VALUES (?, ?, NULL, 'pending')`,
            [orderId, rId]
          );
        }
      }
    }

    // 8. One economics_config row with defaults (remove any leftover per-campus overrides)
    await conn.query(`DELETE FROM economics_config WHERE campus_id = ?`, [campusId]);
    const [econRows] = await conn.query(`SELECT id FROM economics_config WHERE campus_id IS NULL LIMIT 1`);
    if (econRows.length === 0) {
      await conn.query(
        `INSERT INTO economics_config (campus_id, basket_avg, platform_fee_net, commission_pct, rider_cost_per_run, desk_cost_per_order, nudge_discount, min_parcels_per_run, max_parcels_per_run)
         VALUES (NULL, 150.00, 14.90, 15.00, 100.00, 2.50, 10.00, 4, 8)`
      );
    } else {
      await conn.query(
        `UPDATE economics_config
         SET basket_avg = 150.00, platform_fee_net = 14.90, commission_pct = 15.00,
             rider_cost_per_run = 100.00, desk_cost_per_order = 2.50, nudge_discount = 10.00,
             min_parcels_per_run = 4, max_parcels_per_run = 8
         WHERE id = ?`,
        [econRows[0].id]
      );
    }

    await conn.commit();

    const [finalCount] = await conn.query(
      `SELECT COUNT(*) AS "totalOrders",
              SUM(CASE WHEN mode = 'combo_run' THEN 1 ELSE 0 END) AS "comboOrders"
       FROM orders WHERE window_instance_id = ?`,
      [tonightWiId]
    );
    console.log(
      `[seed] Done! BIT Sathy campusId=${campusId}, tonight window_instance=${tonightWiId} (${todayIst}), orders=${finalCount[0].totalOrders}, combos=${finalCount[0].comboOrders}`
    );
  } catch (err) {
    await conn.rollback();
    console.error('[seed] Failed:', err);
    process.exitCode = 1;
  } finally {
    conn.release();
    if (closePool) {
      await pool.end();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  seed({ closePool: true });
}
