import bcrypt from 'bcryptjs';
import { ensureDB } from './db.js';
import { users } from '../../drizzle/schema.js';
import { eq } from 'drizzle-orm';

function adminUsername(): string {
  return process.env.ADMIN_USERNAME || 'admin';
}

function passwordResetRequested(): boolean {
  return (process.env.ADMIN_PASSWORD_RESET || '').trim().toLowerCase() === 'true';
}

function requireAdminPassword(): string {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error('ADMIN_PASSWORD environment variable is not set');
  }
  return password;
}

/**
 * Create the admin account when it is missing.
 * When ADMIN_PASSWORD_RESET=true, replace the existing account's password hash
 * with a hash of ADMIN_PASSWORD. This runs only from server startup, not from HTTP.
 */
export async function seedAdminAccount() {
  const username = adminUsername();
  const db = await ensureDB();
  const existingAdmin = await db.select().from(users).where(eq(users.username, username)).limit(1);

  if (existingAdmin.length > 0) {
    if (!passwordResetRequested()) {
      console.log('[Seed] Admin account already exists');
      return;
    }

    const passwordHash = await bcrypt.hash(requireAdminPassword(), 10);
    await db.update(users).set({
      passwordHash,
      updatedAt: new Date(),
    }).where(eq(users.username, username));

    console.log('[Seed] Admin password updated from ADMIN_PASSWORD.');
    console.log('[Seed] Unset ADMIN_PASSWORD_RESET before the next deploy so startup does not keep rewriting the hash.');
    return;
  }

  const passwordHash = await bcrypt.hash(requireAdminPassword(), 10);
  await db.insert(users).values({
    username,
    name: 'Administrator',
    email: 'admin@hotel.local',
    passwordHash,
    role: 'admin',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  console.log('[Seed] Admin account created');
  if (passwordResetRequested()) {
    console.log('[Seed] Unset ADMIN_PASSWORD_RESET before the next deploy.');
  }
}

export default function handler(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  res.status(404).json({ error: 'Not found' });
}
