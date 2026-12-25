import 'dotenv/config';
import fs from 'node:fs';
import {
  getAdminAccountInfo,
  resetSingleAdminPassword,
  upsertSingleAdmin,
  validatePasswordStrength,
} from '../auth.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db.ts';
import { getCliArg, promptHiddenPassword, promptText } from './promptUtils.ts';

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check') || args.includes('--status');
  const emailOrUserArg = getCliArg(args, '--email') || getCliArg(args, '--username');
  const nameArg = getCliArg(args, '--name');
  const passwordArg = getCliArg(args, '--password');

  const config = loadConfig();
  const dbExistsBefore = fs.existsSync(config.dbPath);

  console.log(`Database path: ${config.dbPath} (${dbExistsBefore ? 'existing' : 'not yet initialized'})`);

  if (checkOnly && !dbExistsBefore) {
    console.log('Admin account exists: NO (database file does not exist yet).');
    console.log('Run "npm run admin:recover" or start the app with "npm run dev" to complete Initial Admin Setup.');
    return;
  }

  const db = openDatabase(config.dbPath, {
    initialMetabaseUrl: config.initialMetabaseUrl,
    syncIntervalMinutes: config.syncIntervalMinutes,
    silent: true,
  });

  try {
    const admin = getAdminAccountInfo(db);
    const userCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'user'`).get() as { cnt: number }
    ).cnt;
    const bookingCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM bookings`).get() as { cnt: number }
    ).cnt;

    if (checkOnly) {
      if (!admin) {
        console.log('Admin account exists: NO');
      } else {
        console.log('Admin account exists: YES');
        console.log(`  ID:         ${admin.id}`);
        console.log(`  Name:       ${admin.name}`);
        console.log(`  Email:      ${admin.email}`);
        console.log(`  Username:   ${admin.username || '(none)'}`);
        console.log(`  Active:     ${admin.isActive ? 'Yes' : 'No'}`);
        console.log(`  Created At: ${admin.createdAt}`);
        console.log(`  Last Login: ${admin.lastLoginAt ?? 'Never'}`);
      }
      console.log(`Audit Users: ${userCount}`);
      console.log(`Bookings preserved in DB: ${bookingCount}`);
      return;
    }

    if (admin) {
      console.log(`Existing Admin found: ${admin.name} (${admin.username || admin.email})`);
      console.log('Resetting password preserves all existing Audit Users, bookings, and audit history.');

      let nextPassword = passwordArg;
      if (!nextPassword) {
        nextPassword = await promptHiddenPassword('Enter new Admin password (min 8 chars, letters + numbers): ');
        const confirm = await promptHiddenPassword('Confirm new Admin password: ');
        if (nextPassword !== confirm) {
          throw new Error('Passwords do not match.');
        }
      }
      validatePasswordStrength(nextPassword);

      if (emailOrUserArg || nameArg) {
        const updated = upsertSingleAdmin(
          db,
          emailOrUserArg || admin.email,
          nameArg || admin.name,
          nextPassword,
        );
        console.log(
          `Admin account updated and password reset for ${updated.name} (${updated.username || updated.email}). Previous sessions revoked.`,
        );
      } else {
        const updated = resetSingleAdminPassword(db, nextPassword);
        console.log(
          `Admin password reset for ${updated.name} (${updated.username || updated.email}). Previous sessions revoked.`,
        );
      }
      return;
    }

    console.log('No Admin account exists in this database yet. Creating Initial Admin account...');
    const identifier = emailOrUserArg || (await promptText('Admin Email or Username: '));
    const fullName = nameArg || (await promptText('Admin Full Name [Admin]: ')) || 'Admin';
    let nextPassword = passwordArg;
    if (!nextPassword) {
      nextPassword = await promptHiddenPassword('Admin Password (min 8 chars, letters + numbers): ');
      const confirm = await promptHiddenPassword('Confirm Admin Password: ');
      if (nextPassword !== confirm) {
        throw new Error('Passwords do not match.');
      }
    }

    const created = upsertSingleAdmin(db, identifier, fullName, nextPassword);
    console.log(
      `Initial Admin created: ${created.name} (email=${created.email}${created.username ? `, username=${created.username}` : ''}, id=${created.id}).`,
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Admin recovery failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});

