import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';
import { getMcp } from '../mcp/index.js';
import { clusterByDistance, haversine } from '../utils/geo.js';

const app = createApp();
let studentToken = '';

beforeAll(async () => {
  const verify = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(verify.status).toBe(200);
  studentToken = verify.body.accessToken;
});

afterAll(async () => {
  process.env.MOCK_MCP = 'true';
  await pool.end();
});

describe('Geo utilities: haversine & clusterByDistance', () => {
  test('haversine computes accurate distances in km', () => {
    expect(haversine(11.497, 77.277, 11.497, 77.277)).toBe(0);

    // Cluster 1 restaurants are < 0.5 km apart
    const dWithin = haversine(11.4982, 77.2784, 11.4991, 77.2792);
    expect(dWithin).toBeGreaterThan(0);
    expect(dWithin).toBeLessThan(0.5);

    // Cluster 1 to Cluster 2 (~1.85 km) and Cluster 3 (~2.3 km) exceed 1.5 km
    const dC1C2 = haversine(11.4982, 77.2784, 11.5105, 77.2905);
    const dC1C3 = haversine(11.4982, 77.2784, 11.491, 77.2585);
    expect(dC1C2).toBeGreaterThan(1.5);
    expect(dC1C3).toBeGreaterThan(1.5);
  });

  test('clusterByDistance groups 3 distinct spatial clusters within 1.5 km', () => {
    const sample = [
      { id: 1, name: 'A1', lat: 11.4982, lng: 77.2784 },
      { id: 2, name: 'A2', lat: 11.4991, lng: 77.2792 },
      { id: 3, name: 'B1', lat: 11.5105, lng: 77.2905 },
      { id: 4, name: 'B2', lat: 11.5116, lng: 77.2914 },
      { id: 5, name: 'C1', lat: 11.491, lng: 77.2585 },
    ];

    const clusters = clusterByDistance(sample, 1.5);
    expect(clusters).toHaveLength(3);
    expect(clusters[0].restaurants.map((r) => r.id)).toEqual([1, 2]);
    expect(clusters[1].restaurants.map((r) => r.id)).toEqual([3, 4]);
    expect(clusters[2].restaurants.map((r) => r.id)).toEqual([5]);
  });
});

describe('MCP abstraction & Campus APIs', () => {
  test('GET /api/campus/1/windows/next returns window, countdown, fill, and runsConfirmed', async () => {
    const res = await request(app)
      .get('/api/campus/1/windows/next')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.window).toBeTruthy();
    expect(res.body.countdown).toHaveProperty('secondsToCutoff');
    expect(res.body.fill.ordersCount).toBe(150);
    expect(res.body.fill.parcelsCount).toBe(195);
    expect(res.body.fill.target).toBe(150);
    expect(typeof res.body.runsConfirmed).toBe('number');
  });

  test('student receives 403 when querying another campus', async () => {
    const res = await request(app)
      .get('/api/campus/2/restaurants')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(res.status).toBe(403);
  });

  test('GET /api/campus/1/restaurants returns approved restaurants with distanceKm, inWindow, clusterId', async () => {
    const res = await request(app)
      .get('/api/campus/1/restaurants')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.restaurants).toHaveLength(10);
    const clusterIds = new Set(res.body.restaurants.map((r) => r.clusterId));
    expect(clusterIds.size).toBe(3);
    expect(typeof res.body.restaurants[0].distanceKm).toBe('number');
    expect(typeof res.body.restaurants[0].inWindow).toBe('boolean');
  });

  test('GET /api/restaurants/1/menu returns mock MCP menu items matching DB', async () => {
    const res = await request(app)
      .get('/api/restaurants/1/menu')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('mock');
    expect(res.body.items).toHaveLength(10);
  });

  test('GET /api/restaurants/1/combo-partners returns only approved partners within 1.5 km', async () => {
    const res = await request(app)
      .get('/api/restaurants/1/combo-partners')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.maxKm).toBe(1.5);
    expect(res.body.partners.length).toBe(3); // Cluster 1 has 4 restaurants -> 3 partners
    for (const p of res.body.partners) {
      expect(p.distanceKm).toBeLessThanOrEqual(1.5);
    }
  });

  test('switching MOCK_MCP=false falls back resiliently to MockMcp with demoData badge when live MCP is unconfigured', async () => {
    process.env.MOCK_MCP = 'false';
    const mcp = getMcp();
    const direct = await mcp.searchRestaurants({});
    expect(direct.source).toBe('mock_fallback');
    expect(direct.demoData).toBe(true);
    expect(direct.restaurants.length).toBeGreaterThan(0);

    const res = await request(app)
      .get('/api/campus/1/restaurants')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('mock_fallback');
    expect(res.body.demoData).toBe(true);
    expect(Array.isArray(res.body.restaurants)).toBe(true);

    process.env.MOCK_MCP = 'true';
  });
});
