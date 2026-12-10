import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { initializeDatabase, closeDatabase } from './config/database.js';
import config from './config/env.js';
import logger from './config/logger.js';
import apiRoutes from './routes/index.js';
import { errorHandler, notFoundHandler, logError } from './middleware/errorHandler.js';
import { verifyOrigin } from './middleware/auth.js';
import { sanitizeInput } from './middleware/validation.js';
import monitoringService from './services/monitoringService.js';
import queueService from './services/queueService.js';
import fs from 'fs-extra';
import type { Server } from 'node:http';
import type { Express } from 'express';

const app = express();

app.set('trust proxy', 1);

/**
 * The whole HTTP stack, in order: security headers, CORS, rate limit, body
 * limits, input sanitizing, CSRF origin check, then the routes. Kept free of
 * side effects so tests run the exact production stack (routes/access.test.ts).
 */
export function configureApp(target: Express): Express {
  target.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
    }),
  );

  target.use(
    cors({
      origin: config.corsOrigin,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    }),
  );

  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    message: {
      success: false,
      message: 'Too many requests',
      error: 'Rate limit exceeded. Please try again later.',
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.originalUrl.startsWith('/api/events'),
  });
  target.use('/api/', limiter);

  target.use(express.json({ limit: '10mb' }));
  target.use(express.urlencoded({ extended: true, limit: '10mb' }));

  target.use(sanitizeInput);
  target.use(verifyOrigin);

  target.use(pinoHttp({ logger }));

  target.use('/api', apiRoutes);

  target.get('/', (_req: import('express').Request, res: import('express').Response) => {
    res.json({ name: 'Doc2AI Backend', status: 'running' });
  });

  target.use(logError);
  target.use(notFoundHandler);
  target.use(errorHandler);

  return target;
}

async function setupApp(): Promise<typeof app> {
  logger.info('Starting Doc2AI Backend...');

  await fs.ensureDir(config.storagePath);
  await fs.ensureDir(config.tempPath);
  logger.info('Storage directories created');

  configureApp(app);
  return app;
}

async function startServer(): Promise<Server> {
  try {
    await initializeDatabase();
    await setupApp();

    const externalPort = process.env['EXTERNAL_PORT'] ?? String(config.port);
    const server = app.listen(config.port, () => {
      logger.info(
        { port: externalPort, env: config.nodeEnv },
        `Doc2AI Backend running on port ${externalPort}`,
      );
      logger.info(`API available at: http://localhost:${externalPort}/api`);
    });

    logger.info('Starting queue processor...');
    try {
      await queueService.startProcessing(3);
      logger.info('Queue processor started successfully');
    } catch (error) {
      logger.error({ err: error }, 'Queue processor failed to start');
    }

    logger.info('Starting monitoring service...');
    try {
      await monitoringService.start();
      logger.info('Monitoring service started successfully');
    } catch (error) {
      logger.warn({ err: error }, 'Monitoring service failed to start');
    }

    const gracefulShutdown = async (signal: string): Promise<void> => {
      logger.info({ signal }, 'Graceful shutdown...');

      if (monitoringService.isRunning) {
        await monitoringService.stop();
      }

      logger.info('Closing queue...');
      await queueService.close();

      await closeDatabase();

      server.close(() => {
        logger.info('Doc2AI Backend stopped gracefully');
        process.exit(0);
      });

      setTimeout(() => {
        logger.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => void gracefulShutdown('SIGINT'));

    process.on('unhandledRejection', (reason, promise) => {
      logger.error({ reason, promise }, 'Unhandled Rejection');
    });

    process.on('uncaughtException', (error) => {
      logger.error({ err: error }, 'Uncaught Exception');
      process.exit(1);
    });

    return server;
  } catch (error) {
    logger.error({ err: error }, 'Failed to start server');
    process.exit(1);
  }
}

const mainFile = process.argv[1];
if (mainFile !== undefined && import.meta.url === `file://${mainFile}`) {
  void startServer();
}

export default app;
export { startServer };
