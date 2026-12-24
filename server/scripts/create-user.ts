import 'dotenv/config';
import { upsertNormalUser, upsertSingleAdmin } from '../auth.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';

const args = process.argv.slice(2);
const roleFlagIdx = args.indexOf('--role');
const role = roleFlagIdx >= 0 ? args[roleFlagIdx + 1] : 'user';
const emailFlagIdx = args.indexOf('--email');
const email = emailFlagIdx >= 0 ? args[emailFlagIdx + 1] : '';
const nameFlagIdx = args.indexOf('--name');
const name = nameFlagIdx >= 0 ? args[nameFlagIdx + 1] : '';
const passwordFlagIdx = args.indexOf('--password');
const password = passwordFlagIdx >= 0 ? args[passwordFlagIdx + 1] : '';

if (!email || !password || (role !== 'admin' && role !== 'user')) {
  console.error(
    'Usage: npm run user:create -- --email <email> --password <min-8-chars> [--name <name>] [--role user|admin]',
  );
  process.exit(1);
}

const config = loadConfig();
const db = openDatabase(config.dbPath);

try {
  const user =
    role === 'admin'
      ? upsertSingleAdmin(db, email, name || 'Admin', password)
      : upsertNormalUser(db, email, name || email.split('@')[0], password);
  console.log(`Provisioned ${user.role} account: ${user.email} (id=${user.id})`);
} catch (err) {
  console.error('Failed to provision user:', err instanceof Error ? err.message : err);
  process.exit(1);
} finally {
  db.close();
}
