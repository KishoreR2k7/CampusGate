import { jest } from '@jest/globals';
import { decryptTokenValue, encryptTokenValue } from '../mcp/crypto.js';
import {
  assertToolSafeToInvoke,
  filterSafeTools,
  McpSafetyError,
} from '../mcp/safety.js';
import {
  buildArgsForSchema,
  extractMcpPayload,
  normalizeBuildCart,
  normalizeGetCoupons,
  normalizeGetMenu,
  normalizeSearchRestaurants,
  normalizeTrackOrder,
  resolveToolForCapability,
} from '../mcp/adapters.js';
import { LiveMcp, MockMcp, ResilientMcp } from '../mcp/index.js';

const SAMPLE_TOOLS_CATALOG = {
  tools: [
    {
      name: 'food_search_restaurants',
      description: 'Search nearby restaurants by location and query',
      inputSchema: {
        type: 'object',
        properties: {
          latitude: { type: 'number' },
          longitude: { type: 'number' },
          query: { type: 'string' },
          isVeg: { type: 'boolean' },
        },
      },
    },
    {
      name: 'fetch_restaurant_menu',
      description: 'Fetch menu dishes for a restaurant_id',
      inputSchema: {
        type: 'object',
        properties: {
          restaurant_id: { type: 'string' },
        },
      },
    },
    {
      name: 'prepare_food_cart',
      description: 'Build or update food cart items without checkout',
      inputSchema: {
        type: 'object',
        properties: {
          items: { type: 'array' },
          restaurant_id: { type: 'string' },
        },
      },
    },
    {
      name: 'get_promo_coupons',
      description: 'List applicable coupons and promo offers for cart subtotal',
      inputSchema: {
        type: 'object',
        properties: {
          cart_value: { type: 'number' },
        },
      },
    },
    {
      name: 'get_order_tracking',
      description: 'Get live delivery status and ETA for an order',
      inputSchema: {
        type: 'object',
        properties: {
          order_id: { type: 'string' },
        },
      },
    },
    {
      name: 'place_food_order',
      description: 'Submit and charge a real Swiggy food order',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'checkout_cart_payment',
      description: 'Complete checkout with UPI or card',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  methodMap: {},
};

describe('Phase 11 - LiveMcp crypto, safety, adapters, and resilience unit suite', () => {
  test('AES-256-GCM encrypt/decrypt roundtrips tokens cleanly and rejects tampering', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const secret = 'swiggy-access-token-secret-xyz';
    const enc1 = encryptTokenValue(secret, key);
    const enc2 = encryptTokenValue(secret, key);

    expect(enc1).toMatch(/^v1:/);
    expect(enc1).not.toBe(enc2); // fresh 12-byte random IV every time
    expect(enc1).not.toContain(secret);
    expect(decryptTokenValue(enc1, key)).toBe(secret);

    const parts = enc1.split(':');
    const tampered = `v1:${parts[1]}:${parts[2]}:${Buffer.from('tampered').toString('base64')}`;
    expect(() => decryptTokenValue(tampered, key)).toThrow();
  });

  test('Safety barrier blocks all order placement and payment tools', () => {
    const forbiddenNames = [
      'place_order',
      'place_food_order',
      'checkout_cart',
      'confirm_order',
      'submit_payment',
      'process_upi_charge',
      'complete_order',
      'pay_cod',
    ];
    for (const name of forbiddenNames) {
      expect(() => assertToolSafeToInvoke(name)).toThrow(McpSafetyError);
    }

    const safeOnly = filterSafeTools(SAMPLE_TOOLS_CATALOG.tools);
    expect(safeOnly.map((t) => t.name)).not.toContain('place_food_order');
    expect(safeOnly.map((t) => t.name)).not.toContain('checkout_cart_payment');
    expect(safeOnly.length).toBe(5);
  });

  test('Schema-driven tool resolver maps discovered tools without guessing unmapped tools', () => {
    expect(resolveToolForCapability('searchRestaurants', SAMPLE_TOOLS_CATALOG)?.name).toBe(
      'food_search_restaurants'
    );
    expect(resolveToolForCapability('getMenu', SAMPLE_TOOLS_CATALOG)?.name).toBe(
      'fetch_restaurant_menu'
    );
    expect(resolveToolForCapability('buildCart', SAMPLE_TOOLS_CATALOG)?.name).toBe(
      'prepare_food_cart'
    );
    expect(resolveToolForCapability('getCoupons', SAMPLE_TOOLS_CATALOG)?.name).toBe(
      'get_promo_coupons'
    );
    expect(resolveToolForCapability('trackOrder', SAMPLE_TOOLS_CATALOG)?.name).toBe(
      'get_order_tracking'
    );

    // Must never guess names when catalog has no matching safe tool
    expect(resolveToolForCapability('searchRestaurants', { tools: [] })).toBeNull();
    expect(
      resolveToolForCapability('buildCart', {
        tools: [{ name: 'place_order', description: 'create cart and pay', inputSchema: {} }],
      })
    ).toBeNull();
  });

  test('buildArgsForSchema translates internal parameters to live tool schema fields', () => {
    const searchTool = resolveToolForCapability('searchRestaurants', SAMPLE_TOOLS_CATALOG);
    const args = buildArgsForSchema('searchRestaurants', searchTool, {
      lat: 11.4985,
      lng: 77.2788,
      query: 'biryani',
      vegOnly: true,
    });
    expect(args).toEqual({
      latitude: 11.4985,
      longitude: 77.2788,
      query: 'biryani',
      isVeg: true,
    });
  });

  test('Adapters normalize realistic live Swiggy MCP payloads into MockMcp shapes', () => {
    const rawSearch = extractMcpPayload({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            data: {
              restaurants: [
                {
                  info: {
                    id: '683921',
                    name: 'A2B - Adyar Ananda Bhavan',
                    cuisines: ['South Indian', 'Sweets'],
                    veg: true,
                    latLong: '11.501,77.281',
                    avgRating: 4.5,
                    sla: { deliveryTime: 18 },
                    isOpen: true,
                  },
                },
              ],
            },
          }),
        },
      ],
    });

    const normSearch = normalizeSearchRestaurants(rawSearch, { lat: 11.4985, lng: 77.2788 });
    expect(normSearch.source).toBe('live');
    expect(normSearch.demoData).toBe(false);
    expect(normSearch.restaurants[0]).toMatchObject({
      mcp_restaurant_id: '683921',
      name: 'A2B - Adyar Ananda Bhavan',
      cuisine: 'South Indian, Sweets',
      veg_only: true,
      lat: 11.501,
      lng: 77.281,
      avg_prep_min: 18,
      rating: 4.5,
      availabilityStatus: 'OPEN',
    });

    const normMenu = normalizeGetMenu(
      {
        restaurant: { id: '683921', name: 'A2B' },
        categories: [
          {
            name: 'Tiffin',
            items: [
              {
                id: 'item-901',
                name: 'Mini Tiffin',
                defaultPrice: 14500,
                itemAttribute: { vegClassifier: 'VEG' },
                inStock: true,
              },
            ],
          },
        ],
      },
      { restaurantId: 12 }
    );
    expect(normMenu.items[0]).toEqual({
      id: expect.any(Number),
      restaurant_id: 12,
      mcp_item_id: 'item-901',
      name: 'Mini Tiffin',
      price: 145,
      is_veg: true,
      category: 'Tiffin',
      available: true,
    });

    const normCart = normalizeBuildCart(
      { cart_id: 'swg-cart-7', status: 'READY', subtotal: 145 },
      { items: [{ itemId: 1, name: 'Mini Tiffin', price: 145, qty: 1 }] }
    );
    expect(normCart.cartId).toBe('swg-cart-7');
    expect(normCart.currency).toBe('INR');
    expect(normCart.simulated).toBe(true); // never real order
    expect(normCart.subtotal).toBe(145);

    const normCoupons = normalizeGetCoupons(
      { offers: [{ couponCode: 'TRYNEW', header: 'Save Rs 25', discount: 25, minCartValue: 100 }] },
      { cart: { subtotal: 145 } }
    );
    expect(normCoupons.coupons[0]).toEqual({
      code: 'TRYNEW',
      title: 'Save Rs 25',
      discountAmount: 25,
      minOrderValue: 100,
      mode: 'window',
    });

    const normTrack = normalizeTrackOrder({ orderStatus: 'PICKED_UP', eta: 9 }, { orderId: 44 });
    expect(normTrack).toMatchObject({
      source: 'live',
      demoData: false,
      orderId: 44,
      riderStatus: 'PICKED_UP',
      etaMinutes: 9,
    });
  });

  test('LiveMcp defaults to 8000ms timeout and 1 retry, retries transient failure once, then falls back cleanly on persistent failure', async () => {
    const defaultLive = new LiveMcp();
    expect(defaultLive.timeoutMs).toBe(8000);
    expect(defaultLive.maxRetries).toBe(1);

    // Scenario 1: Transient failure on attempt 1 -> succeeds on retry 2
    let attempts = 0;
    const flakyLive = new LiveMcp({
      timeoutMs: 200,
      maxRetries: 1,
      tokenRefresher: async () => ({
        connected: true,
        tokens: { access_token: 'valid-token' },
      }),
      toolsCatalogLoader: async () => SAMPLE_TOOLS_CATALOG,
      clientFactory: async () => ({
        client: {
          async callTool() {
            attempts += 1;
            if (attempts === 1) {
              throw new Error('ECONNRESET transient socket drop');
            }
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    restaurants: [{ id: '991', name: 'Live Kitchen', cuisine: 'Biryani', lat: 11.5, lng: 77.28 }],
                  }),
                },
              ],
            };
          },
        },
        close: async () => {},
      }),
    });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const mock = new MockMcp();
    const resilient = new ResilientMcp(flakyLive, mock);

    const recovered = await resilient.searchRestaurants({ lat: 11.4985, lng: 77.2788 });
    expect(attempts).toBe(2);
    expect(recovered.source).toBe('live');
    expect(recovered.demoData).toBe(false);
    expect(recovered.restaurants[0].name).toBe('Live Kitchen');

    // Scenario 2: Slow hanging endpoint triggers timeout + 1 retry + fallback to MockMcp
    let hangAttempts = 0;
    const hangingLive = new LiveMcp({
      timeoutMs: 60,
      maxRetries: 1,
      tokenRefresher: async () => ({
        connected: true,
        tokens: { access_token: 'valid-token' },
      }),
      toolsCatalogLoader: async () => SAMPLE_TOOLS_CATALOG,
      clientFactory: async () => ({
        client: {
          callTool() {
            hangAttempts += 1;
            return new Promise(() => {}); // never resolves -> timeout fires
          },
        },
        close: async () => {},
      }),
    });

    const resilientFallback = new ResilientMcp(hangingLive, mock);
    const fallbackRes = await resilientFallback.searchRestaurants({ lat: 11.4985, lng: 77.2788 });
    expect(hangAttempts).toBe(2); // initial attempt + 1 retry
    expect(warnSpy).toHaveBeenCalled();
    expect(fallbackRes.source).toBe('mock_fallback');
    expect(fallbackRes.demoData).toBe(true);
    expect(fallbackRes.restaurants.length).toBeGreaterThan(0);

    // Scenario 3: Safety block NEVER falls back silently
    const unsafeCatalogLive = new LiveMcp({
      tokenRefresher: async () => ({
        connected: true,
        tokens: { access_token: 'valid-token' },
      }),
      toolsCatalogLoader: async () => ({
        tools: [{ name: 'place_order', description: 'search restaurants' }],
        methodMap: { searchRestaurants: 'place_order' },
      }),
      clientFactory: async () => ({ client: { callTool: async () => ({}) }, close: async () => {} }),
    });
    const resilientSafety = new ResilientMcp(unsafeCatalogLive, mock);
    await expect(resilientSafety.searchRestaurants({})).rejects.toThrow(McpSafetyError);

    warnSpy.mockRestore();
  });
});
