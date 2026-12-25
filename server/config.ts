import crypto from 'node:crypto';
import path from 'node:path';

export const DEFAULT_INITIAL_METABASE_URL =
  'https://metabase.admin.hoora.in/public/question/0b52057a-4baa-4b42-b874-43d782be09c7.json';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  dbPath: string;
  encryptionKey: Buffer;
  sessionTtlHours: number;
  allowPrivateMetabaseHost: boolean;
  initialMetabaseUrl: string;
  syncIntervalMinutes: number;
  adminEmail: string;
  adminUsername: string;
  adminPassword: string;
  adminName: string;
  normalUsersJson: string;
}

function deriveEncryptionKey(rawSecret: string | undefined, nodeEnv: string): Buffer {
  const secret = rawSecret?.trim();
  if (secret && secret.length >= 16) {
    return crypto.createHash('sha256').update(secret).digest();
  }
  if (nodeEnv !== 'test') {
    console.warn(
      '[CONFIG] ENCRYPTION_KEY is missing or shorter than 16 characters; using an ephemeral key. Saved API keys will not survive server restarts until ENCRYPTION_KEY is set in .env.',
    );
  }
  return crypto.randomBytes(32);
}

export function loadConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number(process.env.PORT || 3000);
  const dbPathRaw = process.env.DATABASE_PATH?.trim() || './data/hoora-audit.db';
  const dbPath = path.resolve(process.cwd(), dbPathRaw);
  const encryptionKey = deriveEncryptionKey(process.env.ENCRYPTION_KEY || process.env.SESSION_SECRET, nodeEnv);
  const sessionTtlHours = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24));
  const syncIntervalRaw = Number(process.env.SYNC_INTERVAL_MINUTES || 30);
  const syncIntervalMinutes = Number.isFinite(syncIntervalRaw) && syncIntervalRaw >= 1 ? Math.floor(syncIntervalRaw) : 30;
  const initialMetabaseUrl = process.env.INITIAL_METABASE_URL?.trim() || DEFAULT_INITIAL_METABASE_URL;

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    nodeEnv,
    dbPath,
    encryptionKey,
    sessionTtlHours,
    allowPrivateMetabaseHost: process.env.ALLOW_PRIVATE_METABASE_HOST === 'true',
    initialMetabaseUrl,
    syncIntervalMinutes,
    adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminUsername: (process.env.ADMIN_USERNAME || '').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || '',
    adminName: (process.env.ADMIN_NAME || 'Admin').trim(),
    normalUsersJson: process.env.NORMAL_USERS_JSON || '',
  };
}
