import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createBackendApp } from '../app.ts';
import { upsertNormalUser, upsertSingleAdmin } from '../auth.ts';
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

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoora-audit-test-'));
  const dbPath = path.join(tmpDir, 'test.db');

  // Mutable mock Metabase dataset to verify upsert & audit preservation
  let apiVersion = 1;
  const mockApiKey = 'mb_test_secret_key_98765';

  const csvPayload = [
    'BookingId,Booking type Package,booking created date,booking Medium,booking status,Customer ID,city,service name,service amount,cancelNotes partner note',
    'BK-101,Package,2026-12-01,App,Cancelled,CUST-1,Mumbai,Deep Wash,1500,Partner unavailable',
    'BK-101,Package,2026-12-01,App,Cancelled,CUST-1,Mumbai,Deep Wash,1500,Duplicate row in batch',
    'BK-102,Single,2026-12-02,Web,Cancelled,CUST-2,Pune,Interior Spa,2200,Traffic delay',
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
            ],
            rows: [
              ['BK-201', 'Delhi', 'Cancelled', 'Ceramic Coat', 4000, '2026-12-03', 'Plans changed'],
              ['BK-202', 'Bengaluru', 'Completed', 'Express Wash', 600, '2026-12-04', 'Resolved'],
            ],
          },
        }),
      );
      return;
    }

    if (url === '/api/card/42/query/json') {
      if (req.headers['x-api-key'] !== mockApiKey) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid API key' }));
        return;
      }

      const amount = apiVersion === 1 ? '1500' : '1850';
      const city = apiVersion === 1 ? 'Mumbai' : 'Navi Mumbai';
      const rows = [
        {
          BookingId: 'BK-101',
          'Booking type Package': 'Package',
          'booking created date': '2026-12-01',
          'booking time': '10:00',
          'booking Medium': 'App',
          'booking status': 'Cancelled',
          'Customer ID': 'CUST-1',
          city,
          'service name': 'Deep Wash',
          'service amount': amount,
          'cancelNotes partner note': `Updated v${apiVersion} note`,
        },
        {
          BookingId: 'BK-103',
          'Booking type Package': 'Single',
          'booking created date': '2026-12-05',
          'booking time': '14:30',
          'booking Medium': 'Web',
          'booking status': 'Cancelled',
          'Customer ID': 'CUST-3',
          city: 'Hyderabad',
          'service name': 'Full Polish',
          'service amount': '2500',
          'cancelNotes hoora note': 'Ops reassigned',
        },
      ];

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(rows));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => metabaseServer.listen(0, '127.0.0.1', resolve));
  const mbPort = (metabaseServer.address() as AddressInfo).port;
  const mbBase = `http://127.0.0.1:${mbPort}`;

  // 1. Open test DB & verify SSRF guard when allowPrivateMetabaseHost=false
  const strictDb = openDatabase(path.join(tmpDir, 'strict.db'));
  const strictConfig: ServerConfig = {
    port: 0,
    nodeEnv: 'test',
    dbPath: path.join(tmpDir, 'strict.db'),
    encryptionKey: crypto.randomBytes(32),
    sessionTtlHours: 24,
    allowPrivateMetabaseHost: false,
    adminEmail: '',
    adminPassword: '',
    adminName: 'Admin',
    normalUsersJson: '',
  };
  const strictCtx = createBackendApp(strictDb, strictConfig);
  const strictServer = strictCtx.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => strictServer.once('listening', resolve));
  const strictBase = `http://127.0.0.1:${(strictServer.address() as AddressInfo).port}`;

  try {
    const setupRes = await jsonRequest(strictBase, '/api/auth/setup-admin', {
      method: 'POST',
      body: { email: 'admin@hoora.test', name: 'Admin', password: 'StrongPassword!1' },
    });
    assert.equal(setupRes.status, 201);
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
    console.log('PASS: private/loopback Metabase URL rejected by default');
  } finally {
    strictCtx.scheduler.stop();
    await new Promise<void>((resolve) => strictServer.close(() => resolve()));
    strictDb.close();
  }

  // 2. Full end-to-end suite with local mock Metabase allowed
  const db = openDatabase(dbPath);
  const config: ServerConfig = {
    port: 0,
    nodeEnv: 'test',
    dbPath,
    encryptionKey: crypto.createHash('sha256').update('test-encryption-key-material').digest(),
    sessionTtlHours: 24,
    allowPrivateMetabaseHost: true,
    adminEmail: '',
    adminPassword: '',
    adminName: 'Admin',
    normalUsersJson: '',
  };
  const ctx = createBackendApp(db, config);
  const server = ctx.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // Health & auth status
    const health = await jsonRequest(base, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const statusBefore = await jsonRequest(base, '/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.hasAdmin, false);

    // Unauthenticated API rejection
    const unauth = await jsonRequest(base, '/api/bookings');
    assert.equal(unauth.status, 401);

    // One-time Admin setup + second setup rejected
    const adminSetup = await jsonRequest(base, '/api/auth/setup-admin', {
      method: 'POST',
      body: { email: 'admin@hoora.test', name: 'Operations Admin', password: 'AdminPassword!1' },
    });
    assert.equal(adminSetup.status, 201);
    const adminToken = String(adminSetup.data.token);

    const secondSetup = await jsonRequest(base, '/api/auth/setup-admin', {
      method: 'POST',
      body: { email: 'admin2@hoora.test', name: 'Second', password: 'AdminPassword!2' },
    });
    assert.equal(secondSetup.status, 409);

    // Database-level single-Admin constraint
    assert.throws(() => {
      db.prepare(`
        INSERT INTO users (email, name, role, password_hash, created_at, updated_at)
        VALUES ('rogue@hoora.test', 'Rogue', 'admin', 'x:y', '2026-01-01', '2026-01-01')
      `).run();
    });
    // Helper keeps single Admin row count = 1
    upsertSingleAdmin(db, 'admin@hoora.test', 'Operations Admin', 'AdminPassword!1');
    const adminCount = db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin'`).get() as {
      c: number;
    };
    assert.equal(adminCount.c, 1);
    console.log('PASS: single Admin enforcement (API 409 + SQLite unique index)');

    // Provision normal user & test login + wrong password
    upsertNormalUser(db, 'viewer@hoora.test', 'Read Viewer', 'ViewerPassword!1');
    const badLogin = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'viewer@hoora.test', password: 'WrongPassword' },
    });
    assert.equal(badLogin.status, 401);

    const viewerLogin = await jsonRequest(base, '/api/auth/login', {
      method: 'POST',
      body: { email: 'viewer@hoora.test', password: 'ViewerPassword!1' },
    });
    assert.equal(viewerLogin.status, 200);
    const viewerToken = String(viewerLogin.data.token);
    console.log('PASS: auth login & scrypt password verification');

    // RBAC checks: normal user read allowed, write & Data Sources denied (403)
    assert.equal((await jsonRequest(base, '/api/bookings', { token: viewerToken })).status, 200);
    assert.equal((await jsonRequest(base, '/api/summary', { token: viewerToken })).status, 200);
    assert.equal((await jsonRequest(base, '/api/columns', { token: viewerToken })).status, 200);
    assert.equal(
      (
        await jsonRequest(base, '/api/bookings/BK-101/audit', {
          method: 'PATCH',
          token: viewerToken,
          body: { auditStatus: 'Correct' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await jsonRequest(base, '/api/columns', {
          method: 'POST',
          token: viewerToken,
          body: { name: 'Hack', opts: ['A'] },
        })
      ).status,
      403,
    );
    assert.equal((await jsonRequest(base, '/api/datasource', { token: viewerToken })).status, 403);
    assert.equal(
      (await jsonRequest(base, '/api/datasource/sync', { method: 'POST', token: viewerToken })).status,
      403,
    );
    console.log('PASS: strict RBAC enforcement (viewer read-only, 403 on writes & Data Sources)');

    // Test CSV connection, preview, save, sync (including duplicate collapsing)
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
    const csvMapping = testCsv.data.suggestedMapping as Record<string, string>;
    assert.ok(csvMapping.booking_id);

    const previewCsv = await jsonRequest(base, '/api/datasource/preview', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'csv',
        url: `${mbBase}/public/card.csv`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
        columnMapping: csvMapping,
      },
    });
    assert.equal(previewCsv.status, 200);
    assert.equal((previewCsv.data.rawPreview as unknown[]).length, 3);

    const saveCsv = await jsonRequest(base, '/api/datasource/save', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'csv',
        url: `${mbBase}/public/card.csv`,
        httpMethod: 'GET',
        authHeaderName: 'x-api-key',
        apiKey: '',
        columnMapping: csvMapping,
      },
    });
    assert.equal(saveCsv.status, 200);

    const syncCsv = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(syncCsv.status, 200);
    const csvResult = syncCsv.data.result as Record<string, number>;
    assert.equal(csvResult.inserted, 2); // BK-101 deduped + BK-102
    assert.equal(csvResult.duplicatesInBatch, 1);
    console.log('PASS: Metabase CSV test, preview, save, sync & duplicate protection');

    // Test Metabase native JSON { data: { cols, rows } }
    const testJson = await jsonRequest(base, '/api/datasource/test', {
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
    assert.equal(testJson.status, 200);
    assert.equal(testJson.data.detectedFormat, 'json');
    assert.equal(testJson.data.rowCount, 2);
    console.log('PASS: Metabase native JSON { data: { cols, rows } } parsing');

    // Admin creates custom column and edits audit status/remarks/custom value on BK-101
    const colRes = await jsonRequest(base, '/api/columns', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Verified reason', opts: ['Approved', 'Rejected'] },
    });
    assert.equal(colRes.status, 201);
    const colKey = String((colRes.data.column as Record<string, unknown>).key);

    const auditPatch = await jsonRequest(base, '/api/bookings/BK-101/audit', {
      method: 'PATCH',
      token: adminToken,
      body: {
        auditStatus: 'Correct',
        remarks: 'Verified with partner call',
        customValues: { [colKey]: 'Approved' },
      },
    });
    assert.equal(auditPatch.status, 200);

    // Connect Private API with encrypted x-api-key & verify raw key never exposed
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

    await jsonRequest(base, '/api/datasource/save', {
      method: 'POST',
      token: adminToken,
      body: {
        sourceType: 'api',
        url: `${mbBase}/api/card/42/query/json`,
        httpMethod: 'POST',
        authHeaderName: 'x-api-key',
        apiKey: mockApiKey,
        columnMapping: apiMapping,
      },
    });

    const getDs = await jsonRequest(base, '/api/datasource', { token: adminToken });
    assert.equal(getDs.status, 200);
    const dsObj = getDs.data.dataSource as Record<string, unknown>;
    assert.equal(dsObj.hasApiKey, true);
    assert.equal(JSON.stringify(getDs.data).includes(mockApiKey), false);
    console.log('PASS: Private Metabase API key encrypted & never leaked');

    // Sync v2 (mutates BK-101 amount/city & inserts BK-103) and assert audit data preserved!
    apiVersion = 2;
    const syncApi = await jsonRequest(base, '/api/datasource/sync', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(syncApi.status, 200);
    const apiResult = syncApi.data.result as Record<string, number>;
    assert.equal(apiResult.updated, 1); // BK-101 updated
    assert.equal(apiResult.inserted, 1); // BK-103 inserted

    // Verify server-side filter, search, pagination, caching & audit preservation
    const firstRead = await jsonRequest(base, '/api/bookings?view=Partner&page=1&pageSize=1&q=BK-101', {
      token: viewerToken,
    });
    assert.equal(firstRead.status, 200);
    assert.equal(firstRead.data.cacheHit, false);
    assert.equal(firstRead.data.total, 1);
    const bk101 = (firstRead.data.items as Array<Record<string, unknown>>)[0];
    assert.equal(bk101.city, 'Navi Mumbai');
    assert.equal(bk101.serviceAmount, '1850');
    assert.equal(bk101.auditStatus, 'Correct');
    assert.equal(bk101.remarks, 'Verified with partner call');
    assert.equal((bk101.customValues as Record<string, string>)[colKey], 'Approved');

    const cachedRead = await jsonRequest(base, '/api/bookings?view=Partner&page=1&pageSize=1&q=BK-101', {
      token: viewerToken,
    });
    assert.equal(cachedRead.data.cacheHit, true);

    // Edit invalidates cache
    await jsonRequest(base, '/api/bookings/BK-101/audit', {
      method: 'PATCH',
      token: adminToken,
      body: { remarks: 'Updated note after sync' },
    });
    const postEditRead = await jsonRequest(base, '/api/bookings?view=Partner&page=1&pageSize=1&q=BK-101', {
      token: viewerToken,
    });
    assert.equal(postEditRead.data.cacheHit, false);
    assert.equal(
      (postEditRead.data.items as Array<Record<string, unknown>>)[0].remarks,
      'Updated note after sync',
    );
    console.log('PASS: upsert preserved audit status/remarks/custom columns & cache invalidated on write');

    // Pagination & Hoora view filtering
    const page1 = await jsonRequest(base, '/api/bookings?view=Partner&page=1&pageSize=1', {
      token: viewerToken,
    });
    assert.equal(page1.data.total, 2);
    assert.equal(page1.data.totalPages, 2);
    const hooraView = await jsonRequest(base, '/api/bookings?view=Hoora', { token: viewerToken });
    assert.equal(hooraView.data.total, 1);

    const summary = await jsonRequest(base, '/api/summary?view=Partner', { token: viewerToken });
    assert.equal(summary.status, 200);
    assert.equal((summary.data.kpis as Record<string, number>).totalBookings, 2);
    assert.equal((summary.data.kpis as Record<string, number>).auditCompleted, 1);
    console.log('PASS: server-side pagination, view filtering & KPI aggregation');

    // Pause, Resume, Disconnect (records remain intact)
    const paused = await jsonRequest(base, '/api/datasource/pause', { method: 'POST', token: adminToken });
    assert.equal((paused.data.dataSource as Record<string, unknown>).isPaused, true);

    const resumed = await jsonRequest(base, '/api/datasource/resume', { method: 'POST', token: adminToken });
    assert.equal((resumed.data.dataSource as Record<string, unknown>).isPaused, false);

    const disconnected = await jsonRequest(base, '/api/datasource/disconnect', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal((disconnected.data.dataSource as Record<string, unknown>).isEnabled, false);

    const afterDisconnect = await jsonRequest(base, '/api/bookings?view=Partner', { token: viewerToken });
    assert.equal(afterDisconnect.data.total, 2);
    console.log('PASS: pause, resume, disconnect preserve existing bookings and audit history');

    // Delete custom column
    const delCol = await jsonRequest(base, `/api/columns/${encodeURIComponent(colKey)}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delCol.status, 200);

    // Logout revokes session
    const logout = await jsonRequest(base, '/api/auth/logout', { method: 'POST', token: viewerToken });
    assert.equal(logout.status, 200);
    assert.equal((await jsonRequest(base, '/api/bookings', { token: viewerToken })).status, 401);
    console.log('PASS: logout invalidates session token');

    console.log('\nALL INTEGRATION TESTS PASSED');
  } finally {
    ctx.scheduler.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => metabaseServer.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
