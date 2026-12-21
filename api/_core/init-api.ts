// @ts-nocheck
import { Express } from 'express';
import { getDB } from '../_lib/db.js';

export async function registerInitRoutes(app: Express) {
  app.get('/api/health/db', async (_req, res) => {
    try {
      await getDB();
      res.json({
        status: 'connected',
        message: 'Database connection successful',
        timestamp: new Date().toISOString()
      });
    } catch {
      console.error('[Health] Database check failed');
      res.status(503).json({
        status: 'error',
        message: 'Database connection failed'
      });
    }
  });
}
