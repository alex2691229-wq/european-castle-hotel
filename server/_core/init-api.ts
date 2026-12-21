import { Express } from 'express';
import { getDb } from '../db';

export async function registerInitRoutes(app: Express) {
  app.get('/api/health/db', async (_req, res) => {
    try {
      const db = await getDb();
      if (!db) {
        return res.status(503).json({
          status: 'disconnected',
          message: 'Database connection failed'
        });
      }

      res.json({
        status: 'connected',
        message: 'Database connection successful',
        timestamp: new Date().toISOString()
      });
    } catch {
      console.error('[Health] Database check failed');
      res.status(503).json({
        status: 'error',
        message: 'Database query failed'
      });
    }
  });
}
