import type { VercelRequest, VercelResponse } from '@vercel/node';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';

import { getDB, getAllRoomTypes, seedFacilitiesIfEmpty, seedNewsIfEmpty, seedRoomTypesIfEmpty } from './_lib/db.js';
import { appRouter } from './_lib/routers.js';
import { createContext } from './_core/context.js';
import { seedAdminAccount } from './_lib/seed-admin.js';
import uploadHandler from './upload.js';
import { ensureQuotaHubSchema } from './_lib/hub/schema-ensure.js';
import { applySecurityHeaders, corsOrigin } from './_lib/hub/security-headers.js';

const BLOCKED_API_PATHS = ['/api/debug-seed', '/api/init-admin', '/api/migrate', '/api/seed-admin'];

function isBlockedApiPath(url: string | undefined): boolean {
  if (!url) return false;
  return BLOCKED_API_PATHS.some(path => url.includes(path));
}

// Seed data on startup. Failures are logged and do not block public or auth routes.
let seedingPromise: Promise<void> | null = null;

async function ensureSeeding() {
  if (!seedingPromise) {
    seedingPromise = Promise.all([
      seedAdminAccount().catch(error => {
        console.error('[Startup] Failed to seed admin account:', error instanceof Error ? error.message : 'unknown error');
      }),
      seedRoomTypesIfEmpty().catch(error => {
        console.error('[Startup] Failed to seed room types:', error instanceof Error ? error.message : 'unknown error');
      }),
      seedFacilitiesIfEmpty().catch(error => {
        console.error('[Startup] Failed to seed facilities:', error instanceof Error ? error.message : 'unknown error');
      }),
      seedNewsIfEmpty().catch(error => {
        console.error('[Startup] Failed to seed news:', error instanceof Error ? error.message : 'unknown error');
      }),
      ensureQuotaHubSchema().catch(error => {
        console.error('[Startup] Failed to ensure quota hub schema:', error instanceof Error ? error.message : 'unknown error');
      }),
    ]).then(() => {});
  }
  return seedingPromise;
}

ensureSeeding().catch(error => {
  console.error('[Init] Seeding error:', error instanceof Error ? error.message : 'unknown error');
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (isBlockedApiPath(req.url)) {
    return res.status(404).json({ error: 'Not found' });
  }

  try {
    await ensureSeeding();
  } catch (error) {
    console.error('[Handler] Seeding error:', error instanceof Error ? error.message : 'unknown error');
  }

  applySecurityHeaders(res);
  res.setHeader('Access-Control-Allow-Origin', corsOrigin());
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    if (req.url?.includes('/api/upload')) {
      return uploadHandler(req, res);
    }

    if (req.url?.includes('/api/health/db')) {
      try {
        await getDB();
        return res.json({
          status: 'connected',
          message: 'Database connection successful',
          timestamp: new Date().toISOString()
        });
      } catch {
        console.error('[Health] Database check failed');
        return res.status(503).json({
          status: 'error',
          message: 'Database connection failed',
          timestamp: new Date().toISOString()
        });
      }
    }

    if (req.url?.includes('/api/status')) {
      return res.status(404).json({ error: 'Not found' });
    }

    if (req.url?.includes('/api/room-types')) {
      try {
        const rooms = await getAllRoomTypes();
        return res.json(rooms);
      } catch (error) {
        console.error('[RoomTypes] Failed to fetch room types');
        return res.status(500).json({
          error: 'Failed to fetch room types'
        });
      }
    }

    if (req.url?.startsWith('/api/trpc')) {
      const fullUrl = `http://${req.headers.host || 'localhost'}${req.url}`;
      const response = await fetchRequestHandler({
        endpoint: '/api/trpc',
        req: new Request(fullUrl, {
          method: req.method,
          headers: req.headers as HeadersInit,
          body: req.method !== 'GET' && req.method !== 'HEAD'
            ? JSON.stringify(req.body)
            : undefined,
        }),
        router: appRouter,
        createContext: async () => createContext({ req, res }),
      });

      res.status(response.status);
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });

      const body = await response.text();
      return res.send(body);
    }

    return res.status(404).json({
      error: 'Not found'
    });
  } catch (error) {
    console.error('[API Error]', error instanceof Error ? error.message : 'unknown error');
    return res.status(500).json({
      error: 'Internal server error'
    });
  }
}
