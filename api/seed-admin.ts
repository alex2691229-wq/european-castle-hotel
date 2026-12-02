import bcrypt from 'bcryptjs';
import { ensureDB } from './db.js';
import { users } from '../drizzle/schema.js';
import { eq } from 'drizzle-orm';

/**
 * Create the admin account when it does not exist.
 * Not exposed as an HTTP route. Password comes only from ADMIN_PASSWORD.
 */
export async function seedAdminAccount() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const db = await ensureDB();

  const existingAdmin = await db.select().from(users).where(eq(users.username, username)).limit(1);
  if (existingAdmin.length > 0) {
    console.log('[Seed] Admin account already exists');
    return;
  }

  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error('ADMIN_PASSWORD environment variable is not set');
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  await db.insert(users).values({
    username,
    name: 'Administrator',
    email: 'admin@hotel.local',
    passwordHash: hashedPassword,
    role: 'admin',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  console.log('[Seed] Admin account created');
}

export default function handler(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  res.status(404).json({ error: 'Not found' });
}
