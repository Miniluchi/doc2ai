import { TokenExpiredError } from '../integrations/base/driveConnector.js';
import SourceService, { SourceValidationError } from '../services/sourceService.js';
import { getAuth } from '../middleware/auth.js';
import logger from '../config/logger.js';
import type { Request, Response } from 'express';
import type { SourceConfig } from '../types/domain.js';
import { ConverterFactory } from '../converters/converterFactory.js';

const sourceService = new SourceService();

function isNotFound(error: unknown): boolean {
  return (error as Error).message === 'Source not found';
}

function sendTokenExpired(res: Response): void {
  res.status(401).json({
    success: false,
    code: 'TOKEN_EXPIRED',
    message: 'Your Google session has expired, please reconnect',
  });
}

class SourceController {
  async getAllSources(req: Request, res: Response): Promise<void> {
    try {
      const sources = await sourceService.getAllSources(getAuth(req).accountId);
      res.json({ success: true, data: sources });
    } catch (error) {
      logger.error({ err: error }, 'Error in getAllSources');
      res.status(500).json({ success: false, message: 'Failed to fetch sources' });
    }
  }

  async getSourceById(req: Request, res: Response): Promise<void> {
    try {
      const source = await sourceService.getSourceById(req.params['id']!, getAuth(req).accountId);
      res.json({ success: true, data: source });
    } catch (error) {
      logger.error({ err: error }, 'Error in getSourceById');

      if (isNotFound(error)) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      res.status(500).json({ success: false, message: 'Failed to fetch source' });
    }
  }

  async createSource(req: Request, res: Response): Promise<void> {
    try {
      const { name, platform, config } = req.body as {
        name?: string;
        platform?: string;
        config?: SourceConfig;
      };

      const source = await sourceService.createSource(
        { name: name ?? '', platform: platform ?? '', config: config as SourceConfig },
        getAuth(req).accountId,
      );

      res.status(201).json({ success: true, data: source, message: 'Source created successfully' });
    } catch (error) {
      if (error instanceof SourceValidationError) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      logger.error({ err: error }, 'Error in createSource');
      res.status(500).json({ success: false, message: 'Failed to create source' });
    }
  }

  async updateSource(req: Request, res: Response): Promise<void> {
    try {
      const { name, config } = req.body as { name?: string; config?: SourceConfig };
      const source = await sourceService.updateSource(req.params['id']!, getAuth(req).accountId, {
        ...(name !== undefined && { name }),
        ...(config !== undefined && { config }),
      });

      res.json({ success: true, data: source, message: 'Source updated successfully' });
    } catch (error) {
      if (error instanceof SourceValidationError) {
        res.status(400).json({ success: false, message: error.message });
        return;
      }
      logger.error({ err: error }, 'Error in updateSource');

      if (isNotFound(error)) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      res.status(500).json({ success: false, message: 'Failed to update source' });
    }
  }

  async deleteSource(req: Request, res: Response): Promise<void> {
    try {
      await sourceService.deleteSource(req.params['id']!, getAuth(req).accountId);
      res.json({ success: true, message: 'Source deleted successfully' });
    } catch (error) {
      logger.error({ err: error }, 'Error in deleteSource');

      if (isNotFound(error)) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }

      res.status(500).json({ success: false, message: 'Failed to delete source' });
    }
  }

  async testConnection(req: Request, res: Response): Promise<void> {
    try {
      const result = await sourceService.testConnection(req.params['id']!, getAuth(req).accountId);
      res.json({ success: true, data: result });
    } catch (error) {
      logger.error({ err: error }, 'Error in testConnection');
      if (isNotFound(error)) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }
      if (error instanceof TokenExpiredError) {
        sendTokenExpired(res);
        return;
      }
      res.status(500).json({ success: false, message: 'Connection test failed' });
    }
  }

  async syncSource(req: Request, res: Response): Promise<void> {
    try {
      const result = await sourceService.syncSource(req.params['id']!, getAuth(req).accountId);
      res.json({ success: true, data: result });
    } catch (error) {
      logger.error({ err: error }, 'Error in syncSource');
      if (isNotFound(error)) {
        res.status(404).json({ success: false, message: 'Source not found' });
        return;
      }
      res.status(500).json({ success: false, message: 'Sync failed' });
    }
  }

  async getStats(req: Request, res: Response): Promise<void> {
    try {
      const stats = await sourceService.getSourceStats(getAuth(req).accountId);
      res.json({ success: true, data: stats });
    } catch (error) {
      logger.error({ err: error }, 'Error in getStats');
      res.status(500).json({ success: false, message: 'Failed to fetch statistics' });
    }
  }

  async getGoogleDriveFolders(req: Request, res: Response): Promise<void> {
    try {
      const { parent_id = 'root' } = req.query as { parent_id?: string };
      const folders = await sourceService.getGoogleDriveFolders(parent_id, getAuth(req).accountId);

      res.json({ success: true, data: folders });
    } catch (error) {
      logger.error({ err: error }, 'Error in getGoogleDriveFolders');
      if (error instanceof TokenExpiredError) {
        sendTokenExpired(res);
        return;
      }
      res.status(500).json({ success: false, message: 'Failed to fetch Google Drive folders' });
    }
  }

  async previewGoogleDriveFiles(req: Request, res: Response): Promise<void> {
    try {
      const { folder_id = 'root', extensions = ConverterFactory.getSupportedExtensions() } =
        req.body as {
          folder_id?: string;
          extensions?: string[];
        };

      const files = await sourceService.previewGoogleDriveFiles(
        folder_id,
        getAuth(req).accountId,
        extensions,
      );

      res.json({ success: true, data: files });
    } catch (error) {
      logger.error({ err: error }, 'Error in previewGoogleDriveFiles');
      if (error instanceof TokenExpiredError) {
        sendTokenExpired(res);
        return;
      }
      res.status(500).json({ success: false, message: 'Failed to preview Google Drive files' });
    }
  }
}

export default SourceController;
