import express from 'express';
import sourcesRouter from './sources.js';
import conversionsRouter from './conversions.js';
import monitoringRouter from './monitoring.js';
import authRouter from './auth.js';
import eventsRouter from './events.js';
import MonitoringController from '../controllers/monitoringController.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = express.Router();
const monitoringController = new MonitoringController();

// ── Public routes ───────────────────────────────────────────────────────────
// The complete list of what answers without a session. routes/access.test.ts
// fails as soon as a route is reachable without a session and is not listed in
// PUBLIC_ROUTES — adding a public route is a deliberate, reviewed act.

// Liveness probe (Docker HEALTHCHECK): no I/O, no data.
router.get('/health', (_req, res) => {
  res.json({
    success: true,
    message: 'Doc2AI API is running',
    timestamp: new Date().toISOString(),
  });
});

// Readiness probe polled by Uptime Kuma: the status alone without a session,
// the probe details only for the signed-in owner.
router.get(
  '/monitoring/health',
  optionalAuth,
  monitoringController.healthCheck.bind(monitoringController),
);

// Sign-in flow: only /auth/google and /auth/google/callback are public (see auth.ts).
router.use('/auth', authRouter);

// ── Everything below requires a session: deny by default ────────────────────
router.use(requireAuth);

router.use('/sources', sourcesRouter);
router.use('/conversions', conversionsRouter);
router.use('/monitoring', monitoringRouter);
router.use('/events', eventsRouter);

router.get('/', (_req, res) => {
  res.json({
    name: 'Doc2AI Backend API',
    endpoints: {
      sources: '/api/sources',
      conversions: '/api/conversions',
      monitoring: '/api/monitoring',
      auth: '/api/auth',
      events: '/api/events',
    },
  });
});

export const PUBLIC_ROUTES = [
  'GET /health',
  'GET /monitoring/health',
  'GET /auth/google',
  'GET /auth/google/callback',
] as const;

export default router;
