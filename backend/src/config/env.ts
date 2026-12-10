import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const requiredVars = [
  'ENCRYPTION_KEY',
  'DATABASE_URL',
  'OWNER_EMAIL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
] as const;

for (const varName of requiredVars) {
  if (!process.env[varName]) {
    console.error(`❌ Missing required environment variable: ${varName}`);
    process.exit(1);
  }
}

interface AppConfig {
  port: number;
  nodeEnv: string;
  corsOrigin: string;
  databaseUrl: string;
  encryptionKey: string;
  /** The single Google account allowed to sign in to this instance (lowercased). */
  ownerEmail: string;
  /** Cookies get the Secure flag only when the frontend is served over HTTPS. */
  secureCookies: boolean;
  microsoft: {
    clientId: string | undefined;
    clientSecret: string | undefined;
    tenantId: string | undefined;
  };
  google: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  };
  redisUrl: string | undefined;
  storagePath: string;
  tempPath: string;
  exportPath: string;
  logLevel: string;
  syncIntervalMinutes: number;
  rateLimit: {
    windowMs: number;
    max: number;
  };
}

// Required vars are validated above — non-null assertions are safe here.
const config: AppConfig = {
  port: parseInt(process.env['PORT'] ?? '') || 3000,
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  corsOrigin: process.env['CORS_ORIGIN'] ?? 'http://localhost:5173',

  databaseUrl: process.env['DATABASE_URL']!,

  encryptionKey: process.env['ENCRYPTION_KEY']!,
  ownerEmail: process.env['OWNER_EMAIL']!.trim().toLowerCase(),
  secureCookies: (process.env['CORS_ORIGIN'] ?? '').startsWith('https://'),

  microsoft: {
    clientId: process.env['MICROSOFT_CLIENT_ID'],
    clientSecret: process.env['MICROSOFT_CLIENT_SECRET'],
    tenantId: process.env['MICROSOFT_TENANT_ID'],
  },

  google: {
    clientId: process.env['GOOGLE_CLIENT_ID']!,
    clientSecret: process.env['GOOGLE_CLIENT_SECRET']!,
    redirectUri:
      process.env['GOOGLE_REDIRECT_URI'] ?? 'http://localhost:3000/api/auth/google/callback',
  },

  redisUrl: process.env['REDIS_URL'],

  storagePath: path.resolve(process.env['STORAGE_PATH'] ?? './storage'),
  tempPath: path.resolve(process.env['TEMP_PATH'] ?? './temp'),
  exportPath: path.resolve(process.env['EXPORT_PATH'] ?? './exports'),

  logLevel: process.env['LOG_LEVEL'] ?? 'info',
  syncIntervalMinutes: parseInt(process.env['SYNC_INTERVAL_MINUTES'] ?? '') || 15,

  rateLimit: {
    windowMs: 15 * 60 * 1000,
    max: 1000,
  },
};

if (config.encryptionKey.length !== 32) {
  console.error('❌ ENCRYPTION_KEY must be exactly 32 characters long');
  process.exit(1);
}

// A loose shape check: the real verification is Google's, at sign-in. This only
// catches a value that cannot possibly match any account (typo, missing '@').
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.ownerEmail)) {
  console.error(
    '❌ OWNER_EMAIL must be the e-mail address of the Google account that owns this instance',
  );
  process.exit(1);
}

export type { AppConfig };
export default config;
