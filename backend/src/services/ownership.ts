import { and, eq } from 'drizzle-orm';
import getDb from '../config/database.js';
import { sources } from '../db/schema.js';

/**
 * Record ownership. Every source belongs to the Google account that created it;
 * everything hanging off a source (conversion jobs, sync logs) is reached
 * through it. Controllers scope their queries with these two helpers, so a
 * source of another account answers exactly like a source that does not exist.
 */
export async function getOwnedSourceIds(ownerId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.ownerId, ownerId));
  return rows.map((row) => row.id);
}

export async function ownsSource(ownerId: string, sourceId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: sources.id })
    .from(sources)
    .where(and(eq(sources.id, sourceId), eq(sources.ownerId, ownerId)))
    .limit(1);
  return row !== undefined;
}
