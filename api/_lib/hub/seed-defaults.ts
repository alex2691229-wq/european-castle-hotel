import { sql } from 'drizzle-orm';
import { getDB } from '../db.js';
import { roomTypes } from '../../../drizzle/schema.js';
import { OUBAO_DEFAULT_ROOM_TYPES } from './oubao-defaults.js';

export async function loadOubaoDefaultRoomTypes() {
  const db = await getDB();
  const existing = await db.select().from(roomTypes);
  const existingNames = new Set(existing.map(room => room.name));
  const created: string[] = [];
  const skipped: string[] = [];

  for (const room of OUBAO_DEFAULT_ROOM_TYPES) {
    if (existingNames.has(room.name)) {
      skipped.push(room.name);
      continue;
    }
    await db.insert(roomTypes).values({
      name: room.name,
      nameEn: room.nameEn,
      description: room.description,
      capacity: room.capacity,
      price: room.price,
      weekendPrice: room.weekendPrice,
      maxSalesQuantity: room.maxSalesQuantity,
      isAvailable: true,
      displayOrder: room.displayOrder,
    });
    created.push(room.name);
  }

  return {
    created,
    skipped,
    message: created.length
      ? `已新增 ${created.length} 款預設房型，既有房型未覆蓋。`
      : '六款預設房型皆已存在，未覆蓋既有資料。',
  };
}

export async function listRoomTypesSafe() {
  const db = await getDB();
  return db.select().from(roomTypes).orderBy(sql`${roomTypes.displayOrder} ASC`);
}
