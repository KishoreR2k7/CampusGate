import request from 'supertest';
import { createApp } from '../app.js';
import { pool } from '../db/pool.js';

const app = createApp();
let karthikToken = '';

beforeAll(async () => {
  const verify = await request(app)
    .post('/api/auth/student/otp/verify')
    .send({ phone: '+919840100001', otp: '123456' });
  expect(verify.status).toBe(200);
  karthikToken = verify.body.accessToken;
});

afterAll(async () => {
  await pool.end();
});

describe('Phase 4 profile & campuses APIs', () => {
  test('GET /api/campus returns BIT Sathy with 3 hostel blocks', async () => {
    const res = await request(app)
      .get('/api/campus')
      .set('Authorization', `Bearer ${karthikToken}`);
    expect(res.status).toBe(200);
    expect(res.body.campuses.length).toBeGreaterThanOrEqual(1);
    expect(res.body.campuses[0].blocks).toHaveLength(3);
  });

  test('PATCH /api/me/profile updates language and hostel details and returns refreshed JWT', async () => {
    const resTa = await request(app)
      .patch('/api/me/profile')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ language: 'ta', roomNo: '209', verifiedStudent: true });

    expect(resTa.status).toBe(200);
    expect(resTa.body.user.language).toBe('ta');
    expect(resTa.body.user.roomNo).toBe('209');
    expect(resTa.body.user.verifiedStudent).toBe(true);
    expect(resTa.body.accessToken).toBeTruthy();

    // Restore Karthik back to 'en' / '101'
    const resEn = await request(app)
      .patch('/api/me/profile')
      .set('Authorization', `Bearer ${karthikToken}`)
      .send({ language: 'en', roomNo: '101' });
    expect(resEn.status).toBe(200);
    expect(resEn.body.user.language).toBe('en');
  });
});
