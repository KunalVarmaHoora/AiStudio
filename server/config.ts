import crypto from 'node:crypto';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  dbPath: string;
  encryptionKey: Buffer;
  sessionTtlHours: number;
  allowPrivateMetabaseHost: boolean;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  normalUsersJson: string;
}

function deriveEncryptionKey(rawSecret: string | undefined): Buffer {
  const secret = rawSecret?.trim();
  if (secret && secret.length >= 16) {
    return crypto.createHash('sha256').update(secret).digest();
  }
  return crypto.randomBytes(32);
}

export function loadConfig(): ServerConfig {
  const port = Number(process.env.PORT || 3000);
  const dbPathRaw = process.env.DATABASE_PATH?.trim() || './data/hoora-audit.db';
  const dbPath = path.resolve(process.cwd(), dbPathRaw);
  const encryptionKey = deriveEncryptionKey(process.env.ENCRYPTION_KEY || process.env.SESSION_SECRET);
  const sessionTtlHours = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24));

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    dbPath,
    encryptionKey,
    sessionTtlHours,
    allowPrivateMetabaseHost: process.env.ALLOW_PRIVATE_METABASE_HOST === 'true',
    adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || '',
    adminName: (process.env.ADMIN_NAME || 'Admin').trim(),
    normalUsersJson: process.env.NORMAL_USERS_JSON || '',
  };
}
