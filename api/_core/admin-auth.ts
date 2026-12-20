import { parse as parseCookieHeader } from 'cookie';
import { COOKIE_NAME } from '../_shared/const.js';
import { verify } from './jwt.js';

export type AdminAuthResult =
  | { ok: true; user: { id: number; username?: string | null; role: string } }
  | { ok: false; status: 401 | 403; message: string };

function readCookieHeader(req: { cookies?: Record<string, unknown>; headers?: { cookie?: string | string[] } }): Record<string, string> {
  if (req.cookies && typeof req.cookies === 'object') {
    const parsed: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.cookies)) {
      if (typeof value === 'string') parsed[key] = value;
    }
    if (Object.keys(parsed).length > 0) return parsed;
  }

  const header = req.headers?.cookie;
  const raw = Array.isArray(header) ? header.join('; ') : header;
  if (!raw) return {};
  return parseCookieHeader(raw);
}

export function authenticateAdminRequest(req: {
  cookies?: Record<string, unknown>;
  headers?: { cookie?: string | string[]; authorization?: string | string[] };
}): AdminAuthResult {
  const cookies = readCookieHeader(req);
  let token = cookies[COOKIE_NAME];

  if (!token) {
    const authorization = req.headers?.authorization;
    const raw = Array.isArray(authorization) ? authorization[0] : authorization;
    if (typeof raw === 'string' && raw.toLowerCase().startsWith('bearer ')) {
      token = raw.slice(7).trim();
    }
  }

  if (!token) {
    return { ok: false, status: 401, message: '請先登入管理後台' };
  }

  try {
    const payload = verify(token);
    if (payload.role !== 'admin') {
      return { ok: false, status: 403, message: '需要管理員權限' };
    }
    return {
      ok: true,
      user: {
        id: payload.id,
        username: payload.username,
        role: payload.role,
      },
    };
  } catch {
    return { ok: false, status: 401, message: '登入已失效，請重新登入' };
  }
}
