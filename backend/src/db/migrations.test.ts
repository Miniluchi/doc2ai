import { describe, it, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = path.resolve(import.meta.dir, '../../drizzle');

function apply(db: Database, file: string): void {
  const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) {
    if (statement.trim()) db.run(statement);
  }
}

function insertSource(db: Database, id: string, filters: unknown): void {
  db.query(
    'INSERT INTO sources (id, name, platform, config, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    id,
    id,
    'googledrive',
    JSON.stringify({ sourcePath: 'root', destination: 'docs', credentials: 'encrypted', filters }),
    'active',
    Date.now(),
    Date.now(),
  );
}

function filtersOf(db: Database, id: string): unknown {
  const row = db.query('SELECT config FROM sources WHERE id = ?').get(id) as { config: string };
  return (JSON.parse(row.config) as { filters: unknown }).filters;
}

describe('migration 0002_normalize_source_filters', () => {
  const db = new Database(':memory:');
  apply(db, '0000_initial_schema.sql');
  apply(db, '0001_access_control.sql');

  // Shape written by versions before 0.2.1, when sanitizeInput turned arrays into objects.
  insertSource(db, 'legacy', {
    extensions: { '0': '.docx', '1': '.pdf' },
    excludePatterns: { '0': '^~\\$' },
  });
  insertSource(db, 'current', { extensions: ['.pdf'], excludePatterns: [] });
  insertSource(db, 'no-filters', undefined);

  apply(db, '0002_normalize_source_filters.sql');

  it('rewrites object-shaped filter lists as arrays, in order', () => {
    expect(filtersOf(db, 'legacy')).toEqual({
      extensions: ['.docx', '.pdf'],
      excludePatterns: ['^~\\$'],
    });
  });

  it('leaves sources that already store arrays, or no filters, untouched', () => {
    expect(filtersOf(db, 'current')).toEqual({ extensions: ['.pdf'], excludePatterns: [] });
    expect(filtersOf(db, 'no-filters')).toBeUndefined();
  });

  it('keeps the rest of the configuration intact', () => {
    const row = db.query('SELECT config FROM sources WHERE id = ?').get('legacy') as {
      config: string;
    };
    expect(JSON.parse(row.config)).toMatchObject({
      sourcePath: 'root',
      destination: 'docs',
      credentials: 'encrypted',
    });
  });
});
