/**
 * Real in-memory SQLite for tests that exercise SQL itself — ownership filters,
 * session lookups. `bun test --isolate` gives every test file its own module
 * graph, hence its own database; the migrations are the ones shipped in drizzle/.
 */
import getDb, { initializeDatabase } from '../config/database.js';
import { accounts, conversionJobs, sources } from '../db/schema.js';
import sessionService from '../services/sessionService.js';
import { encryptCredentials } from '../utils/encryption.js';

export async function useTestDatabase(): Promise<void> {
  await initializeDatabase();
}

export async function insertAccount(email: string): Promise<{ id: string; email: string }> {
  const [account] = await getDb()
    .insert(accounts)
    .values({
      email,
      name: email,
      credentials: encryptCredentials({ refreshToken: `rt-${email}` }),
    })
    .returning({ id: accounts.id, email: accounts.email });
  return account!;
}

export async function insertSource(
  ownerId: string | null,
  name: string,
  config: Record<string, unknown> = { sourcePath: 'root', destination: 'docs' },
): Promise<{ id: string }> {
  const [source] = await getDb()
    .insert(sources)
    .values({
      ownerId,
      name,
      platform: 'googledrive',
      config: JSON.stringify(config),
      status: 'active',
    })
    .returning({ id: sources.id });
  return source!;
}

export async function insertJob(sourceId: string, fileName: string): Promise<{ id: string }> {
  const [job] = await getDb()
    .insert(conversionJobs)
    .values({ sourceId, fileName, filePath: `/app/temp/${fileName}`, status: 'completed' })
    .returning({ id: conversionJobs.id });
  return job!;
}

/** Opens a session and returns the matching `Cookie` header value. */
export async function sessionCookieFor(accountId: string): Promise<string> {
  const { token } = await sessionService.createSession(accountId);
  return `doc2ai_session=${token}`;
}
