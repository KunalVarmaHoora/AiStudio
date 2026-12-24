import type { QueryCache } from './cache.ts';
import type { ServerConfig } from './config.ts';
import type { AppDatabase } from './db.ts';
import { getDataSourceConfigRow, runMetabaseSync, type SyncResult } from './syncService.ts';

export class SyncScheduler {
  private readonly db: AppDatabase;
  private readonly config: ServerConfig;
  private readonly cache: QueryCache;
  private timer: NodeJS.Timeout | null = null;
  private syncing = false;

  constructor(db: AppDatabase, config: ServerConfig, cache: QueryCache) {
    this.db = db;
    this.config = config;
    this.cache = cache;
  }

  start(): void {
    if (this.timer) return;
    // Check every 60 seconds whether the 30-minute automatic sync is due
    this.timer = setInterval(() => {
      void this.tick();
    }, 60_000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isRunning(): boolean {
    return this.syncing;
  }

  async runNow(): Promise<SyncResult> {
    if (this.syncing) {
      throw new Error('A synchronization job is already running. Please wait a moment.');
    }
    this.syncing = true;
    try {
      return await runMetabaseSync(this.db, this.config, this.cache);
    } finally {
      this.syncing = false;
    }
  }

  private async tick(): Promise<void> {
    if (this.syncing) return;
    try {
      const ds = getDataSourceConfigRow(this.db);
      if (!ds.is_enabled || ds.is_paused || !ds.url.trim()) return;
      if (!ds.next_sync_at || new Date(ds.next_sync_at).getTime() <= Date.now()) {
        await this.runNow();
      }
    } catch (err) {
      console.error('Scheduled Metabase sync failed:', err instanceof Error ? err.message : err);
    }
  }
}
