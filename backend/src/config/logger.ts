import pino from 'pino';
import type { LoggerOptions } from 'pino';
import config from './env.js';

/**
 * Never written to the logs: the session cookie, OAuth tokens, secrets.
 * Logs are read by whoever operates the machine and often copied into bug
 * reports; a session token found there is a session that can be replayed.
 */
export const REDACTED_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  '*.refresh_token',
  '*.refreshToken',
  '*.access_token',
  '*.accessToken',
  '*.client_secret',
  '*.clientSecret',
  '*.credentials',
];

interface AxiosLikeError {
  isAxiosError?: boolean;
  code?: string;
  config?: { method?: string; url?: string };
  response?: { status?: number; data?: unknown };
}

/**
 * An axios error carries the whole outgoing request, body included — for the
 * calls to Google, that body holds the client secret and the refresh token.
 * Only what is needed to diagnose the failure is kept.
 */
export function serializeError(err: unknown): unknown {
  const serialized = pino.stdSerializers.err(err as Error) as unknown;
  const axiosError = err as AxiosLikeError | null;
  if (!axiosError?.isAxiosError) return serialized;

  const base = serialized as { type?: string; message?: string; stack?: string };
  const data = axiosError.response?.data as
    { error?: unknown; error_description?: unknown } | undefined;

  return {
    type: base.type,
    message: base.message,
    stack: base.stack,
    code: axiosError.code,
    method: axiosError.config?.method,
    url: axiosError.config?.url?.split('?')[0],
    status: axiosError.response?.status,
    error: data?.error,
    errorDescription: data?.error_description,
  };
}

export const loggerOptions: LoggerOptions = {
  level: config.logLevel,
  redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
  serializers: { err: serializeError },
};

const logger = pino({
  ...loggerOptions,
  transport: config.nodeEnv === 'development' ? { target: 'pino-pretty' } : undefined,
});

export default logger;
