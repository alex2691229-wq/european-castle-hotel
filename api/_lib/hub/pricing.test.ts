import { describe, expect, it } from 'vitest';
import { isWeekendNight, eachNight } from './dates.js';
import { nightlyRate, stayTotal } from './pricing.js';
import { signLinePayRequest } from './line-pay.js';
import { OUBAO_DEFAULT_ROOM_TYPES } from './oubao-defaults.js';

describe('quota pricing', () => {
  it('treats Sunday as weekday and Friday as weekend', () => {
    expect(isWeekendNight('2026-12-20')).toBe(false); // Sunday
    expect(isWeekendNight('2026-12-25')).toBe(true); // Friday
    expect(isWeekendNight('2026-12-26')).toBe(true); // Saturday
  });

  it('uses holiday override and custom prices', () => {
    const room = { price: 1880, weekendPrice: 2280 };
    expect(nightlyRate(room, { isHolidayOverride: true, weekendPrice: 2500 }, '2026-12-21')).toBe(2500);
    expect(nightlyRate(room, { isHolidayOverride: false, weekdayPrice: 1680 }, '2026-12-25')).toBe(1680);
  });

  it('sums multi-night totals with quantity', () => {
    const nights = eachNight('2026-12-24', '2026-12-26');
    const result = stayTotal({ price: 1880, weekendPrice: 2280 }, new Map(), nights, 2);
    expect(result.total).toBe((1880 + 2280) * 2);
  });

  it('loads conservative double-room quotas', () => {
    expect(OUBAO_DEFAULT_ROOM_TYPES[0].maxSalesQuantity).toBe(2);
    expect(OUBAO_DEFAULT_ROOM_TYPES[1].maxSalesQuantity).toBe(2);
    expect(OUBAO_DEFAULT_ROOM_TYPES[5].maxSalesQuantity).toBe(1);
  });
});

describe('LINE Pay signature', () => {
  it('creates a stable HMAC-SHA256 base64 signature', () => {
    const signature = signLinePayRequest('secret', '/v3/payments/request', '{"amount":1}', 'nonce');
    expect(signature).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(signature).toBe(signLinePayRequest('secret', '/v3/payments/request', '{"amount":1}', 'nonce'));
  });
});
