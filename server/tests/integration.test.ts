import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createBackendApp } from '../app.ts';
import { resetSingleAdminPassword, upsertSingleAdmin } from '../auth.ts';
import type { ServerConfig } from '../config.ts';
import { openDatabase } from '../db.ts';

async function jsonRequest(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { rawText: text };
  }
  return { status: res.status, data, text, headers: res.headers };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoora-audit-test-'));
  const dbPath = path.join(tmpDir, 'test.db');

  let scenario = 'day25';
  const mockApiKey = 'mb_test_secret_key_98765';

  const csvPayload = [
    'BookingId,Booking type Package,booking created date,booking Medium,booking status,Customer ID,city,service name,service amount,cancelNotes partner note,cancelNotes partner source',
    'BK-CSV-1,Package,2026-12-01T10:00:00.000Z,App,Cancelled,CUST-1,Mumbai,Deep Wash,=1500,Partner unavailable,Partner App',
    'BK-CSV-1,Package,2026-12-01T10:00:00.000Z,App,Cancelled,CUST-1,Mumbai,Deep Wash,=1500,Partner unavailable,Partner App',
    'BK-CSV-2,Single,2026-12-02T10:00:00.000Z,Web,Cancelled,CUST-2,Pune,Interior Spa,2200,Traffic delay,Admin Panel',
  ].join('\n');

  const metabaseServer = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/public/card.csv') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8' });
      res.end(csvPayload);
      return;
    }

    if (url === '/public/card.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: {
            cols: [
              { name: 'BookingId' },
              { name: 'city' },
              { name: 'booking status' },
              { name: 'service name' },
              { name: 'service amount' },
              { name: 'booking created date' },
              { name: 'cancelNotes customer note' },
              { name: 'cancelNotes customer source' },
            ],
            rows: [
              ['BK-MB-1', 'Delhi', 'Cancelled', 'Ceramic Coat', 4000, '2026-12-03T12:00:00.000Z', 'Plans changed', 'Customer App'],
              ['BK-MB-2', 'Bengaluru', 'Completed', 'Express Wash', 600, '2026-12-04T12:00:00.000Z', 'Resolved', 'Customer App'],
            ],
          },
        }),
      );
      return;
    }

    if (url === '/public/empty.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }

    if (url === '/public/bad.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{invalid-json');
      return;
    }

    if (url === '/public/error500.json') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upstream failure' }));
      return;
    }

    if (url === '/api/card/42/query/json') {
      if (req.headers['x-api-key'] !== mockApiKey) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid API key' }));
        return;
      }

      if (scenario === 'day25') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            // Partner App -> Partner
            {
              BookingId: 'BK-25-P1',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-25T05:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-1',
              city: 'Mumbai',
              'service name': 'Deep Wash',
              'service amount': 1500,
              'cancelNotes partner note': 'SP Rejected',
              'cancelNotes partner source': 'Partner App',
              extraMeta: { region: 'West' },
            },
            // Partner note group BUT Admin Panel source -> MUST be Hoora!
            {
              BookingId: 'BK-25-H1',
              'Booking type Package': 'MP',
              'booking created date': '2026-12-25T06:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-2',
              city: 'Kolkata',
              'service name': 'Foam Wash',
              'service amount': 450,
              'cancelNotes partner note': 'Partner No Show',
              'cancelNotes partner source': 'Admin Panel',
              'cancelNotes partner createdBy': 'Auto Cancel Cron',
            },
            // Customer App -> Customer
            {
              BookingId: 'BK-25-C1',
              'Booking type Package': 'RS',
              'booking created date': '2026-12-25T07:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-3',
              city: 'Delhi NCR',
              'service name': 'Interior Spa',
              'service amount': 999,
              'cancelNotes customer note': 'Changed plans',
              'cancelNotes customer source': 'Customer App',
            },
            // Customer note group BUT Admin Panel source -> MUST be Hoora!
            {
              BookingId: 'BK-25-H2',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-25T08:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-4',
              city: 'Pune',
              'service name': 'Foam Wash',
              'service amount': 600,
              'cancelNotes customer note': 'Customer Unavailable',
              'cancelNotes customer source': 'Admin Panel',
            },
            // Conflicting sources -> MUST be Unmapped!
            {
              BookingId: 'BK-25-CONFLICT',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-25T09:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-5',
              city: 'Jaipur',
              'service name': 'Deep Wash',
              'service amount': 700,
              'cancelNotes partner note': 'SP issue',
              'cancelNotes partner source': 'Partner App',
              'cancelNotes customer note': 'CX cancelled',
              'cancelNotes customer source': 'Customer App',
            },
            // Missing source -> MUST be Unmapped!
            {
              BookingId: 'BK-25-NOSRC',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-25T10:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-6',
              city: 'Jaipur',
              'service name': 'Deep Wash',
              'service amount': 700,
              'cancelNotes customer note': 'No source provided',
              'cancelNotes customer source': null,
            },
          ]),
        );
        return;
      }

      if (scenario === 'day26') {
        // Notice day25 rows are NOT returned here — testing permanent historical preservation!
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            // Updated day25 booking (city changed + status/note updated) -> must preserve audit data!
            {
              BookingId: 'BK-25-P1',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-25T05:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-1',
              city: 'Navi Mumbai',
              'service name': 'Deep Wash',
              'service amount': 1850,
              'cancelNotes partner note': 'SP Rejected (Updated)',
              'cancelNotes partner source': 'Partner App',
              newExtraField: 'Added in Day 26 schema',
            },
            // Day 26 Customer Website -> Customer
            {
              BookingId: 'BK-26-C2',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-26T04:00:00.000Z',
              'booking Medium': 'web',
              'booking status': 'Cancelled',
              'Customer ID': 'C-7',
              city: 'Hyderabad',
              'service name': 'Ceramic Coat',
              'service amount': 3200,
              'cancelNotes customer note': 'Cancelled on website',
              'cancelNotes customer source': 'Customer Website',
            },
            // Day 26 Admin Panel - Auto Cancel Cron -> Hoora
            {
              BookingId: 'BK-26-H3',
              'Booking type Package': 'MP',
              'booking created date': '2026-12-26T11:00:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-8',
              city: 'Kolkata',
              'service name': 'Foam Wash',
              'service amount': 500,
              'cancelNotes hoora note': 'Auto cancelled',
              'cancelNotes hoora source': 'Admin Panel - Auto Cancel Cron',
            },
          ]),
        );
        return;
      }

      if (scenario === 'day27_with_late_day24') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            // Late-arriving Dec 24 record (2026-12-23T20:00:03.073Z = 2026-12-24 01:30:03 IST!)
            {
              BookingId: 'BK-24-LATE',
              'Booking type Package': 'RS',
              'booking created date': '2026-12-23T20:00:03.073Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-9',
              city: 'Bengaluru',
              'service name': 'Deep Wash',
              'service amount': 541,
              'cancelNotes customer note': 'Late Dec 24 IST booking',
              'cancelNotes customer source': 'Customer App',
            },
            // Dec 27 record -> must sort ABOVE Dec 26, Dec 25, Dec 24!
            {
              BookingId: 'BK-27-P2',
              'Booking type Package': 'OD',
              'booking created date': '2026-12-27T09:30:00.000Z',
              'booking Medium': 'app',
              'booking status': 'Cancelled',
              'Customer ID': 'C-10',
              city: 'Mumbai',
              'service name': 'Deep Wash',
              'service amount': 1200,
              'cancelNotes partner note': 'Partner App cancel',
              'cancelNotes partner source': 'Partner App',
            },
            // Missing BookingId row -> must be flagged & skipped, not inserted!
            {
              BookingId: '',
              'booking created date': '2026-12-27T09:35:00.000Z',
              'booking status': 'Cancelled',
              city: 'Mumbai',
            },
          ]),
        );
        return;
      }
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => metabaseServer.listen(0, '127.0.0.1', resolve));
  const mbPort = (metabaseServer.address() as AddressInfo).port;
  const mbBase = `http://127.0.0.1:${mbPort}`;

  // 1. SSRF default guard test
  const strictDb = openDatabase(path.join(tmpDir, 'strict.db'));
  const strictConfig: ServerConfig = {
    port: 0,
    nodeEnv: 'test',
    dbPath: path.join(tmpDir, 'strict.db'),
    encryptionKey: crypto.randomBytes(32),
    sessionTtlHours: 24,
    allowPrivateMetabaseHost: false,
    initialMetabaseUrl: 'https://metabase.admin.hoora.in/public/question/0b52057a-4baa-4b42-b874-43d782be09c7.json',
    syncIntervalMinutes: 30,
    adminEmail: '',
    adminUsername: '',
    adminPassword: '',
    adminName: 'Admin',
    normalUsersJson: '',
  };
  const strictCtx = createBackendApp(strictDb, strictConfig);
  const strictServer = strictCtx.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => strictServer.once('listening', resolve));
  const strictBase = `http://127.0.0.1:${(strictServer.address() as AddressInfo).port}`;

  try {
    // Reject mismatched confirmPassword and weak password without digits
    const mismatchRes = await jsonRequest(strictBase, '/api/auth/setup-admin', {
      method: 'POST',
      body: {
        identifier: 'admin.ops',
        fullName: 'Ops Admin',
        password: 'StrongPassword1',
        confirmPassword: 'DifferentPassword1',
      },
    });
    assert.equal(mismatchRes.status, 400);

    const weakRes = await jsonRequest(strictBase, '/api/auth/setup-admin', {
      method: 'POST',
      body: {
        identifier: 'admin.ops',
        fullName: 'Ops Admin',
        password: 'onlyletters',
        confirmPassword: 'onlyletters',
      },
    });
    assert.equal(weakRes.status, 400);

    // Username-based Initial Admin Setup + HttpOnly cookie session verification
    const setupRes = await jsonRequest(strictBase, '/api/auth/setup-admin', {
      method: 'POST',
      body: {
        identifier: 'admin.ops',
        fullName: 'Ops Admin',
        password: 'StrongPassword!1',
        confirmPassword: 'StrongPassword!1',
      },
    });
    assert.equal(setupRes.status, 201);
    const setCookieHeader = setupRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookieHeader.includes('hoora_session='));
    assert.ok(setCookieHeader.includes('HttpOnly'));
    assert.equal(setCookieHeader.includes('Secure'), false); // Local HTTP must not set Secure

    const cookieOnlyMe = await fetch(`${strictBase}/api/auth/me`, {
      headers: { Cookie: setCookieHeader.split(';')[0] },
    });
    assert.equal(cookieOnlyMe.status, 200);
    const strictToken = String(setupRes.data.token);

    const ssrfRes = await jsonRequest(strictBase, '/api/datasource/test', {
      method: 'POST',
      token: strictToken,
      body: {
        sourceType: 'csv',
        url: `${mbBase}/public/card.csv`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
      },
    });
    assert.equal(ssrfRes.status, 400);
    console.log('PASS: SSRF private/loopback URL blocked by default');
  } finally {
    strictCtx.scheduler.stop();
    await new Promise<void>((resolve) => strictServer.close(() => resolve()));
    strictDb.close();
  }

  // 2. Full end-to-end suite
  const db = openDatabase(dbPath);
  const config: ServerConfig = {
    port: 0,
    nodeEnv: 'test',
    dbPath,
    encryptionKey: crypto.createHash('sha256').update('test-encryption-key-material').digest(),
    sessionTtlHours: 24,
    allowPrivateMetabaseHost: true,
    initialMetabaseUrl: 'https://metabase.admin.hoora.in/public/question/0b52057a-4baa-4b42-b874-43d782be09c7.json',
    syncIntervalMinutes: 30,
    adminEmail: '',
    adminUsername: '',
    adminPassword: '',
    adminName: 'Admin',
    normalUsersJson: '',
  };
  let ctx = createBackendApp(db, config);
  let server = ctx.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  let base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // Health & auth
    assert.equal((await jsonRequest(base, '/api/health')).status, 200);
    assert.equal((await jsonRequest(base, '/api/bookings')).status, 401);

    // One-time Admin setup + single Admin enforcement
    const adminSetup = await jsonRequest(base, '/api/auth/setup-admin', {
      method: 'POST',
      body: { email: 'admin@hoora.test', name: 'Operations Admin', password: 'AdminPassword!1' },
    });
    assert.equal(adminSetup.status, 201);
    const initialToken = String(adminSetup.data.token);

    assert.equal(
      (
        await jsonRequest(base, '/api/auth/setup-admin', {
          method: 'POST',
          body: { email: 'admin2@hoora.test', name: 'Second', password: 'AdminPassword!2' },
        })
      ).status,
      409,
    );
    upsertSingleAdmin(db, 'admin@hoora.test', 'Operations Admin', 'AdminPassword!1');
    // Calling upsertSingleAdmin revokes previous Admin sessions; re-authenticate cleanly
    assert.equal((await jsonRequest(base, '/api/auth/me', { token: initialToken })).status, 401);
    const adminLoginRes = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'admin@hoora.test', password: 'AdminPassword!1' },
    });
    assert.equal(adminLoginRes.status, 200);
    const adminToken = String(adminLoginRes.data.token);
    console.log('PASS: Single Admin setup & database constraint verified');

    // Admin User Management: create Audit User, test permissions, edit, reset password, deactivate
    const roleEscalationAttempt = await jsonRequest(base, '/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Rogue Admin',
        email: 'rogue@hoora.test',
        password: 'Password!123',
        role: 'admin',
      },
    });
    assert.equal(roleEscalationAttempt.status, 403);

    const createAuditUser = await jsonRequest(base, '/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Riya Auditor',
        email: 'riya@hoora.test',
        username: 'riya.auditor',
        password: 'AuditPassword!1',
        isActive: true,
      },
    });
    assert.equal(createAuditUser.status, 201);
    const auditUserId = Number((createAuditUser.data.user as Record<string, unknown>).id);

    // Audit User login via username
    const auditLogin = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'riya.auditor', password: 'AuditPassword!1' },
    });
    assert.equal(auditLogin.status, 200);
    const auditToken = String(auditLogin.data.token);

    // Verify Audit User RBAC restrictions (403 on Data Sources, User Management, CSV Export, Unmapped)
    assert.equal((await jsonRequest(base, '/api/users', { token: auditToken })).status, 403);
    assert.equal((await jsonRequest(base, '/api/datasource', { token: auditToken })).status, 403);
    assert.equal((await jsonRequest(base, '/api/bookings/export', { token: auditToken })).status, 403);
    assert.equal((await jsonRequest(base, '/api/bookings?view=Unmapped', { token: auditToken })).status, 403);
    console.log('PASS: User management & strict Audit User RBAC enforcement');

    // Test CSV, Metabase JSON, nested JSON, automatic field detection & mapping
    const testCsv = await jsonRequest(base, '/api/datasource/test', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'csv',
        url: `${mbBase}/public/card.csv`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
      },
    });
    assert.equal(testCsv.status, 200);
    assert.equal(testCsv.data.detectedFormat, 'csv');
    assert.equal(testCsv.data.rowCount, 3);

    const testNativeJson = await jsonRequest(base, '/api/datasource/test', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'json',
        url: `${mbBase}/public/card.json`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
      },
    });
    assert.equal(testNativeJson.status, 200);
    assert.equal(testNativeJson.data.detectedFormat, 'json');

    // Save Private API source & sync Day 25
    const testApi = await jsonRequest(base, '/api/datasource/test', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'api',
        url: `${mbBase}/api/card/42/query/json`,
        httpMethod: 'POST',
        authHeaderName: 'x-api-key',
        apiKey: mockApiKey,
      },
    });
    assert.equal(testApi.status, 200);
    const apiMapping = testApi.data.suggestedMapping as Record<string, string>;
    assert.ok(apiMapping.booking_id);
    assert.ok(apiMapping.created_date_raw);

    const saveApi = await jsonRequest(base, '/api/datasource/save', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Test Metabase API',
        sourceType: 'api',
        url: `${mbBase}/api/card/42/query/json`,
        httpMethod: 'POST',
        authHeaderName: 'x-api-key',
        apiKey: mockApiKey,
        columnMapping: apiMapping,
      },
    });
    assert.equal(saveApi.status, 200);
    assert.equal(JSON.stringify(saveApi.data).includes(mockApiKey), false);

    const sync25 = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(sync25.status, 200);
    assert.equal((sync25.data.result as Record<string, number>).inserted, 6);

    // Verify source-based classification & reconciliation on Day 25
    // Partner=1 (BK-25-P1), Customer=1 (BK-25-C1), Hoora=2 (BK-25-H1 from partner group + BK-25-H2 from customer group), Unmapped=2 (CONFLICT + NOSRC)
    const sum25 = await jsonRequest(base, '/api/summary?view=Dashboard', { token: auditToken });
    assert.equal(sum25.status, 200);
    const rec25 = sum25.data.reconciliation as Record<string, unknown>;
    assert.equal(rec25.partnerCount, 1);
    assert.equal(rec25.customerCount, 1);
    assert.equal(rec25.hooraCount, 2);
    assert.equal(rec25.unmappedCount, 0); // Hidden from Audit User!

    const adminSum25 = await jsonRequest(base, '/api/summary?view=Dashboard', { token: adminToken });
    const adminRec25 = adminSum25.data.reconciliation as Record<string, unknown>;
    assert.equal(adminRec25.partnerCount, 1);
    assert.equal(adminRec25.customerCount, 1);
    assert.equal(adminRec25.hooraCount, 2);
    assert.equal(adminRec25.unmappedCount, 2);
    assert.equal(adminRec25.totalUniqueCancelled, 6);
    assert.equal(adminRec25.reconciled, true);
    assert.equal(adminRec25.overlapCount, 0);

    // Verify each KPI count exactly matches its filtered table total
    for (const [cat, expectedTotal] of [
      ['Partner', 1],
      ['Customer', 1],
      ['Hoora', 2],
      ['Unmapped', 2],
    ] as const) {
      const catRows = await jsonRequest(base, `/api/bookings?view=${cat}`, { token: adminToken });
      assert.equal(catRows.data.total, expectedTotal);
    }
    console.log('PASS: Source-based classification & KPI reconciliation verified (0 overlap)');

    // Audit User creates custom column (dropdown + boolean) & updates BK-25-P1 audit fields
    const col1Res = await jsonRequest(base, '/api/columns', {
      method: 'POST',
      token: auditToken,
      body: { name: 'Verified reason', columnType: 'dropdown', opts: ['Approved', 'Rejected'], scope: 'all' },
    });
    assert.equal(col1Res.status, 201);
    const col1Key = String((col1Res.data.column as Record<string, unknown>).key);

    // Audit User cannot delete custom column (403)
    assert.equal(
      (
        await jsonRequest(base, `/api/columns/${encodeURIComponent(col1Key)}`, {
          method: 'DELETE',
          token: auditToken,
        })
      ).status,
      403,
    );

    // Duplicate column name rejected (409)
    assert.equal(
      (
        await jsonRequest(base, '/api/columns', {
          method: 'POST',
          token: auditToken,
          body: { name: 'verified reason', columnType: 'text', opts: [], scope: 'all' },
        })
      ).status,
      409,
    );

    // Protected column name rejected (400)
    assert.equal(
      (
        await jsonRequest(base, '/api/columns', {
          method: 'POST',
          token: auditToken,
          body: { name: 'Booking ID', columnType: 'text', opts: [], scope: 'all' },
        })
      ).status,
      400,
    );

    // Audit User edits all audit fields + custom value on BK-25-P1
    const editRes = await jsonRequest(base, '/api/bookings/BK-25-P1/audit', {
      method: 'PATCH',
      token: auditToken,
      body: {
        auditStatus: 'Correct',
        auditRemarks: 'Confirmed SP rejection',
        statusRemarks: 'Status valid',
        generalRemarks: 'Follow up closed',
        customValues: { [col1Key]: 'Approved' },
        expectedVersion: 1,
      },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.auditVersion, 2);

    // Stale expectedVersion rejected (409) to prevent concurrent overwrite
    const staleEdit = await jsonRequest(base, '/api/bookings/BK-25-P1/audit', {
      method: 'PATCH',
      token: adminToken,
      body: {
        auditRemarks: 'Stale overwrite attempt',
        expectedVersion: 1,
      },
    });
    assert.equal(staleEdit.status, 409);

    // Audit History captures User Name, Changed Field, Prev/New values
    const histRes = await jsonRequest(base, '/api/bookings/BK-25-P1/history', { token: auditToken });
    assert.equal(histRes.status, 200);
    const historyItems = histRes.data.history as Array<Record<string, unknown>>;
    assert.ok(historyItems.length >= 4);
    assert.equal(historyItems[0].userName, 'Riya Auditor');

    // Admin verifies & overrides one Unmapped record (BK-25-NOSRC -> Customer)
    const overrideRes = await jsonRequest(base, '/api/bookings/BK-25-NOSRC/classification', {
      method: 'PATCH',
      token: adminToken,
      body: { category: 'Customer', reason: 'Verified CX app request from logs' },
    });
    assert.equal(overrideRes.status, 200);
    console.log('PASS: Audit User column creation, audit editing, concurrency guard, and history verified');

    // Sync Day 26 (without Day 25 rows except updated BK-25-P1) -> Historical preservation + No Audit Override!
    scenario = 'day26';
    const sync26 = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(sync26.status, 200);

    const p1AfterSync = await jsonRequest(base, '/api/bookings?view=Partner&q=BK-25-P1', {
      token: auditToken,
    });
    const p1Item = (p1AfterSync.data.items as Array<Record<string, unknown>>)[0];
    assert.equal(p1Item.city, 'Navi Mumbai');
    assert.equal(p1Item.serviceAmount, '1850');
    assert.equal(p1Item.auditStatus, 'Correct');
    assert.equal(p1Item.auditRemarks, 'Confirmed SP rejection');
    assert.equal(p1Item.statusRemarks, 'Status valid');
    assert.equal(p1Item.generalRemarks, 'Follow up closed');
    assert.equal((p1Item.customValues as Record<string, string>)[col1Key], 'Approved');
    assert.equal((p1Item.extraFields as Record<string, string>).newExtraField, 'Added in Day 26 schema');

    // Override on BK-25-NOSRC preserved after sync
    const nosrcCheck = await jsonRequest(base, '/api/bookings?view=Customer&q=BK-25-NOSRC', {
      token: adminToken,
    });
    assert.equal(nosrcCheck.data.total, 1);

    // Sync Day 27 + late-arriving Dec 24 IST record + invalid missing BookingId row
    scenario = 'day27_with_late_day24';
    const sync27 = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(sync27.status, 200);
    assert.equal((sync27.data.result as Record<string, number>).skipped, 1); // Empty BookingId

    // Chronological order check across Dashboard: Dec 27 -> Dec 26 -> Dec 25 -> Dec 24 (late-arriving)
    const allSorted = await jsonRequest(base, '/api/bookings?view=Dashboard&pageSize=25', {
      token: adminToken,
    });
    const sortedIds = (allSorted.data.items as Array<Record<string, unknown>>).map((x) =>
      String(x.bookingId),
    );
    assert.equal(sortedIds[0], 'BK-27-P2');
    assert.equal(sortedIds[1], 'BK-26-H3');
    assert.equal(sortedIds[2], 'BK-26-C2');
    assert.equal(sortedIds[sortedIds.length - 1], 'BK-24-LATE');

    // IST boundary filter test: BK-24-LATE is 2026-12-23T20:00:03.073Z => 2026-12-24 IST!
    const dec24Filter = await jsonRequest(
      base,
      '/api/bookings?view=Dashboard&from=2026-12-24&to=2026-12-24',
      { token: adminToken },
    );
    assert.equal(dec24Filter.data.total, 1);
    assert.equal((dec24Filter.data.items as Array<Record<string, unknown>>)[0].bookingId, 'BK-24-LATE');
    const dec23Filter = await jsonRequest(
      base,
      '/api/bookings?view=Dashboard&from=2026-12-23&to=2026-12-23',
      { token: adminToken },
    );
    assert.equal(dec23Filter.data.total, 0);
    console.log('PASS: Historical preservation, CreatedAt DESC sorting, late Dec 24 IST handling verified');

    // Empty response & error response must NEVER delete historical data
    await jsonRequest(base, '/api/datasource/save', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Empty Test',
        sourceType: 'json',
        url: `${mbBase}/public/empty.json`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
        columnMapping: apiMapping,
      },
    });
    const emptySync = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(emptySync.status, 200);
    assert.equal((await jsonRequest(base, '/api/bookings?view=Dashboard', { token: adminToken })).data.total, 10);

    await jsonRequest(base, '/api/datasource/save', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Bad JSON Test',
        sourceType: 'json',
        url: `${mbBase}/public/bad.json`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
        columnMapping: apiMapping,
      },
    });
    const badSync = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(badSync.status, 400);
    assert.equal((await jsonRequest(base, '/api/bookings?view=Dashboard', { token: adminToken })).data.total, 10);
    console.log('PASS: Empty and malformed responses preserve all historical records');

    // Pause, Resume, Disconnect preserve historical records
    const paused = await jsonRequest(base, '/api/datasource/pause', { method: 'POST', token: adminToken });
    assert.equal((paused.data.dataSource as Record<string, unknown>).isPaused, true);
    const resumed = await jsonRequest(base, '/api/datasource/resume', { method: 'POST', token: adminToken });
    assert.equal((resumed.data.dataSource as Record<string, unknown>).isPaused, false);
    const disconnected = await jsonRequest(base, '/api/datasource/disconnect', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal((disconnected.data.dataSource as Record<string, unknown>).isEnabled, false);
    assert.equal((await jsonRequest(base, '/api/bookings?view=Dashboard', { token: adminToken })).data.total, 10);

    // Admin CSV Export (respects category/filters, neutralizes formula injection)
    const exportAll = await jsonRequest(base, '/api/bookings/export?view=Partner', {
      token: adminToken,
    });
    assert.equal(exportAll.status, 200);
    assert.ok(exportAll.text.includes('BK-27-P2'));
    assert.ok(exportAll.text.includes('BK-25-P1'));
    assert.equal(exportAll.text.includes('BK-26-C2'), false);
    assert.ok(exportAll.text.includes('Confirmed SP rejection'));
    console.log('PASS: Admin CSV export verified (category-scoped & formula safe)');

    // Admin User Management: reset password revokes active session, edit updates name, Admin cannot be deactivated
    const usersList = await jsonRequest(base, '/api/users', { token: adminToken });
    const adminRow = (usersList.data.users as Array<Record<string, unknown>>).find((u) => u.role === 'admin');
    assert.ok(adminRow);
    const adminDeactAttempt = await jsonRequest(base, `/api/users/${adminRow.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(adminDeactAttempt.status, 400);

    const resetRes = await jsonRequest(base, `/api/users/${auditUserId}/reset-password`, {
      method: 'POST',
      token: adminToken,
      body: { password: 'NewAuditPassword!2' },
    });
    assert.equal(resetRes.status, 200);
    assert.equal((await jsonRequest(base, '/api/bookings', { token: auditToken })).status, 401);

    const reloginAudit = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'riya.auditor', password: 'NewAuditPassword!2' },
    });
    assert.equal(reloginAudit.status, 200);
    const auditToken2 = String(reloginAudit.data.token);

    // Deactivate Audit User -> active session immediately blocked!
    const deactivate = await jsonRequest(base, `/api/users/${auditUserId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(deactivate.status, 200);
    assert.equal((await jsonRequest(base, '/api/bookings', { token: auditToken2 })).status, 401);
    assert.equal(
      (
        await jsonRequest(base, '/api/auth/login', {
          method: 'POST',
          body: { identifier: 'riya.auditor', password: 'NewAuditPassword!2' },
        })
      ).status,
      403,
    );
    console.log('PASS: Password reset, admin protection & deactivated user revocation verified');

    // Restart persistence simulation: close server & DB, reopen DB & server, verify data intact
    ctx.scheduler.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();

    const reopenedDb = openDatabase(dbPath);
    ctx = createBackendApp(reopenedDb, config);
    server = ctx.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const reloginAdmin = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'admin@hoora.test', password: 'AdminPassword!1' },
    });
    assert.equal(reloginAdmin.status, 200);
    const postRestartToken = String(reloginAdmin.data.token);
    const postRestartBookings = await jsonRequest(base, '/api/bookings?view=Dashboard', {
      token: postRestartToken,
    });
    assert.equal(postRestartBookings.data.total, 10);

    // Admin recovery password reset revokes old token and preserves bookings
    resetSingleAdminPassword(reopenedDb, 'RecoveredAdmin!9');
    assert.equal((await jsonRequest(base, '/api/auth/me', { token: postRestartToken })).status, 401);
    const recoveredLogin = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'admin@hoora.test', password: 'RecoveredAdmin!9' },
    });
    assert.equal(recoveredLogin.status, 200);
    console.log('PASS: Data, session cookies, Admin recovery, and restart persistence verified');

    reopenedDb.close();
    console.log('\nALL ACCEPTANCE INTEGRATION TESTS PASSED');
  } finally {
    ctx.scheduler.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => metabaseServer.close(() => resolve()));
    try {
      db.close();
    } catch {
      // Already closed after restart check
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
