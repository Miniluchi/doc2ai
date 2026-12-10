import { describe, it, expect, afterAll } from 'bun:test';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import GoogleDriveConnector from './googledriveConnector.js';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doc2ai-gdrive-'));
const downloadDir = path.join(workDir, 'temp');

afterAll(() => fs.remove(workDir));

/** A connector whose Google API calls are replaced by canned responses. */
function connectorServing(name: string, mimeType = 'application/pdf'): GoogleDriveConnector {
  const connector = new GoogleDriveConnector({ credentials: { refreshToken: 'test' } });
  const stub = connector as unknown as {
    ensureAuthenticated: () => Promise<void>;
    makeAuthenticatedRequest: (url: string) => Promise<{ data: unknown }>;
  };
  stub.ensureAuthenticated = async () => undefined;
  stub.makeAuthenticatedRequest = async (url: string) =>
    url.includes('alt=media') || url.includes('/export')
      ? { data: Readable.from(['file content']) }
      : { data: { name, mimeType, size: '12' } };
  return connector;
}

describe('GoogleDriveConnector.downloadFile', () => {
  it('writes the file inside the download folder', async () => {
    const filePath = await connectorServing('notes.pdf').downloadFile('id1', downloadDir);
    expect(filePath).toBe(path.join(downloadDir, 'notes.pdf'));
    expect(await fs.readFile(filePath, 'utf8')).toBe('file content');
  });

  it('keeps a file named "../escaped.pdf" inside the download folder', async () => {
    const filePath = await connectorServing('../escaped.pdf').downloadFile('id2', downloadDir);
    expect(filePath).toBe(path.join(downloadDir, 'escaped.pdf'));
    expect(await fs.pathExists(path.join(workDir, 'escaped.pdf'))).toBe(false);
  });

  it('applies the same rule to exported Google Docs', async () => {
    const filePath = await connectorServing(
      '../../report',
      'application/vnd.google-apps.document',
    ).downloadFile('id3', downloadDir);
    expect(filePath).toBe(path.join(downloadDir, 'report.docx'));
  });
});
