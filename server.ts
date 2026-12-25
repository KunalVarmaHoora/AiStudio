import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createBackendApp } from './server/app.ts';
import { loadConfig } from './server/config.ts';
import { openDatabase } from './server/db.ts';

async function startServer() {
  const config = loadConfig();
  const db = openDatabase(config.dbPath, {
    initialMetabaseUrl: config.initialMetabaseUrl,
    syncIntervalMinutes: config.syncIntervalMinutes,
  });
  const { app, scheduler } = createBackendApp(db, config);

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  scheduler.start();

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`Hoora audit server listening on http://0.0.0.0:${config.port}`);
  });

  const shutdown = () => {
    scheduler.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
