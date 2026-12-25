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
import { dispatchBookingNotifications } from './booking-notify.js';
import { formatBookingNotice, pushCounterNotification } from './line-notify.js';
import {
  expireStalePendingBookings,
  QuotaError,
  quoteStay,
  releaseQuotaInTx,
  reserveQuotaInTx,
} from './quota-engine.js';
import { getAppBaseUrl, getCheckoutMode, isProductionRuntime } from './runtime.js';

const HOLD_MINUTES = 15;

function confirmationCode(id: number): string {
  return `OB${String(id).padStart(6, '0')}`;
}

function asRows<T>(result: unknown): T[] {
  if (Array.isArray(result) && Array.isArray(result[0])) {
    return result[0] as T[];
  }
  if (Array.isArray(result)) {
    return result as T[];
  }
  return [];
}

function maskPhone(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 3) return '***';
  return `${'*'.repeat(Math.max(0, digits.length - 3))}${digits.slice(-3)}`;
}

function roomIsBookable(room: { isAvailable?: boolean | number | null; isActive?: boolean | number | null }): boolean {
  if (room.isAvailable === false || room.isAvailable === 0) return false;
  if (room.isActive === false || room.isActive === 0) return false;
  return true;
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
  if (orderId) {
    const rows = await db.select().from(bookings).where(sql`${bookings.linePayOrderId} = ${orderId}`);
    if (rows[0]) return rows[0];
  }
  if (transactionId) {
    const rows = await db.select().from(bookings).where(sql`${bookings.linePayTransactionId} = ${transactionId}`);
    if (rows[0]) return rows[0];
  }
  return null;
}

async function notifyBooking(booking: Booking, roomName: string, statusLabel: string) {
  await dispatchBookingNotifications({
    bookingId: booking.id,
    confirmationCode: booking.confirmationCode || confirmationCode(booking.id),
    guestName: booking.guestName,
    guestPhone: booking.guestPhone,
    guestEmail: booking.guestEmail,
    roomName,
    roomTypeId: booking.roomTypeId,
    checkInDate: booking.checkInDate,
    checkOutDate: booking.checkOutDate,
    quantity: booking.quantity,
    totalPrice: booking.totalPrice,
    specialRequests: booking.specialRequests,
    arrivalTime: booking.arrivalTime,
    statusLabel,
  });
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
  if (!roomIsBookable(room)) throw new QuotaError('此房型目前未開放線上訂房');

  const checkoutMode = getCheckoutMode();
  if (isProductionRuntime() && checkoutMode === 'mock') {
    throw new QuotaError('正式環境已關閉模擬付款');
  }

  const db = await getDB();
  const expiresAt = checkoutMode === 'line_confirm' ? null : new Date(Date.now() + HOLD_MINUTES * 60 * 1000);
  const orderId = `OB${Date.now()}${nanoid(6)}`;
  const checkoutToken = nanoid(32);
  const initialStatus = checkoutMode === 'line_confirm' ? 'pending_confirmation' : 'pending_payment';

  const bookingId = await db.transaction(async tx => {
    await reserveQuotaInTx(tx, room, input.checkInDate, input.checkOutDate, quantity);
    const result = await tx.execute(sql`
      INSERT INTO bookings (
        roomTypeId, guestName, guestEmail, guestPhone, checkInDate, checkOutDate,
        numberOfGuests, totalPrice, specialRequests, status, paymentStatus, bookingMode,
        restHours, source, arrivalTime, quantity, linePayOrderId, checkoutToken, expiresAt, createdAt, updatedAt
      ) VALUES (
        ${input.roomTypeId}, ${input.guestName}, ${input.guestEmail || null}, ${input.guestPhone},
        ${`${input.checkInDate} 00:00:00`}, ${`${input.checkOutDate} 00:00:00`},
        ${input.numberOfGuests || room.capacity}, ${quote.total.toFixed(2)}, ${input.specialRequests || null},
        ${initialStatus}, 'pending_payment', 'overnight', ${input.restHours ?? null}, 'website',
        ${input.arrivalTime || null}, ${quantity}, ${orderId}, ${checkoutToken}, ${expiresAt}, NOW(), NOW()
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

  const created = await getBookingRecord(bookingId);
  if (created) {
    await notifyBooking(created, room.name, checkoutMode === 'line_confirm' ? '新預約待確認' : '新訂單待付款');
  }

  if (checkoutMode === 'line_confirm') {
    return {
      bookingId,
      confirmationCode: confirmationCode(bookingId),
      orderId,
      checkoutToken,
      transactionId: null,
      paymentUrl: null,
      mode: 'line_confirm' as const,
      total: quote.total,
      expiresAt,
      quote,
      roomName: room.name,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      guestName: input.guestName,
    };
  }

  const origin = getAppBaseUrl();
  try {
    const payment = await requestLinePayPayment({
      orderId,
      amount: Math.round(quote.total),
      productName: `${room.name} ${input.checkInDate}~${input.checkOutDate}`,
      confirmUrl: `${origin}/booking/linepay-confirm?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(checkoutToken)}`,
      cancelUrl: `${origin}/book?cancelled=1&orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(checkoutToken)}`,
      mockCheckoutUrl: `${origin}/booking/linepay-mock?token=${encodeURIComponent(checkoutToken)}`,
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
      checkoutToken,
      transactionId: payment.transactionId,
      paymentUrl: payment.paymentUrl,
      mode: payment.mode,
      total: quote.total,
      expiresAt,
      quote,
      roomName: room.name,
    };
  } catch (error) {
    await cancelUnpaidBooking(bookingId, 'LINE Pay 建立付款失敗');
    throw error;
  }
}

async function getRoomInTx(tx: { select: Awaited<ReturnType<typeof getDB>>['select'] }, roomTypeId: number) {
  const rooms = await tx.select().from(roomTypes).where(sql`${roomTypes.id} = ${roomTypeId}`);
  return rooms[0] || null;
}

export async function confirmDirectPayment(input: { orderId?: string; transactionId?: string; checkoutToken?: string }) {
  const db = await getDB();

  // Keep every query on the transaction connection. The pool is intentionally small
  // (often 1 on serverless), so calling getDB() inside an open transaction deadlocks.
  const paid = await db.transaction(async tx => {
    const lookup = input.orderId
      ? await tx.execute(sql`SELECT * FROM bookings WHERE linePayOrderId = ${input.orderId} FOR UPDATE`)
      : input.transactionId
        ? await tx.execute(sql`SELECT * FROM bookings WHERE linePayTransactionId = ${input.transactionId} FOR UPDATE`)
        : null;
    const lockedRows = lookup ? asRows<Booking>(lookup) : [];
    const booking: Booking | null = lockedRows[0] || null;
    if (!booking) {
      throw new QuotaError('找不到此筆付款訂單');
    }

    if (input.checkoutToken && booking.checkoutToken && input.checkoutToken !== booking.checkoutToken) {
      throw new QuotaError('付款確認憑證不正確');
    }

    const room = await getRoomInTx(tx, booking.roomTypeId);
    const roomName = room?.name || `房型 #${booking.roomTypeId}`;

    if (booking.status === 'paid' || booking.paymentStatus === 'paid') {
      return { booking, roomName, alreadyPaid: true as const };
    }

    if (booking.status !== 'pending_payment' && booking.status !== 'expired') {
      throw new QuotaError('此訂單已無法完成付款');
    }

    const expired = booking.status === 'expired' || Boolean(booking.expiresAt && new Date(booking.expiresAt).getTime() < Date.now());
    if (expired) {
      if (!room) throw new QuotaError('房型不存在');
      try {
        await reserveQuotaInTx(
          tx,
          room,
          dateFromDb(booking.checkInDate),
          dateFromDb(booking.checkOutDate),
          booking.quantity || 1,
        );
      } catch {
        throw new QuotaError('付款已逾時且配額已滿，請重新訂房');
      }
    }

    const transactionId = booking.linePayTransactionId;
    if (!transactionId) {
      throw new QuotaError('缺少 LINE Pay 交易編號');
    }
    if (input.transactionId && input.transactionId !== transactionId) {
      throw new QuotaError('交易編號與訂單不符');
    }
    if (transactionId.startsWith('MOCK') && (isProductionRuntime() || getCheckoutMode() !== 'mock')) {
      throw new QuotaError('正式環境不接受模擬交易');
    }

    const amount = Math.round(Number(booking.totalPrice));
    const confirmRaw = await confirmLinePayPayment(transactionId, amount);

    await tx.update(bookings).set({
      status: 'paid',
      paymentStatus: 'paid',
      expiresAt: null,
    }).where(sql`${bookings.id} = ${booking.id}`);

    await tx.update(paymentDetails).set({
      paymentStatus: 'received',
      providerTransactionId: transactionId,
      confirmedAt: new Date(),
      rawCallbackJson: JSON.stringify(confirmRaw),
    }).where(sql`${paymentDetails.bookingId} = ${booking.id}`);

    return {
      booking: { ...booking, status: 'paid' as const, paymentStatus: 'paid' as const },
      roomName,
      alreadyPaid: false as const,
    };
  });

  if (!paid.alreadyPaid) {
    await pushCounterNotification({
      eventType: 'booking_paid',
      title: 'LINE Pay 已付款',
      bookingId: paid.booking.id,
      roomTypeId: paid.booking.roomTypeId,
      messageText: formatBookingNotice('LINE Pay 已付款', {
        ...paid.booking,
        roomName: paid.roomName,
      }),
    });
    await notifyBooking(paid.booking, paid.roomName, 'LINE Pay 已付款');
  }

  return { ...serializePublicBooking(paid.booking), roomName: paid.roomName };
}

export async function cancelUnpaidBooking(bookingId: number, reason = '取消付款') {
  const db = await getDB();
  await db.transaction(async tx => {
    const rows = asRows<Booking>(
      await tx.execute(sql`SELECT * FROM bookings WHERE id = ${bookingId} FOR UPDATE`),
    );
    const booking = rows[0];
    if (!booking) return;
    if (
      booking.status !== 'pending_payment'
      && booking.status !== 'pending'
      && booking.status !== 'pending_confirmation'
    ) return;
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

export async function cancelCheckoutByOrder(orderId: string, checkoutToken?: string) {
  const booking = await findByOrderOrTransaction(orderId);
  if (!booking) throw new QuotaError('找不到此筆訂單');
  if (!checkoutToken || !booking.checkoutToken || checkoutToken !== booking.checkoutToken) {
    throw new QuotaError('取消付款需要有效的結帳憑證');
  }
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

function holdsQuota(status: string | null | undefined): boolean {
  return status === 'pending_payment'
    || status === 'pending'
    || status === 'pending_confirmation'
    || status === 'confirmed'
    || status === 'cash_on_site'
    || status === 'paid'
    || status === 'checked_in'
    || status === 'completed';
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
    if (holdsQuota(booking.status) && booking.status !== 'paid') {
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

export async function adminConfirmBooking(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'confirmed' || booking.status === 'paid') {
    return { success: true, alreadyConfirmed: true };
  }
  if (booking.status !== 'pending' && booking.status !== 'pending_confirmation' && booking.status !== 'pending_payment') {
    throw new QuotaError('此訂單目前無法確認');
  }
  const db = await getDB();
  await db.update(bookings).set({ status: 'confirmed' }).where(sql`${bookings.id} = ${bookingId}`);
  return { success: true };
}

export async function adminMarkPaid(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'paid' || booking.paymentStatus === 'paid') {
    return { success: true, alreadyPaid: true };
  }
  if (booking.status === 'cancelled' || booking.status === 'expired' || booking.status === 'refunded') {
    throw new QuotaError('已取消或逾期訂單無法標記已付款');
  }

  const db = await getDB();
  if (!holdsQuota(booking.status)) {
    const room = await getRoom(booking.roomTypeId);
    if (!room) throw new QuotaError('房型不存在');
    await db.transaction(async tx => {
      await reserveQuotaInTx(
        tx,
        room,
        dateFromDb(booking.checkInDate),
        dateFromDb(booking.checkOutDate),
        booking.quantity || 1,
      );
      await tx.update(bookings).set({
        status: 'paid',
        paymentStatus: 'paid',
        expiresAt: null,
      }).where(sql`${bookings.id} = ${bookingId}`);
    });
  } else {
    await db.update(bookings).set({
      status: 'paid',
      paymentStatus: 'paid',
      expiresAt: null,
    }).where(sql`${bookings.id} = ${bookingId}`);
  }

  const room = await getRoom(booking.roomTypeId);
  const paid = { ...booking, status: 'paid' as const, paymentStatus: 'paid' as const };
  await notifyBooking(paid, room?.name || `房型 #${booking.roomTypeId}`, '已標記付款');
  return { success: true };
}

export async function adminDeleteBooking(bookingId: number) {
  await adminCancelBooking(bookingId);
  return { success: true, id: bookingId };
}

export async function adminCheckInBooking(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'checked_in') {
    return { success: true, alreadyCheckedIn: true };
  }
  if (booking.status === 'cancelled' || booking.status === 'expired' || booking.status === 'refunded') {
    throw new QuotaError('已取消或逾期訂單無法辦理入住');
  }
  if (booking.status === 'completed') {
    throw new QuotaError('此訂單已完成退房');
  }
  const allowed = booking.status === 'confirmed'
    || booking.status === 'paid'
    || booking.status === 'cash_on_site'
    || booking.status === 'pending'
    || booking.status === 'pending_confirmation'
    || booking.status === 'pending_payment';
  if (!allowed) {
    throw new QuotaError('此訂單目前無法辦理入住');
  }
  const db = await getDB();
  await db.update(bookings).set({ status: 'checked_in' }).where(sql`${bookings.id} = ${bookingId}`);
  return { success: true };
}

export async function adminCompleteCheckout(bookingId: number) {
  const booking = await getBookingRecord(bookingId);
  if (!booking) throw new QuotaError('找不到此訂單');
  if (booking.status === 'completed') {
    return { success: true, alreadyCompleted: true };
  }
  if (booking.status === 'cancelled' || booking.status === 'expired' || booking.status === 'refunded') {
    throw new QuotaError('已取消或逾期訂單無法完成退房');
  }
  const db = await getDB();
  await db.update(bookings).set({ status: 'completed' }).where(sql`${bookings.id} = ${bookingId}`);
  return { success: true };
}

export async function adminUpdateBookingStatus(bookingId: number, status: string) {
  if (status === 'cancelled') {
    return adminCancelBooking(bookingId);
  }
  if (status === 'paid') {
    return adminMarkPaid(bookingId);
  }
  if (status === 'confirmed') {
    return adminConfirmBooking(bookingId);
  }
  if (status === 'checked_in') {
    return adminCheckInBooking(bookingId);
  }
  if (status === 'completed') {
    return adminCompleteCheckout(bookingId);
  }
  throw new QuotaError('不支援的訂單狀態');
}

export function serializePublicBooking(booking: Booking) {
  return {
    id: booking.id,
    confirmationCode: booking.confirmationCode || confirmationCode(booking.id),
    roomTypeId: booking.roomTypeId,
    guestName: booking.guestName,
    guestPhone: maskPhone(booking.guestPhone),
    checkInDate: dateFromDb(booking.checkInDate),
    checkOutDate: dateFromDb(booking.checkOutDate),
    arrivalTime: booking.arrivalTime,
    quantity: booking.quantity || 1,
    totalPrice: booking.totalPrice,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    specialRequests: null,
    linePayOrderId: booking.linePayOrderId,
  };
}

export async function getPublicConfirmation(orderId?: string, transactionId?: string, checkoutToken?: string) {
  const booking = await findByOrderOrTransaction(orderId, transactionId);
  if (!booking) return null;
  if (checkoutToken && booking.checkoutToken && checkoutToken !== booking.checkoutToken) {
    return null;
  }
  const room = await getRoom(booking.roomTypeId);
  return {
    ...serializePublicBooking(booking),
    roomName: room?.name || `房型 #${booking.roomTypeId}`,
  };
}
