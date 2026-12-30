// The connection to the laboratory's MySQL server. The page asks for a query and
// never learns the password. Imports no Electron, so it can be tested alone.

import { createUniversalMySQLPoolConfig } from './mysql-config.main';
import { mysqlLogin } from './page-settings.main';
import { MysqlCheckRequest } from '../shared/page-settings';

/** Time for queries that are still running when the settings change. */
const OLD_POOL_CLOSES_AFTER_MS = 60_000;

const DATABASE_POOL_OPTIONS = { connectionLimit: 10, waitForConnections: true, queueLimit: 0 };

interface OpenPool {
  key: string;
  databaseName?: string;
  pool: any;
}

export class MysqlConnection {
  /** Connected to the laboratory's database. */
  private database: OpenPool | null = null;
  /** Connected to the server only. The database may not exist yet. */
  private server: OpenPool | null = null;

  constructor(private readonly store: any, private readonly mysql: any) { }

  /**
   * Uses the saved settings from now on. The page calls this once after it
   * loads. A page that is at work must not move to another database: it can
   * have read a row in the old one that it is about to change by its ID.
   */
  open(): { configured: boolean } {
    const config = this.savedDatabase();
    if (!config) {
      this.close(this.database);
      this.close(this.server);
      this.database = null;
      this.server = null;
      return { configured: false };
    }
    this.database = this.reuseOrCreate(this.database, config);
    this.server = this.reuseOrCreate(this.server, mysqlLogin(this.store));
    return { configured: true };
  }

  /** True when the open connection is not the one in the saved settings. */
  isOutdated(): boolean {
    return !!this.database && this.database.key !== JSON.stringify(this.savedDatabase());
  }

  query(sql: string, values?: any): Promise<any> {
    if (!this.database) {
      return Promise.reject(new Error('MySQL is not set up.'));
    }
    return this.run(this.database.pool, sql, values);
  }

  /** Tests the saved server, or the one entered in Settings. */
  async check(request?: MysqlCheckRequest | null): Promise<void> {
    if (!request) {
      await this.run(this.serverPool(), 'SELECT 1');
      return;
    }
    const pool = this.mysql.createPool(createUniversalMySQLPoolConfig(mysqlLogin(this.store, request)));
    try {
      await this.run(pool, 'SELECT 1');
    } finally {
      pool.end(() => { });
    }
  }

  async createDatabase(): Promise<void> {
    if (!this.database) {
      throw new Error('MySQL is not set up.');
    }
    const name = this.database.databaseName.replaceAll('`', '``');
    await this.run(
      this.serverPool(),
      `CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  }

  private savedDatabase(): any {
    const settings = this.store.get('commonConfig');
    if (!settings?.mysqlHost || !settings.mysqlUser || !settings.mysqlDb) {
      return null;
    }
    return { ...mysqlLogin(this.store), database: settings.mysqlDb, ...DATABASE_POOL_OPTIONS };
  }

  /** Kept once it exists: it is used for every result, and settings are read from the disk. */
  private serverPool(): any {
    if (!this.server) {
      if (!this.store.get('commonConfig')?.mysqlHost) {
        throw new Error('MySQL is not set up.');
      }
      this.server = this.reuseOrCreate(null, mysqlLogin(this.store));
    }
    return this.server.pool;
  }

  private reuseOrCreate(current: OpenPool | null, config: any): OpenPool {
    const key = JSON.stringify(config);
    if (current?.key === key) {
      return current;
    }
    const pool = this.mysql.createPool(createUniversalMySQLPoolConfig(config));
    this.close(current);
    return { key, databaseName: config.database, pool };
  }

  private close(old: OpenPool | null): void {
    if (old) {
      setTimeout(() => old.pool.end(() => { }), OLD_POOL_CLOSES_AFTER_MS).unref();
    }
  }

  private run(pool: any, sql: string, values?: any): Promise<any> {
    return new Promise((resolve, reject) => {
      pool.query(sql, values ?? [], (error: any, results: any) => {
        if (error) {
          console.error(`MySQL error ${error.code ?? ''}: ${error.message}`);
          reject(error);
        } else {
          resolve(results);
        }
      });
    });
  }
}
