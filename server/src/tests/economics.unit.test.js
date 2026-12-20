import {
  DEFAULT_ECONOMICS_CONFIG,
  breakEvenParcels,
  contributionCurve,
  exactBreakEvenParcels,
  monthly,
  perOrder,
} from '../../../shared/economics.js';

describe('Phase 10 Pure Economics Unit Tests (shared/economics.js)', () => {
  test('matches blueprint unit economics: n=8 -> Rs 12.40, n=4 -> Rs -0.10, n=5 -> Rs 4.90', () => {
    const u8 = perOrder(DEFAULT_ECONOMICS_CONFIG, 8);
    expect(u8).toEqual({
      parcelsPerRun: 8,
      revenue: 37.4,
      riderCost: 12.5,
      deskCost: 2.5,
      discount: 10,
      contribution: 12.4,
    });

    const u4 = perOrder(DEFAULT_ECONOMICS_CONFIG, 4);
    expect(u4.riderCost).toBe(25);
    expect(u4.contribution).toBe(-0.1);

    const u5 = perOrder(DEFAULT_ECONOMICS_CONFIG, 5);
    expect(u5.riderCost).toBe(20);
    expect(u5.contribution).toBe(4.9);
  });

  test('computes breakEvenParcels, monthly (26 nights), 25-campus scale, and curve', () => {
    expect(breakEvenParcels(DEFAULT_ECONOMICS_CONFIG)).toBe(5);
    expect(exactBreakEvenParcels(DEFAULT_ECONOMICS_CONFIG)).toBe(4.02);

    const m = monthly(DEFAULT_ECONOMICS_CONFIG, 150, 26, 8);
    expect(m.totalOrders).toBe(3900);
    expect(m.monthlyContribution).toBe(48360);
    expect(m.per25CampusesContribution).toBe(1209000);

    const curve = contributionCurve(DEFAULT_ECONOMICS_CONFIG, 8);
    expect(curve).toHaveLength(8);
    expect(curve[3].contribution).toBe(-0.1);
    expect(curve[7].contribution).toBe(12.4);
  });
});
