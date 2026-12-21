const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

type AttemptRecord = {
  failures: number;
  resetAt: number;
};

const attempts = new Map<string, AttemptRecord>();

function pruneExpired(now: number) {
  attempts.forEach((record, key) => {
    if (record.resetAt <= now) {
      attempts.delete(key);
    }
  });
}

export function getClientIp(req: { headers?: Record<string, unknown>; socket?: { remoteAddress?: string } } | undefined): string {
  const realIp = req?.headers?.['x-real-ip'];
  const real = Array.isArray(realIp) ? realIp[0] : realIp;
  if (typeof real === 'string' && real.trim()) {
    return real.trim();
  }
  const forwarded = req?.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',')[0]?.trim() || 'unknown';
  }
  return req?.socket?.remoteAddress || 'unknown';
}

export function loginRateLimitKey(ip: string, username: string): string {
  return `${ip}::${username.trim().toLowerCase()}`;
}

export function isLoginRateLimited(key: string, now = Date.now()): boolean {
  pruneExpired(now);
  const record = attempts.get(key);
  return Boolean(record && record.resetAt > now && record.failures >= MAX_FAILURES);
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  pruneExpired(now);
  const record = attempts.get(key);
  if (!record || record.resetAt <= now) {
    attempts.set(key, { failures: 1, resetAt: now + WINDOW_MS });
    return;
  }
  record.failures += 1;
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}

export function resetLoginRateLimitForTests(): void {
  attempts.clear();
}
