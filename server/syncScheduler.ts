import type { QueryCache } from './cache.ts';
import type { ServerConfig } from './config.ts';
import type { AppDatabase } from './db.ts';
import { getActiveDataSourceRow, runMetabaseSync, type SyncResult } from './syncService.ts';

export class SyncScheduler {
  private readonly db: AppDatabase;
  private readonly config: ServerConfig;
  private readonly cache: QueryCache;
  private timer: NodeJS.Timeout | null = null;
  private initialTimer: NodeJS.Timeout | null = null;
  private syncing = false;

  constructor(db: AppDatabase, config: ServerConfig, cache: QueryCache) {
    this.db = db;
    this.config = config;
    this.cache = cache;
  }

  start(): void {
    if (this.timer) return;

    // Recover any stale 'syncing' status left behind by an unexpected process restart
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE data_sources
        SET
          last_sync_status = 'error',
          last_sync_message = 'Previous synchronization was interrupted by server restart. Scheduled sync preserved.',
          next_sync_at = COALESCE(next_sync_at, ?),
          updated_at = ?
        WHERE last_sync_status = 'syncing'
      `)
      .run(now, now);

    // Run a non-blocking due check shortly after boot so overdue/initial sync runs even with no active browser
    this.initialTimer = setTimeout(() => {
      void this.tick();
    }, 3_000);
    if (typeof this.initialTimer.unref === 'function') {
      this.initialTimer.unref();
    }

    // Check every 60 seconds whether the 30-minute automatic sync is due
    this.timer = setInterval(() => {
      void this.tick();
    }, 60_000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isRunning(): boolean {
    return this.syncing;
  }

  async runNow(dataSourceId?: number): Promise<SyncResult> {
    if (this.syncing) {
      throw new Error('A synchronization job is already running. Please wait a moment.');
    }
    this.syncing = true;
    try {
      return await runMetabaseSync(this.db, this.config, this.cache, dataSourceId);
    } finally {
      this.syncing = false;
    }
  }

  private async tick(): Promise<void> {
    if (this.syncing) return;
    try {
      const ds = getActiveDataSourceRow(this.db);
      if (!ds.is_enabled || ds.is_paused || !ds.url.trim()) return;
      if (!ds.next_sync_at || new Date(ds.next_sync_at).getTime() <= Date.now()) {
        await this.runNow(ds.id);
      }
    } catch (err) {
      console.error('Scheduled Metabase sync failed:', err instanceof Error ? err.message : err);
    }
  }
}
