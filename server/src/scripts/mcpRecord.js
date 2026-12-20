import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { getMcp } from '../mcp/index.js';
import { resolveMocksDir } from '../mcp/adapters.js';

async function main() {
  const mocksDir = resolveMocksDir();
  const mcp = getMcp({ strictLive: true });

  console.log(`[mcp:record] Recording live responses from ${env.swiggyMcpUrl} into ${mocksDir} ...`);

  try {
    const searchRes = await mcp.searchRestaurants({
      lat: 11.4985,
      lng: 77.2788,
      query: '',
      vegOnly: false,
    });

    if (!Array.isArray(searchRes.restaurants) || searchRes.restaurants.length === 0) {
      throw new Error('Live searchRestaurants returned no restaurants');
    }

    await fs.mkdir(mocksDir, { recursive: true });
    await fs.writeFile(
      path.join(mocksDir, 'restaurants.json'),
      JSON.stringify({ restaurants: searchRes.restaurants }, null, 2),
      'utf-8'
    );
    console.log(`[mcp:record] Saved restaurants.json (${searchRes.restaurants.length} kitchens)`);

    const sampleItemsForCart = [];
    for (const rest of searchRes.restaurants.slice(0, 10)) {
      try {
        const menuRes = await mcp.getMenu({
          id: rest.id,
          mcpRestaurantId: rest.mcp_restaurant_id,
        });
        await fs.writeFile(
          path.join(mocksDir, `menu_${rest.id}.json`),
          JSON.stringify(
            { restaurant: menuRes.restaurant || rest, items: menuRes.items || [] },
            null,
            2
          ),
          'utf-8'
        );
        if (sampleItemsForCart.length === 0 && menuRes.items?.length) {
          sampleItemsForCart.push({
            ...menuRes.items[0],
            mcp_restaurant_id: rest.mcp_restaurant_id,
            qty: 1,
          });
        }
        console.log(`[mcp:record] Saved menu_${rest.id}.json (${menuRes.items?.length || 0} items)`);
      } catch (menuErr) {
        console.warn(`[mcp:record] Skipped menu for ${rest.name}: ${menuErr.message}`);
      }
    }

    try {
      const cartRes = await mcp.buildCart(sampleItemsForCart);
      await fs.writeFile(
        path.join(mocksDir, 'cart.json'),
        JSON.stringify(
          {
            cartId: cartRes.cartId,
            currency: cartRes.currency,
            status: cartRes.status,
            simulated: true,
            items: [],
          },
          null,
          2
        ),
        'utf-8'
      );
      console.log('[mcp:record] Saved cart.json');
    } catch (cartErr) {
      console.warn(`[mcp:record] Skipped cart.json: ${cartErr.message}`);
    }

    try {
      const couponsRes = await mcp.getCoupons({ subtotal: 200 });
      await fs.writeFile(
        path.join(mocksDir, 'coupons.json'),
        JSON.stringify({ coupons: couponsRes.coupons || [] }, null, 2),
        'utf-8'
      );
      console.log(`[mcp:record] Saved coupons.json (${couponsRes.coupons?.length || 0} offers)`);
    } catch (couponErr) {
      console.warn(`[mcp:record] Skipped coupons.json: ${couponErr.message}`);
    }
  } catch (err) {
    console.warn(`[mcp:record] Could not record live MCP responses: ${err.message}`);
    console.log(
      '[mcp:record] Existing /mocks/mcp/*.json files were preserved untouched. ' +
        'Authorize Swiggy via GET /api/mcp/connect and run npm run mcp:tools first.'
    );
    process.exitCode = 1;
  } finally {
    try {
      await pool.end();
    } catch {
      // ignore
    }
  }
}

main();
