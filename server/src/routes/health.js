import { Router } from 'express';
import { sequelize } from '../config/db.js';

export const healthRouter = Router();

/** GET /api/health: starea serviciului și a bazei de date (public, fără date sensibile). */
healthRouter.get('/', async (req, res) => {
  try {
    await sequelize.query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'unavailable' });
  }
});
