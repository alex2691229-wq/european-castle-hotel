import mysql from 'mysql2/promise';
import {
  clearLoginFailures as clearMemoryLoginFailures,
  isLoginRateLimited as isMemoryLoginRateLimited,
  recordLoginFailure as recordMemoryLoginFailure,
} from '../../_core/rate-limit.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const BOOKING_WINDOW_MS = 15 * 60 * 1000;
const BOOKING_IP_MAX = 8;
const BOOKING_PHONE_MAX = 4;

type MemoryHit = { count: number; resetAt: number };
const bookingMemory = new Map<string, MemoryHit>();

function connectionConfig() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not set');
  }
  const url = new URL(databaseUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 4000),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, '').split('?')[0],
    ssl: url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.searchParams.get('ssl') === 'false'
      ? undefined
      : { rejectUnauthorized: false },
  };
}

async function withConn<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await mysql.createConnection(connectionConfig());
  try {
    return await fn(conn);
  } finally {
    await conn.end();
  }
}

export async function ensureRateLimitTables(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  await withConn(async conn => {
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        attemptKey VARCHAR(191) NOT NULL,
        failures INT NOT NULL DEFAULT 0,
        resetAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY login_attempts_key_uidx (attemptKey)
      )
    `);
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS booking_rate_limits (
        id INT AUTO_INCREMENT PRIMARY KEY,
        limitKey VARCHAR(191) NOT NULL,
        hits INT NOT NULL DEFAULT 0,
        resetAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY booking_rate_limits_key_uidx (limitKey)
      )
    `);
  });
}

async function readAttempt(conn: mysql.Connection, key: string): Promise<{ failures: number; resetAt: Date } | null> {
  const [rows] = await conn.execute(
    'SELECT failures, resetAt FROM login_attempts WHERE attemptKey = ? LIMIT 1',
    [key],
  );
  const row = (rows as Array<{ failures: number; resetAt: Date }>)[0];
  return row || null;
}

export async function isLoginRateLimitedDb(key: string, now = Date.now()): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return isMemoryLoginRateLimited(key, now);
  }
  try {
    await ensureRateLimitTables();
    return await withConn(async conn => {
      const keys = [key, accountLockKey(key)];
      for (const attemptKey of keys) {
        const row = await readAttempt(conn, attemptKey);
        if (!row) continue;
        const resetAt = new Date(row.resetAt).getTime();
        if (resetAt > now && Number(row.failures) >= LOGIN_MAX_FAILURES) {
          return true;
        }
      }
      return false;
    });
  } catch (error) {
    console.error('[RateLimit] login check fallback:', error instanceof Error ? error.message : 'unknown error');
    return isMemoryLoginRateLimited(key, now);
  }
}

function accountLockKey(ipUserKey: string): string {
  const username = ipUserKey.split('::')[1] || ipUserKey;
  return `user::${username}`;
}

async function bumpLoginFailure(conn: mysql.Connection, key: string, now: number) {
  const resetAt = new Date(now + LOGIN_WINDOW_MS);
  await conn.execute(
    `INSERT INTO login_attempts (attemptKey, failures, resetAt)
     VALUES (?, 1, ?)
     ON DUPLICATE KEY UPDATE
       failures = IF(resetAt <= NOW(), 1, failures + 1),
       resetAt = IF(resetAt <= NOW(), VALUES(resetAt), resetAt)`,
    [key, resetAt],
  );
}

export async function recordLoginFailureDb(key: string, now = Date.now()): Promise<void> {
  recordMemoryLoginFailure(key, now);
  if (!process.env.DATABASE_URL) return;
  try {
    await ensureRateLimitTables();
    await withConn(async conn => {
      await bumpLoginFailure(conn, key, now);
      await bumpLoginFailure(conn, accountLockKey(key), now);
    });
  } catch (error) {
    console.error('[RateLimit] login record fallback:', error instanceof Error ? error.message : 'unknown error');
  }
}

export async function clearLoginFailuresDb(key: string): Promise<void> {
  clearMemoryLoginFailures(key);
  if (!process.env.DATABASE_URL) return;
  try {
    await withConn(async conn => {
      await conn.execute('DELETE FROM login_attempts WHERE attemptKey IN (?, ?)', [key, accountLockKey(key)]);
    });
  } catch (error) {
    console.error('[RateLimit] login clear fallback:', error instanceof Error ? error.message : 'unknown error');
  }
}

function memoryHit(key: string, max: number, now: number): boolean {
  const current = bookingMemory.get(key);
  if (!current || current.resetAt <= now) {
    bookingMemory.set(key, { count: 1, resetAt: now + BOOKING_WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > max;
}

async function dbHit(conn: mysql.Connection, key: string, max: number, now: number): Promise<boolean> {
  const resetAt = new Date(now + BOOKING_WINDOW_MS);
  await conn.execute(
    `INSERT INTO booking_rate_limits (limitKey, hits, resetAt)
     VALUES (?, 1, ?)
     ON DUPLICATE KEY UPDATE
       hits = IF(resetAt <= NOW(), 1, hits + 1),
       resetAt = IF(resetAt <= NOW(), VALUES(resetAt), resetAt)`,
    [key, resetAt],
  );
  const [rows] = await conn.execute(
    'SELECT hits, resetAt FROM booking_rate_limits WHERE limitKey = ? LIMIT 1',
    [key],
  );
  const row = (rows as Array<{ hits: number; resetAt: Date }>)[0];
  if (!row) return false;
  return Number(row.hits) > max && new Date(row.resetAt).getTime() > now;
}

export async function assertBookingRateLimit(ip: string, phone: string, now = Date.now()): Promise<void> {
  const normalizedPhone = phone.replace(/\D/g, '') || phone.trim();
  const ipKey = `ip::${ip || 'unknown'}`;
  const phoneKey = `phone::${normalizedPhone}`;

  if (!process.env.DATABASE_URL) {
    if (memoryHit(ipKey, BOOKING_IP_MAX, now) || memoryHit(phoneKey, BOOKING_PHONE_MAX, now)) {
      throw new Error('RATE_LIMITED');
    }
    return;
  }

  try {
    await ensureRateLimitTables();
    const limited = await withConn(async conn => {
      const ipLimited = await dbHit(conn, ipKey, BOOKING_IP_MAX, now);
      const phoneLimited = await dbHit(conn, phoneKey, BOOKING_PHONE_MAX, now);
      return ipLimited || phoneLimited;
    });
    if (limited) throw new Error('RATE_LIMITED');
  } catch (error) {
    if (error instanceof Error && error.message === 'RATE_LIMITED') throw error;
    console.error('[RateLimit] booking fallback:', error instanceof Error ? error.message : 'unknown error');
    if (memoryHit(ipKey, BOOKING_IP_MAX, now) || memoryHit(phoneKey, BOOKING_PHONE_MAX, now)) {
      throw new Error('RATE_LIMITED');
    }
  }
}

export function resetBookingRateLimitForTests(): void {
  bookingMemory.clear();
}
