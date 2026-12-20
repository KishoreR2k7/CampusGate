import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_URL || 'http://server:4000/api';

async function apiLogin(request, email, password = 'demo1234') {
  const res = await request.post(`${API_BASE}/auth/login`, {
    data: { email, password },
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  return body.accessToken;
}

test('Hero End-to-End Flow: Karthik -> Captain -> Cart -> Checkout -> Simulate -> Gate OTP -> Warden Collected', async ({
  page,
  request,
}) => {
  // 0. Ensure clean demo state and set demo clock 38 min before window via super_admin
  const adminToken = await apiLogin(request, 'admin@demo.com');
  const resetRes = await request.post(`${API_BASE}/demo/reset`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(resetRes.ok()).toBeTruthy();

  const clockRes = await request.post(`${API_BASE}/demo/clock`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: { minutesBeforeWindow: 38 },
  });
  expect(clockRes.ok()).toBeTruthy();
  const clockData = await clockRes.json();
  const windowInstanceId = clockData.windowSummary.window.id;

  // 1. Mobile Student Frame: Login Karthik (+919840100001 / 123456)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await expect(page).toHaveTitle('Campus Gate');

  // Verify no Swiggy logo exists anywhere on page
  await expect(page.locator('img[alt*="swiggy" i], svg[aria-label*="swiggy" i]')).toHaveCount(0);

  await page.getByPlaceholder('+919840100001').fill('+919840100001');
  await page.getByRole('button', { name: 'Request OTP' }).click();
  await page.getByPlaceholder('123456').fill('123456');
  await page.getByRole('button', { name: 'Verify & Sign in' }).click();

  await page.waitForURL('**/app/home');
  await expect(page.getByText(/150 of 150 orders/i)).toBeVisible();
  await expect(page.getByText(/3[678] min/i)).toBeVisible();

  // 2. AI Window Captain -> build combo -> Add to cart
  await page.getByRole('link', { name: /Captain/i }).first().click();
  await page.waitForURL('**/app/captain');
  await page.getByPlaceholder(/biryani \+ juice/i).fill('Rs 180, biryani + juice');
  await page.getByRole('button', { name: 'Send' }).click();

  const addToCartBtn = page.getByRole('button', { name: /Add to cart/i }).first();
  await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });
  await addToCartBtn.click();

  // 3. Combo Cart -> check fees & budget meter -> Checkout
  await page.waitForURL('**/app/cart');
  await expect(page.getByText('Rs 0 (FREE)')).toBeVisible();
  await expect(page.getByText(/You save Rs/i)).toBeVisible();

  // Test Budget Meter amber state briefly
  const budgetInput = page.getByLabel('Budget in Rupees');
  await budgetInput.fill('90');
  await expect(page.getByText(/Over budget by/i)).toBeVisible();
  await budgetInput.fill('300');

  await page.getByRole('button', { name: /Proceed to Checkout/i }).click();
  await page.waitForURL('**/app/checkout**');

  // 4. Checkout -> Simulated UPI Payment -> extract created Order ID & OTP
  const payBtn = page.getByRole('button', { name: /Pay Rs/i });
  await expect(payBtn).toBeEnabled();
  await payBtn.click();

  await page.getByRole('button', { name: /Confirm Simulated Payment/i }).click();
  await expect(page.getByRole('heading', { name: /Order Confirmed & Paid!/i })).toBeVisible({
    timeout: 15_000,
  });

  const orderMetaText = await page.getByText(/Order #\d+/).first().textContent();
  const orderIdMatch = orderMetaText?.match(/Order #(\d+)/);
  expect(orderIdMatch).toBeTruthy();
  const createdOrderId = Number(orderIdMatch[1]);

  const otpText = await page.locator('div.tracking-widest').first().textContent();
  const orderOtp = otpText?.trim() || '';
  expect(orderOtp).toMatch(/^\d{6}$/);

  await page.getByRole('button', { name: /Track My Parcels/i }).click();
  await page.waitForURL(`**/app/track/${createdOrderId}`);

  // 5. Simulate batching & delivery to at_gate -> live Socket.IO update on Track page
  const opsToken = await apiLogin(request, 'ops@demo.com');
  const buildRes = await request.post(`${API_BASE}/ops/windows/${windowInstanceId}/build-runs`, {
    headers: { Authorization: `Bearer ${opsToken}` },
  });
  expect(buildRes.ok()).toBeTruthy();

  const simRes = await request.post(`${API_BASE}/ops/windows/${windowInstanceId}/simulate`, {
    headers: { Authorization: `Bearer ${opsToken}` },
    data: { speed: 60 },
  });
  expect(simRes.ok()).toBeTruthy();

  await expect(page.getByText(/Collect within/i)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(orderOtp).first()).toBeVisible();

  // Sign out student before Gate Staff login
  await page.getByRole('button', { name: /Sign out/i }).click();
  await page.waitForURL(/\/login/);

  // 6. Desktop Gate Staff (/gate) -> enter OTP on keypad -> Mark handed over
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Staff' }).click();
  await page.getByPlaceholder('warden@demo.com').fill('gate@demo.com');
  await page.locator('input[type="password"]').fill('demo1234');
  await page.getByRole('button', { name: /Sign in as Staff/i }).click();

  await page.waitForURL('**/gate');
  await expect(page.getByText(`Order #${createdOrderId}`).first()).toBeVisible({ timeout: 15_000 });

  // Lock keypad onto Karthik's new order row and enter its 6-digit OTP
  const orderRow = page.locator('div', { hasText: `Order #${createdOrderId}` }).filter({
    has: page.getByRole('button', { name: /^(Select|Selected)$/ }),
  }).last();
  await orderRow.getByRole('button', { name: /^(Select|Selected)$/ }).click();

  for (const digit of orderOtp) {
    await page.locator('button', { hasText: new RegExp(`^${digit}$`) }).click();
  }

  const handoverBtn = page.getByRole('button', { name: /Mark handed over/i });
  await expect(handoverBtn).toBeVisible();
  await handoverBtn.click();
  await expect(page.getByText(`Handed Over — Order #${createdOrderId}`)).toBeVisible();

  // 7. Warden (/warden) -> verify Collected & privacy guarantee (no food items)
  await page.getByRole('button', { name: /Sign out/i }).click();
  await page.waitForURL(/\/login/);

  await page.getByRole('button', { name: 'Staff' }).click();
  await page.getByPlaceholder('warden@demo.com').fill('warden@demo.com');
  await page.locator('input[type="password"]').fill('demo1234');
  await page.getByRole('button', { name: /Sign in as Staff/i }).click();

  await page.waitForURL('**/warden');
  await expect(
    page.getByText(/Food items are private and never shown here/i)
  ).toBeVisible();

  const wardenRow = page.locator('tr', { hasText: `#${createdOrderId}` });
  await expect(wardenRow).toBeVisible();
  await expect(wardenRow.getByText('Collected')).toBeVisible();

  const wardenBodyText = (await page.locator('body').innerText()).toLowerCase();
  expect(wardenBodyText).not.toContain('biryani');
  expect(wardenBodyText).not.toContain('dosa');
  expect(wardenBodyText).not.toContain('parotta');

  // Cleanup / reset demo state cleanly
  await request.post(`${API_BASE}/demo/reset`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
});
