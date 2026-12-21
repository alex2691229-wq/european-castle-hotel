import { sql } from 'drizzle-orm';
import { getDB } from '../db.js';
import { bookings, roomAvailability, roomTypes, type RoomType } from '../../../drizzle/schema.js';
import { dateFromDb, eachNight, toSqlDateTime } from './dates.js';
import { nightlyRate, stayTotal } from './pricing.js';

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof getDB>>['transaction']>[0]>[0];

export class QuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaError';
  }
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

export async function expireStalePendingBookings(): Promise<number> {
  const db = await getDB();
  const stale = await db.select().from(bookings).where(
    sql`${bookings.status} = 'pending_payment' AND ${bookings.expiresAt} IS NOT NULL AND ${bookings.expiresAt} < NOW()`,
  );

  let expired = 0;
  for (const booking of stale) {
    await db.transaction(async tx => {
      const locked = asRows<{ id: number; status: string; roomTypeId: number; quantity: number; checkInDate: Date; checkOutDate: Date }>(
        await tx.execute(sql`SELECT id, status, roomTypeId, quantity, checkInDate, checkOutDate FROM bookings WHERE id = ${booking.id} FOR UPDATE`),
      )[0];
      if (!locked || locked.status !== 'pending_payment') return;
      await releaseQuotaInTx(tx, locked.roomTypeId, dateFromDb(locked.checkInDate), dateFromDb(locked.checkOutDate), locked.quantity || 1);
      await tx.execute(sql`UPDATE bookings SET status = 'expired', paymentStatus = 'expired', updatedAt = NOW() WHERE id = ${locked.id}`);
      expired += 1;
    });
  }
  return expired;
}

async function lockOrCreateAvailability(
  tx: Tx,
  room: RoomType,
  dateStr: string,
) {
  const sqlDate = toSqlDateTime(dateStr);
  await tx.execute(sql`
    INSERT INTO room_availability (roomTypeId, date, isAvailable, maxSalesQuantity, bookedQuantity, createdAt, updatedAt)
    VALUES (${room.id}, ${sqlDate}, true, ${room.maxSalesQuantity}, 0, NOW(), NOW())
    ON DUPLICATE KEY UPDATE roomTypeId = roomTypeId
  `);

  const rows = asRows<{
    id: number;
    isAvailable: number | boolean;
    maxSalesQuantity: number;
    bookedQuantity: number;
    weekdayPrice: string | null;
    weekendPrice: string | null;
    isHolidayOverride: number | boolean | null;
  }>(await tx.execute(sql`
    SELECT id, isAvailable, maxSalesQuantity, bookedQuantity, weekdayPrice, weekendPrice, isHolidayOverride
    FROM room_availability
    WHERE roomTypeId = ${room.id} AND date = ${sqlDate}
    FOR UPDATE
  `));

  const row = rows[0];
  if (!row) {
    throw new QuotaError('無法鎖定當日線上配額，請稍後再試');
  }
  return row;
}

export async function reserveQuotaInTx(
  tx: Tx,
  room: RoomType,
  checkIn: string,
  checkOut: string,
  quantity: number,
) {
  const nights = eachNight(checkIn, checkOut);
  if (nights.length === 0) {
    throw new QuotaError('退房日期必須晚於入住日期');
  }

  for (const dateStr of nights) {
    const row = await lockOrCreateAvailability(tx, room, dateStr);
    const available = Boolean(row.isAvailable);
    const remaining = Number(row.maxSalesQuantity) - Number(row.bookedQuantity);
    if (!available || remaining < quantity) {
      throw new QuotaError(`${dateStr} ${room.name} 線上配額不足或已關房`);
    }
    await tx.execute(sql`
      UPDATE room_availability
      SET bookedQuantity = bookedQuantity + ${quantity}, updatedAt = NOW()
      WHERE id = ${row.id}
        AND isAvailable = true
        AND bookedQuantity + ${quantity} <= maxSalesQuantity
    `);
  }
}

export async function releaseQuotaInTx(
  tx: Tx,
  roomTypeId: number,
  checkIn: string,
  checkOut: string,
  quantity: number,
) {
  for (const dateStr of eachNight(checkIn, checkOut)) {
    const sqlDate = toSqlDateTime(dateStr);
    await tx.execute(sql`
      UPDATE room_availability
      SET bookedQuantity = GREATEST(bookedQuantity - ${quantity}, 0), updatedAt = NOW()
      WHERE roomTypeId = ${roomTypeId} AND date = ${sqlDate}
    `);
  }
}

export async function quoteStay(roomTypeId: number, checkIn: string, checkOut: string, quantity: number) {
  await expireStalePendingBookings();
  const db = await getDB();
  const rooms = await db.select().from(roomTypes).where(sql`${roomTypes.id} = ${roomTypeId}`);
  const room = rooms[0];
  if (!room) {
    throw new QuotaError('房型不存在');
  }
  if (room.isAvailable === false || (room as { isActive?: boolean | number | null }).isActive === false || (room as { isActive?: boolean | number | null }).isActive === 0) {
    throw new QuotaError('此房型目前未開放線上訂房');
  }

  const nights = eachNight(checkIn, checkOut);
  const availabilityRows = await db.select().from(roomAvailability).where(
    sql`${roomAvailability.roomTypeId} = ${roomTypeId} AND DATE(${roomAvailability.date}) >= ${checkIn} AND DATE(${roomAvailability.date}) < ${checkOut}`,
  );
  const availabilityByDate = new Map(availabilityRows.map(row => [dateFromDb(row.date), row]));

  let remaining = Number.POSITIVE_INFINITY;
  let bookable: boolean = Boolean(room.isAvailable);
  const nightly = nights.map(dateStr => {
    const row = availabilityByDate.get(dateStr);
    const maxSalesQuantity = row?.maxSalesQuantity ?? room.maxSalesQuantity;
    const bookedQuantity = row?.bookedQuantity ?? 0;
    const isAvailable = row ? Boolean(row.isAvailable) : true;
    const left = Math.max(0, maxSalesQuantity - bookedQuantity);
    remaining = Math.min(remaining, isAvailable ? left : 0);
    if (!isAvailable || left < quantity) bookable = false;
    return {
      date: dateStr,
      rate: nightlyRate(room, row, dateStr),
      remaining: isAvailable ? left : 0,
      maxSalesQuantity,
      bookedQuantity,
      isAvailable,
    };
  });

  const priced = stayTotal(room, availabilityByDate, nights, quantity);
  return {
    roomTypeId: room.id,
    roomName: room.name,
    checkIn,
    checkOut,
    nights: nights.length,
    quantity,
    remaining: Number.isFinite(remaining) ? remaining : room.maxSalesQuantity,
    bookable: bookable && priced.total > 0,
    nightly,
    total: priced.total,
  };
}

export async function getAvailabilityMatrix(startDate: string, endDate: string) {
  await expireStalePendingBookings();
  const db = await getDB();
  const rooms = await db.select().from(roomTypes);
  const rows = await db.select().from(roomAvailability).where(
    sql`DATE(${roomAvailability.date}) >= ${startDate} AND DATE(${roomAvailability.date}) <= ${endDate}`,
  );

  return rooms
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id)
    .map(room => ({
      roomTypeId: room.id,
      roomName: room.name,
      defaultQuota: room.maxSalesQuantity,
      weekdayPrice: Number(room.price),
      weekendPrice: Number(room.weekendPrice ?? room.price),
      dates: rows
        .filter(row => row.roomTypeId === room.id)
        .map(row => ({
          date: dateFromDb(row.date),
          isAvailable: Boolean(row.isAvailable),
          maxSalesQuantity: row.maxSalesQuantity,
          bookedQuantity: row.bookedQuantity,
          remaining: Math.max(0, row.maxSalesQuantity - row.bookedQuantity),
          weekdayPrice: row.weekdayPrice ? Number(row.weekdayPrice) : null,
          weekendPrice: row.weekendPrice ? Number(row.weekendPrice) : null,
          isHolidayOverride: row.isHolidayOverride,
          reason: row.reason,
        })),
    }));
}

export async function upsertAvailabilityCells(input: {
  roomTypeIds: number[];
  dates: string[];
  maxSalesQuantity?: number;
  weekdayPrice?: number | null;
  weekendPrice?: number | null;
  isHolidayOverride?: boolean | null;
  isAvailable?: boolean;
  reason?: string | null;
  updatedBy?: string | null;
}) {
  const db = await getDB();
  const rooms = await db.select().from(roomTypes);
  const roomMap = new Map(rooms.map(room => [room.id, room]));

  await db.transaction(async tx => {
    for (const roomTypeId of input.roomTypeIds) {
      const room = roomMap.get(roomTypeId);
      if (!room) continue;
      for (const dateStr of input.dates) {
        const sqlDate = toSqlDateTime(dateStr);
        await tx.execute(sql`
          INSERT INTO room_availability (roomTypeId, date, isAvailable, maxSalesQuantity, bookedQuantity, createdAt, updatedAt)
          VALUES (${room.id}, ${sqlDate}, true, ${room.maxSalesQuantity}, 0, NOW(), NOW())
          ON DUPLICATE KEY UPDATE roomTypeId = roomTypeId
        `);

        const sets: ReturnType<typeof sql>[] = [sql`updatedAt = NOW()`];
        if (input.maxSalesQuantity !== undefined) sets.push(sql`maxSalesQuantity = ${input.maxSalesQuantity}`);
        if (input.weekdayPrice !== undefined) sets.push(sql`weekdayPrice = ${input.weekdayPrice}`);
        if (input.weekendPrice !== undefined) sets.push(sql`weekendPrice = ${input.weekendPrice}`);
        if (input.isHolidayOverride !== undefined) sets.push(sql`isHolidayOverride = ${input.isHolidayOverride}`);
        if (input.isAvailable !== undefined) sets.push(sql`isAvailable = ${input.isAvailable}`);
        if (input.reason !== undefined) sets.push(sql`reason = ${input.reason}`);
        if (input.updatedBy !== undefined) sets.push(sql`updatedBy = ${input.updatedBy}`);

        await tx.execute(sql`
          UPDATE room_availability
          SET ${sql.join(sets, sql`, `)}
          WHERE roomTypeId = ${room.id} AND date = ${sqlDate}
        `);
      }
    }
  });
}
