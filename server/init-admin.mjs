import { drizzle } from 'drizzle-orm/mysql2';
import { users } from '../drizzle/schema';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';

const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';

if (!DATABASE_URL) {
  console.error('DATABASE_URL environment variable is not set');
  process.exit(1);
}

if (!ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD environment variable is not set');
  process.exit(1);
}

let db;
try {
  db = drizzle(DATABASE_URL);
} catch (error) {
  console.error('Database connection failed');
  process.exit(1);
}

async function initAdmin() {
  const existingAdmin = await db.select().from(users).where(eq(users.username, ADMIN_USERNAME)).limit(1);

  if (existingAdmin.length > 0) {
    console.log('Admin account already exists');
    return;
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  await db.insert(users).values({
    username: ADMIN_USERNAME,
    passwordHash,
    name: '管理員',
    role: 'admin',
    loginMethod: 'password',
    status: 'active',
  });

  console.log('Admin account created from ADMIN_PASSWORD');
}

initAdmin().then(() => {
  process.exit(0);
}).catch(error => {
  console.error(error instanceof Error ? error.message : 'Initialization failed');
  process.exit(1);
});
