import { sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { getDB } from '../db.js';
import { bookings, paymentDetails, roomTypes, type Booking } from '../../../drizzle/schema.js';
import { dateFromDb, isIsoDate, taipeiToday } from './dates.js';
import {
  confirmLinePayPayment,
  getLinePayMode,
  refundLinePayPayment,
  requestLinePayPayment,
} from './line-pay.js';
import { formatBookingNotice, pushCounterNotification } from './line-notify.js';
import {
  expireStalePendingBookings,
  QuotaError,
  quoteStay,
  releaseQuotaInTx,
  reserveQuotaInTx,
} from './quota-engine.js';

const HOLD_MINUTES = 15;

function confirmationCode(id: number): string {
  return `OB${String(id).padStart(6, '0')}`;
}

function publicOrigin(req: { headers?: Record<string, unknown> }): string {
  const headers = req.headers || {};
  const forwardedProto = headers['x-forwarded-proto'];
  const proto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  const forwardedHost = headers['x-forwarded-host'];
  const hostHeader = headers.host;
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost)
    || (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)
    || 'localhost:3000';
  const hostName = String(host);
  const scheme = proto || (hostName.includes('localhost') || hostName.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${scheme}://${host}`;
}

async function getRoom(roomTypeId: number) {
  const db = await getDB();
  const rooms = await db.select().from(roomTypes).where(sql`${roomTypes.id} = ${roomTypeId}`);
  return rooms[0] || null;
}

export async function getBookingRecord(id: number): Promise<Booking | null> {
  const db = await getDB();
  const rows = await db.select().from(bookings).where(sql`${bookings.id} = ${id}`);
  return rows[0] || null;
}

async function findByOrderOrTransaction(orderId?: string, transactionId?: string) {
  const db = await getDB();
  if (transactionId) {
    const rows = await db.select().from(bookings).where(sql`${bookings.linePayTransactionId} = ${transactionId}`);
    if (rows[0]) return rows[0];
  }
  if (orderId) {
    const rows = await db.select().from(bookings).where(sql`${bookings.linePayOrderId} = ${orderId}`);
    if (rows[0]) return rows[0];
  }
  return null;
}

export async function createDirectBooking(input: {
  roomTypeId: number;
  guestName: string;
  guestEmail?: string;
  guestPhone: string;
  checkInDate: string;
  checkOutDate: string;
  numberOfGuests?: number;
  quantity?: number;
  arrivalTime?: string;
  specialRequests?: string;
  bookingMode?: 'overnight' | 'rest';
  restHours?: number | null;
  req: { headers?: Record<string, unknown> };
}) {
  await expireStalePendingBookings();

  if (!isIsoDate(input.checkInDate) || !isIsoDate(input.checkOutDate)) {
    throw new QuotaError('入住或退房日期格式不正確');
  }
  if (input.checkOutDate <= input.checkInDate) {
    throw new QuotaError('退房日期必須晚於入住日期');
  }
  if (input.checkInDate < taipeiToday()) {
    throw new QuotaError('入住日期不可早於今天');
  }
  if ((input.bookingMode || 'overnight') !== 'overnight') {
    throw new QuotaError('線上目前僅開放過夜住宿');
  }

  const quantity = input.quantity && input.quantity > 0 ? input.quantity : 1;
  const quote = await quoteStay(input.roomTypeId, input.checkInDate, input.checkOutDate, quantity);
  if (!quote.bookable) {
    throw new QuotaError('所選日期線上配額不足或已關房');
  }

  const room = await getRoom(input.roomTypeId);
  if (!room) throw new QuotaError('房型不存在');

  const db = await getDB();
  const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60 * 1000);
  const orderId = `OB${Date.now()}${nanoid(6)}`;

  const bookingId = await db.transaction(async tx => {
    await reserveQuotaInTx(tx, room, input.checkInDate, input.checkOutDate, quantity);
    const result = await tx.execute(sql`
      INSERT INTO bookings (
        roomTypeId, guestName, guestEmail, guestPhone, checkInDate, checkOutDate,
        numberOfGuests, totalPrice, specialRequests, status, paymentStatus, bookingMode,
        restHours, source, arrivalTime, quantity, linePayOrderId, expiresAt, createdAt, updatedAt
      ) VALUES (
        ${input.roomTypeId}, ${input.guestName}, ${input.guestEmail || null}, ${input.guestPhone},
        ${`${input.checkInDate} 00:00:00`}, ${`${input.checkOutDate} 00:00:00`},
        ${input.numberOfGuests || room.capacity}, ${quote.total.toFixed(2)}, ${input.specialRequests || null},
        'pending_payment', 'pending_payment', 'overnight', ${input.restHours ?? null}, 'website',
        ${input.arrivalTime || null}, ${quantity}, ${orderId}, ${expiresAt}, NOW(), NOW()
      )
    `);
    const header = Array.isArray(result) ? result[0] : result;
    const insertId = Number((header as { insertId?: number } | undefined)?.insertId);
    if (!Number.isFinite(insertId) || insertId <= 0) {
      throw new Error('Failed to create booking');
    }
    const code = confirmationCode(insertId);
    await tx.execute(sql`UPDATE bookings SET confirmationCode = ${code} WHERE id = ${insertId}`);
    return insertId;
  });

  const origin = publicOrigin(input.req);
  try {
    const payment = await requestLinePayPayment({
      orderId,
      amount: Math.round(quote.total),
      productName: `${room.name} ${input.checkInDate}~${input.checkOutDate}`,
      confirmUrl: `${origin}/booking/linepay-confirm?orderId=${encodeURIComponent(orderId)}`,
      cancelUrl: `${origin}/book?cancelled=1&orderId=${encodeURIComponent(orderId)}`,
      mockCheckoutUrl: `${origin}/booking/linepay-mock`,
    });

    await db.update(bookings).set({
      linePayTransactionId: payment.transactionId,
    }).where(sql`${bookings.id} = ${bookingId}`);

    await db.insert(paymentDetails).values({
      bookingId,
      paymentMethod: 'line_pay',
      paymentStatus: 'pending',
      amount: quote.total.toFixed(2),
      currency: 'TWD',
      providerTransactionId: payment.transactionId,
      providerOrderId: orderId,
      rawCallbackJson: JSON.stringify(payment.raw),
    });

    return {
      bookingId,
      confirmationCode: confirmationCode(bookingId),
      orderId,
      transactionId: payment.transactionId,
      paymentUrl: payment.paymentUrl,
      mode: payment.mode,
      total: quote.total,
      expiresAt,
      quote,
    };
  } catch (error) {
    await cancelUnpaidBooking(bookingId, 'LINE Pay 建立付款失敗');
    throw error;
  }
}

export async function confirmDirectPayment(input: { orderId?: string; transactionId?: string }) {
  await expireStalePendingBookings();
  const booking = await findByOrderOrTransaction(input.orderId, input.transactionId);
  if (!booking) {
    throw new QuotaError('找不到此筆付款訂單');
  }
  if (booking.status === 'paid' || booking.paymentStatus === 'paid') {
    const room = await getRoom(booking.roomTypeId);
    return { ...serializePublicBooking(booking), roomName: room?.name || `房型 #${booking.roomTypeId}` };
  }
  if (booking.status !== 'pending_payment') {
    throw new QuotaError('此訂單已無法完成付款');
  }
  if (booking.expiresAt && new Date(booking.expiresAt).getTime() < Date.now()) {
    await cancelUnpaidBooking(booking.id, '付款逾時');
    throw new QuotaError('付款已逾時，請重新訂房');
  }

  const transactionId = input.transactionId || booking.linePayTransactionId;
  if (!transactionId) {
    throw new QuotaError('缺少 LINE Pay 交易編號');
  }

  const amount = Math.round(Number(booking.totalPrice));
  const confirmRaw = await confirmLinePayPayment(transactionId, amount);
  const db = await getDB();
  await db.update(bookings).set({
    status: 'paid',
    paymentStatus: 'paid',
    linePayTransactionId: transactionId,
    expiresAt: null,
  }).where(sql`${bookings.id} = ${booking.id}`);

  await db.update(paymentDetails).set({
    paymentStatus: 'received',
    providerTransactionId: transactionId,
    confirmedAt: new Date(),
    rawCallbackJson: JSON.stringify(confirmRaw),
  }).where(sql`${paymentDetails.bookingId} = ${booking.id}`);

  const room = await getRoom(booking.roomTypeId);
  const paidBooking = { ...booking, status: 'paid' as const, paymentStatus: 'paid' as const };
  await pushCounterNotification({
    eventType: 'booking_paid',
    title: 'LINE Pay 已付款',
    bookingId: booking.id,
    roomTypeId: booking.roomTypeId,
    messageText: formatBookingNotice('LINE Pay 已付款', {
      ...paidBooking,
      roomName: room?.name || `房型 #${booking.roomTypeId}`,
    }),
  });

  return { ...serializePublicBooking(paidBooking), roomName: room?.name || `房型 #${booking.roomTypeId}` };
}

export async function cancelUnpaidBooking(bookingId: number, reason = '取消付款') {
  const db = await getDB();
  await db.transaction(async tx => {
    const rows = await tx.select().from(bookings).where(sql`${bookings.id} = ${bookingId}`);
    const booking = rows[0];
    if (!booking) return;
    if (booking.status !== 'pending_payment' && booking.status !== 'pending') return;
    await releaseQuotaInTx(
      tx,
      booking.roomTypeId,
      dateFromDb(booking.checkInDate),
      dateFromDb(booking.checkOutDate),
      booking.quantity || 1,
    );
    await tx.update(bookings).set({
      status: 'cancelled',
      paymentStatus: 'cancelled',
      specialRequests: booking.specialRequests,
    }).where(sql`${bookings.id} = ${bookingId}`);
  });
  return { success: true, reason };
}

export async function cancelCheckoutByOrder(orderId: string) {
  const booking = await findByOrderOrTransaction(orderId);
  if (!booking) throw new QuotaError('找不到此筆訂單');
  if (booking.status === 'paid') throw new QuotaError('已付款訂單請由櫃檯辦理退款');
  await cancelUnpaidBooking(booking.id, '旅客取消付款');
  return { success: true };
}

export async function refundPaidBooking(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'refunded' || booking.paymentStatus === 'refunded') {
    return { success: true, alreadyRefunded: true };
  }
  if (booking.status !== 'paid' && booking.paymentStatus !== 'paid') {
    throw new QuotaError('僅已付款訂單可退款並釋放配額');
  }

  const amount = Math.round(Number(booking.totalPrice));
  const transactionId = booking.linePayTransactionId;
  let refundRaw: unknown = { skipped: true };
  if (transactionId) {
    refundRaw = await refundLinePayPayment(transactionId, amount);
  }

  const db = await getDB();
  await db.transaction(async tx => {
    await releaseQuotaInTx(
      tx,
      booking.roomTypeId,
      dateFromDb(booking.checkInDate),
      dateFromDb(booking.checkOutDate),
      booking.quantity || 1,
    );
    await tx.update(bookings).set({
      status: 'refunded',
      paymentStatus: 'refunded',
    }).where(sql`${bookings.id} = ${bookingId}`);
    await tx.update(paymentDetails).set({
      paymentStatus: 'refunded',
      rawCallbackJson: JSON.stringify(refundRaw),
    }).where(sql`${paymentDetails.bookingId} = ${bookingId}`);
  });

  const room = await getRoom(booking.roomTypeId);
  await pushCounterNotification({
    eventType: 'booking_refunded',
    title: '取消退款',
    bookingId: booking.id,
    roomTypeId: booking.roomTypeId,
    messageText: formatBookingNotice('取消退款', {
      ...booking,
      roomName: room?.name || `房型 #${booking.roomTypeId}`,
    }),
  });

  return { success: true, mode: getLinePayMode() };
}

export async function adminCancelBooking(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'paid' || booking.paymentStatus === 'paid') {
    return refundPaidBooking(bookingId);
  }
  if (booking.status === 'cancelled' || booking.status === 'expired' || booking.status === 'refunded') {
    return { success: true };
  }

  const db = await getDB();
  await db.transaction(async tx => {
    if (booking.status === 'pending_payment' || booking.status === 'confirmed' || booking.status === 'cash_on_site') {
      await releaseQuotaInTx(
        tx,
        booking.roomTypeId,
        dateFromDb(booking.checkInDate),
        dateFromDb(booking.checkOutDate),
        booking.quantity || 1,
      );
    }
    await tx.update(bookings).set({
      status: 'cancelled',
      paymentStatus: 'cancelled',
    }).where(sql`${bookings.id} = ${bookingId}`);
  });

  const room = await getRoom(booking.roomTypeId);
  await pushCounterNotification({
    eventType: 'booking_cancelled',
    title: '取消退款',
    bookingId: booking.id,
    roomTypeId: booking.roomTypeId,
    messageText: formatBookingNotice('取消退款', {
      ...booking,
      roomName: room?.name || `房型 #${booking.roomTypeId}`,
    }),
  });
  return { success: true };
}

export function serializePublicBooking(booking: Booking) {
  return {
    id: booking.id,
    confirmationCode: booking.confirmationCode || confirmationCode(booking.id),
    roomTypeId: booking.roomTypeId,
    guestName: booking.guestName,
    guestPhone: booking.guestPhone,
    checkInDate: dateFromDb(booking.checkInDate),
    checkOutDate: dateFromDb(booking.checkOutDate),
    arrivalTime: booking.arrivalTime,
    quantity: booking.quantity || 1,
    totalPrice: booking.totalPrice,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    specialRequests: booking.specialRequests,
    linePayOrderId: booking.linePayOrderId,
    linePayTransactionId: booking.linePayTransactionId,
  };
}

export async function getPublicConfirmation(orderId?: string, transactionId?: string) {
  const booking = await findByOrderOrTransaction(orderId, transactionId);
  if (!booking) return null;
  const room = await getRoom(booking.roomTypeId);
  return {
    ...serializePublicBooking(booking),
    roomName: room?.name || `房型 #${booking.roomTypeId}`,
  };
}
