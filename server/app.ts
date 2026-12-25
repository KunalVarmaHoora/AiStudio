import express, { type Express } from 'express';
import { bootstrapAccountsFromEnv } from './auth.ts';
import { QueryCache } from './cache.ts';
import type { ServerConfig } from './config.ts';
import type { AppDatabase } from './db.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createBookingRouter } from './routes/bookingRoutes.ts';
import { createDataSourceRouter } from './routes/datasourceRoutes.ts';
import { createUserRouter } from './routes/userRoutes.ts';
import { SyncScheduler } from './syncScheduler.ts';

export interface BackendContext {
  app: Express;
  cache: QueryCache;
  scheduler: SyncScheduler;
}

export function createBackendApp(db: AppDatabase, config: ServerConfig): BackendContext {
  bootstrapAccountsFromEnv(db, config);

  const cache = new QueryCache(60_000, 250);
  const scheduler = new SyncScheduler(db, config, cache);
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db, config));
  app.use('/api/users', createUserRouter(db));
  app.use('/api', createBookingRouter(db, cache));
  app.use('/api/datasource', createDataSourceRouter(db, config, scheduler, cache));

  return { app, cache, scheduler };
}
