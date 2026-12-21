import { describe, expect, it } from 'vitest';
import { serializePublicBooking } from '../api/_lib/hub/booking-service.js';

describe('S6 public confirmation masking', () => {
  it('masks guest phone and hides special requests', () => {
    const serialized = serializePublicBooking({
      id: 8,
      roomTypeId: 1,
      userId: null,
      guestName: '王小明',
      guestEmail: 'guest@example.com',
      guestPhone: '0912345678',
      checkInDate: new Date('2026-12-24T00:00:00Z'),
      checkOutDate: new Date('2026-12-25T00:00:00Z'),
      numberOfGuests: 2,
      totalPrice: '1880.00',
      specialRequests: '需要嬰兒床',
      status: 'pending_confirmation',
      paymentStatus: 'pending_payment',
      bookingMode: 'overnight',
      restHours: null,
      source: 'website',
      arrivalTime: '18:00',
      quantity: 1,
      confirmationCode: 'OB000008',
      linePayTransactionId: 'TX123',
      linePayOrderId: 'OBORDER',
      checkoutToken: 'secret-token',
      expiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(serialized.guestPhone.endsWith('678')).toBe(true);
    expect(serialized.guestPhone).not.toContain('0912345');
    expect(serialized.specialRequests).toBeNull();
    expect(serialized).not.toHaveProperty('checkoutToken');
    expect(serialized).not.toHaveProperty('linePayTransactionId');
    expect(serialized.confirmationCode).toBe('OB000008');
  });
});
