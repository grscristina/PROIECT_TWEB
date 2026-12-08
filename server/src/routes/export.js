import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { writeExport } from '../services/exportService.js';

export const exportRouter = Router();

// Ruta nu citește niciun parametru: organizația este cea din sesiune (AC-09.3).
exportRouter.get('/', authenticate, requireRole('admin'), async (req, res) => {
  res.attachment(`export-${new Date().toISOString().slice(0, 10)}.zip`); // și Content-Type: application/zip
  try {
    await writeExport(req.ctx, res);
  } catch (err) {
    // Clientul a întrerupt descărcarea: nu este o eroare a serverului.
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
  }
});
