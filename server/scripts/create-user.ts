import 'dotenv/config';
import { upsertNormalUser, upsertSingleAdmin } from '../auth.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { getCliArg, promptHiddenPassword } from './promptUtils.ts';

async function main() {
  const args = process.argv.slice(2);
  const role = getCliArg(args, '--role') || 'user';
  const email = getCliArg(args, '--email');
  const username = getCliArg(args, '--username');
  const name = getCliArg(args, '--name');
  let password = getCliArg(args, '--password');

  if ((!email && !username) || (role !== 'admin' && role !== 'user')) {
    console.error(
      'Usage: npm run user:create -- --email <email> [--username <username>] [--name <name>] [--role user|admin] [--password <min-8-chars>]',
    );
    process.exit(1);
  }

  if (!password) {
    password = await promptHiddenPassword('Enter password (min 8 chars, letters + numbers): ');
    const confirm = await promptHiddenPassword('Confirm password: ');
    if (password !== confirm) {
      throw new Error('Passwords do not match.');
    }
  }

  const config = loadConfig();
  const db = openDatabase(config.dbPath, {
    initialMetabaseUrl: config.initialMetabaseUrl,
    syncIntervalMinutes: config.syncIntervalMinutes,
    silent: true,
  });

  try {
    const user =
      role === 'admin'
        ? upsertSingleAdmin(db, email || username, name || 'Admin', password, username || undefined)
        : upsertNormalUser(
            db,
            email,
            name || (email ? email.split('@')[0] : username),
            password,
            { username },
          );
    console.log(
      `Provisioned ${user.role} account: ${user.email}${user.username ? ` (@${user.username})` : ''} (id=${user.id})`,
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Failed to provision user:', err instanceof Error ? err.message : err);
  process.exit(1);
});
