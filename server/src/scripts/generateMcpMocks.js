import fs from 'node:fs';
import path from 'node:path';
import { pool } from '../db/pool.js';

async function main() {
  const toStdout = process.argv.includes('--stdout');
  const outDir = path.resolve(process.cwd(), 'mocks', 'mcp');

  const [restaurants] = await pool.query(
    `SELECT id, mcp_restaurant_id, name, cuisine, veg_only, lat, lng, avg_prep_min, rating, image_url
     FROM restaurants ORDER BY id ASC`
  );

  const restPayload = restaurants.map((r) => ({
    id: r.id,
    mcp_restaurant_id: r.mcp_restaurant_id,
    name: r.name,
    cuisine: r.cuisine,
    veg_only: Boolean(r.veg_only),
    lat: Number(r.lat),
    lng: Number(r.lng),
    avg_prep_min: Number(r.avg_prep_min),
    rating: Number(r.rating),
    image_url: r.image_url,
    availabilityStatus: 'OPEN',
  }));

  const files = {};
  files['restaurants.json'] = { restaurants: restPayload };

  for (const r of restPayload) {
    const [items] = await pool.query(
      `SELECT id, restaurant_id, mcp_item_id, name, price, is_veg, category, available
       FROM menu_items WHERE restaurant_id = ? ORDER BY id ASC`,
      [r.id]
    );

    files[`menu_${r.id}.json`] = {
      restaurant: r,
      items: items.map((m) => ({
        id: m.id,
        restaurant_id: m.restaurant_id,
        mcp_item_id: m.mcp_item_id,
        name: m.name,
        price: Number(m.price),
        is_veg: Boolean(m.is_veg),
        category: m.category,
        available: Boolean(m.available),
      })),
    };
  }

  files['cart.json'] = {
    cartId: 'mcp-mock-cart-001',
    currency: 'INR',
    status: 'ACTIVE',
    simulated: true,
    items: [],
  };

  files['coupons.json'] = {
    coupons: [
      {
        code: 'GATEWIN10',
        title: 'Campus Gate Window Nudge ₹10 Off',
        discountAmount: 10,
        minOrderValue: 100,
        mode: 'window',
      },
      {
        code: 'COMBOFREE',
        title: 'Combo Run ₹0 Gate Delivery',
        discountAmount: 0,
        minOrderValue: 120,
        mode: 'combo_run',
      },
    ],
  };

  if (toStdout) {
    process.stdout.write(JSON.stringify(files));
  } else {
    fs.mkdirSync(outDir, { recursive: true });
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 2));
    }
    console.log(`[mocks] Generated ${Object.keys(files).length} mock files in ${outDir}`);
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
