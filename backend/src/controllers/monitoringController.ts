import monitoringService from '../services/monitoringService.js';
import { runHealthProbes } from '../services/healthService.js';
import { getOwnedSourceIds, ownsSource } from '../services/ownership.js';
import { getAuth } from '../middleware/auth.js';
import logger from '../config/logger.js';
import type { Request, Response } from 'express';

class MonitoringController {
  async getStatus(req: Request, res: Response): Promise<void> {
    try {
      // The engine state is instance-wide; the logs shown with it are the owner's only.
      const {
        exportDestinations: _exportDestinations,
        recentLogs: _allLogs,
        ...status
      } = await monitoringService.getStatus();
      const recentLogs = await monitoringService.getLogs(
        await getOwnedSourceIds(getAuth(req).accountId),
        10,
      );
      res.json({ success: true, data: { ...status, recentLogs } });
    } catch (error) {
      logger.error({ err: error }, 'Error in getStatus');
      res.status(500).json({
        success: false,
        message: 'Failed to get monitoring status',
        error: (error as Error).message,
      });
    }
  }

  async startMonitoring(_req: Request, res: Response): Promise<void> {
    try {
      if (monitoringService.isRunning) {
        res.status(400).json({ success: false, message: 'Monitoring service is already running' });
        return;
      }

      await monitoringService.start();
      res.json({ success: true, message: 'Monitoring service started successfully' });
    } catch (error) {
      logger.error({ err: error }, 'Error in startMonitoring');
      res.status(500).json({
        success: false,
        message: 'Failed to start monitoring service',
        error: (error as Error).message,
      });
    }
  }

  async stopMonitoring(_req: Request, res: Response): Promise<void> {
    try {
      if (!monitoringService.isRunning) {
        res.status(400).json({ success: false, message: 'Monitoring service is not running' });
        return;
      }

      await monitoringService.stop();
      res.json({ success: true, message: 'Monitoring service stopped successfully' });
    } catch (error) {
      logger.error({ err: error }, 'Error in stopMonitoring');
      res.status(500).json({
        success: false,
        message: 'Failed to stop monitoring service',
        error: (error as Error).message,
      });
    }
  }

  async getLogs(req: Request, res: Response): Promise<void> {
    try {
      const { accountId } = getAuth(req);
      const sourceId = (req.query['sourceId'] as string) || null;
      const limit = parseInt((req.query['limit'] as string) ?? '50') || 50;

      if (sourceId !== null && !(await ownsSource(accountId, sourceId))) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      const scope = sourceId !== null ? [sourceId] : await getOwnedSourceIds(accountId);
      const logs = await monitoringService.getLogs(scope, limit);
      res.json({ success: true, data: logs });
    } catch (error) {
      logger.error({ err: error }, 'Error in getLogs');
      res.status(500).json({
        success: false,
        message: 'Failed to fetch monitoring logs',
        error: (error as Error).message,
      });
    }
  }

  async syncSource(req: Request, res: Response): Promise<void> {
    try {
      const { sourceId } = req.params;

      if (!(await ownsSource(getAuth(req).accountId, sourceId!))) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      if (!monitoringService.isRunning) {
        res.status(400).json({ success: false, message: 'Monitoring service is not running' });
        return;
      }

      await monitoringService.syncSource(sourceId!);
      res.json({ success: true, message: 'Source sync completed successfully' });
    } catch (error) {
      logger.error({ err: error }, 'Error in syncSource');
      res.status(500).json({
        success: false,
        message: 'Failed to sync source',
        error: (error as Error).message,
      });
    }
  }

  async healthCheck(req: Request, res: Response): Promise<void> {
    try {
      const status = await monitoringService.getStatus();
      const report = await runHealthProbes(status);

      // Only `down` is worth a 503: a degraded service still answers and still
      // serves already converted files, it just stopped picking up new changes.
      const isDown = report.status === 'down';

      // Public route (Uptime Kuma has no session): the verdict is enough to alert
      // on. Probe details name local paths and sources, so only the owner gets them.
      if (!req.auth) {
        res.status(isDown ? 503 : 200).json({
          success: !isDown,
          data: { status: report.status, timestamp: new Date().toISOString() },
        });
        return;
      }

      res.status(isDown ? 503 : 200).json({
        success: !isDown,
        data: {
          status: report.status,
          probes: report.probes,
          monitoring: status.isRunning,
          activeMonitors: status.activeMonitors,
          totalSources: status.totalActiveSources,
          lastSync: status.lastSync,
          timestamp: new Date().toISOString(),
        },
      });
    } catch (error) {
      logger.error({ err: error }, 'Error in healthCheck');
      res.status(503).json({
        success: false,
        data: { status: 'down', timestamp: new Date().toISOString() },
      });
    }
  }

  async restartMonitoring(_req: Request, res: Response): Promise<void> {
    try {
      logger.info('Restarting monitoring service...');

      if (monitoringService.isRunning) {
        await monitoringService.stop();
      }

      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      await monitoringService.start();

      res.json({ success: true, message: 'Monitoring service restarted successfully' });
    } catch (error) {
      logger.error({ err: error }, 'Error in restartMonitoring');
      res.status(500).json({
        success: false,
        message: 'Failed to restart monitoring service',
        error: (error as Error).message,
      });
    }
  }

  async getSourceLogs(req: Request, res: Response): Promise<void> {
    try {
      const { sourceId } = req.params;
      const limit = parseInt((req.query['limit'] as string) ?? '50') || 50;

      if (!(await ownsSource(getAuth(req).accountId, sourceId!))) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      const logs = await monitoringService.getLogs([sourceId!], limit);
      res.json({ success: true, data: logs });
    } catch (error) {
      logger.error({ err: error }, 'Error in getSourceLogs');
      res.status(500).json({
        success: false,
        message: 'Failed to fetch source logs',
        error: (error as Error).message,
      });
    }
  }
}

export default MonitoringController;
