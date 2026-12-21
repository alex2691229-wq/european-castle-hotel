import { afterEach, describe, expect, it } from 'vitest';
import { confirmLinePayPayment, getLinePayMode, refundLinePayPayment } from '../api/_lib/hub/line-pay.js';
import { getCheckoutMode, isProductionRuntime } from '../api/_lib/hub/runtime.js';
import { decodeImageDataUrl, parseAndValidateImageList } from '../api/_lib/hub/image-validate.js';
import { formatGuestBookingNotice, getNotifyConfigStatus } from '../api/_lib/hub/booking-notify.js';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('S1/S2 payment bypass prevention', () => {
  it('never treats production as mock checkout even without LINE Pay keys', () => {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'production';
    delete process.env.LINE_PAY_CHANNEL_ID;
    delete process.env.LINE_PAY_CHANNEL_SECRET;
    process.env.LINE_PAY_ENV = 'mock';
    expect(isProductionRuntime()).toBe(true);
    expect(getCheckoutMode()).toBe('line_confirm');
    expect(getLinePayMode()).not.toBe('production');
  });

  it('rejects MOCK transaction confirmation outside mock mode', async () => {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'production';
    process.env.LINE_PAY_CHANNEL_ID = 'channel';
    process.env.LINE_PAY_CHANNEL_SECRET = 'secret';
    process.env.LINE_PAY_ENV = 'sandbox';
    await expect(confirmLinePayPayment('MOCK123', 1880)).rejects.toThrow(/MOCK/);
    await expect(refundLinePayPayment('MOCK123', 1880)).rejects.toThrow(/MOCK/);
  });

  it('rejects mock confirmation in production even if keys are missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.LINE_PAY_CHANNEL_ID;
    delete process.env.LINE_PAY_CHANNEL_SECRET;
    await expect(confirmLinePayPayment('MOCK999', 1000)).rejects.toThrow();
  });
});

describe('S6/S7 confirmation masking helpers', () => {
  it('builds a guest notice without dropping booking code', () => {
    const text = formatGuestBookingNotice({
      bookingId: 12,
      confirmationCode: 'OB000012',
      guestName: '王小明',
      guestPhone: '0912345678',
      roomName: '雙人一大床',
      roomTypeId: 1,
      checkInDate: '2026-12-24',
      checkOutDate: '2026-12-25',
      quantity: 1,
      totalPrice: 1880,
      specialRequests: '大型車',
      statusLabel: '新預約待確認',
    });
    expect(text).toContain('OB000012');
    expect(text).toContain('0912345678');
    expect(text).toContain('雙人一大床');
  });
});

describe('S8/S13 image validation', () => {
  it('accepts jpeg/png/webp data urls and site image paths', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00]);
    const decoded = decodeImageDataUrl(`data:image/jpeg;base64,${jpeg.toString('base64')}`);
    expect(decoded.mime).toBe('image/jpeg');
    expect(parseAndValidateImageList(['/images/rooms/01_double_king.jpg'])).toContain('/images/rooms/01_double_king.jpg');
  });

  it('rejects svg payloads and non-https image hosts', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(() => decodeImageDataUrl(`data:image/svg+xml;base64,${svg.toString('base64')}`)).toThrow();
    expect(() => parseAndValidateImageList(['javascript:alert(1)'])).toThrow();
    expect(() => parseAndValidateImageList(['http://evil.example/x.jpg'])).toThrow();
  });
});

describe('notification dispatcher env detection', () => {
  it('reports missing LINE and email credentials without throwing', () => {
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
    delete process.env.LINE_NOTIFY_TARGET_ID;
    delete process.env.LINE_COUNTER_GROUP_ID;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.RESEND_API_KEY;
    const status = getNotifyConfigStatus();
    expect(status.lineReady).toBe(false);
    expect(status.emailReady).toBe(false);
    expect(status.BOOKING_NOTIFY_EMAIL).toBe('castle6359577@gmail.com');
  });
});
