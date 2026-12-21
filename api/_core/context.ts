import type { User } from '../../drizzle/schema.js';
import type { IncomingMessage } from 'http';
import type { ServerResponse } from 'http';
import { parse as parseCookieHeader } from 'cookie';
import { sdk } from './sdk.js';
import { verify } from './jwt.js';
import { COOKIE_NAME } from '../_shared/const.js';

function readCookies(req: { cookies?: Record<string, unknown>; headers?: { cookie?: string | string[] } }): Record<string, string> {
  if (req.cookies && typeof req.cookies === "object") {
    const parsed: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.cookies)) {
      if (typeof value === "string") parsed[key] = value;
    }
    if (Object.keys(parsed).length > 0) return parsed;
  }

  const header = req.headers?.cookie;
  const raw = Array.isArray(header) ? header.join("; ") : header;
  if (!raw) return {};
  return parseCookieHeader(raw);
}

export type TrpcContext = {
  req: IncomingMessage | any;
  res: ServerResponse | any;
  user: User | null;
};

export async function createContext(
  opts: { req: IncomingMessage | any; res: ServerResponse | any }
): Promise<TrpcContext> {
  let user: User | null = null;

  try {
    // 首先嘗試使用 Manus SDK 驗證（用於 Google 登入）
    if (sdk && typeof sdk.authenticateRequest === 'function') {
      user = await sdk.authenticateRequest(opts.req);
    }
  } catch (error) {
    // 如果 SDK 驗證失敗，嘗試驗證本地 JWT token
    try {
      const token = readCookies(opts.req)[COOKIE_NAME];
      console.log(`[AUTH] Cookie name: ${COOKIE_NAME}, Token exists: ${!!token}`);
      
      if (token) {
        const payload = verify(token) as any;
        console.log(`[AUTH] JWT verified successfully for user: ${payload.username}`);
        
        // 將 JWT payload 轉換為 User 對象
        user = {
          id: payload.id || 0,
          openId: `local-${payload.username || payload.id}`,
          username: payload.username || null,
          name: payload.name || null,
          email: null,
          passwordHash: null,
          role: payload.role || 'user',
          status: 'active',
          loginMethod: 'local',
          lastSignedIn: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        } as User;
      } else {
        console.log(`[AUTH] No token found in cookies`);
      }
    } catch (jwtError) {
      // JWT 驗證也失敗，用戶未認證
      console.log(`[AUTH] JWT verification failed:`, jwtError instanceof Error ? jwtError.message : jwtError);
      user = null;
    }
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
