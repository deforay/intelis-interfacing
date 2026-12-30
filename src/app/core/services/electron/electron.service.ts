import { Injectable } from '@angular/core';
import { MysqlCheckRequest } from '../../../../../shared/page-settings';

interface MySQLConnection {
  query: (q: any, args: any, cb: (err: any, res?: any) => void) => void;
  release: () => void;
}

interface MySQLPool {
  query: MySQLConnection['query'];
  getConnection: (cb: (err: any, conn: MySQLConnection) => void) => void;
}

@Injectable({
  providedIn: 'root'
})
export class ElectronService {
  // Generous enough for the slowest real statement here (log pruning and the
  // resync sweeps over large tables), while still bounding a lost reply.
  private static readonly SQLITE_QUERY_TIMEOUT_MS = 120_000;

  ipcRenderer: any;
  fs: any;
  /** Runs queries on the saved MySQL server. The main process holds the login. */
  mysqlPool: MySQLPool;
  net: any;

  constructor() {

    if (this.isElectron) {
      this.ipcRenderer = window.require('electron').ipcRenderer;
      this.fs = window.require('fs');
      this.net = window.require('net');

      const query: MySQLConnection['query'] = (sql, args, done) => this.executeQuery(sql, args, done);
      this.mysqlPool = {
        query,
        getConnection: done => done(null, { query, release: () => { } })
      };
    }
  }

  /** Connects to the saved MySQL server. */
  openMysql(): Promise<{ configured: boolean }> {
    return this.ipcRenderer.invoke('mysql-open');
  }

  /** True when the open MySQL connection is not the one in the saved settings. */
  isMysqlOutdated(): Promise<boolean> {
    return this.ipcRenderer.invoke('mysql-is-outdated');
  }

  /** Tests the saved MySQL server, or the one entered in Settings. */
  async checkMysql(request?: MysqlCheckRequest): Promise<void> {
    try {
      await this.ipcRenderer.invoke('mysql-check', request);
    } catch (error) {
      throw this.createMySQLError(error);
    }
  }

  /** Creates the saved MySQL database if the server does not have it. */
  createMysqlDatabase(): Promise<void> {
    return this.ipcRenderer.invoke('mysql-create-database');
  }

  private createMySQLError(err: any): any {
    if (typeof err === 'string') {
      return { message: err, code: 'UNKNOWN_ERROR' };
    }

    if (err && typeof err === 'object') {
      return {
        message: err.message || 'MySQL error',
        code: err.code || 'UNKNOWN_ERROR'
      };
    }

    return { message: 'Unknown MySQL error', code: 'UNKNOWN_ERROR' };
  }

  private executeQuery(query: any, args: any, callback: (err: any, res?: any) => void) {
    try {
      this.ipcRenderer.invoke('mysql-query', query, args)
        .then(res => callback(null, res))
        .catch(err => callback(this.createMySQLError(err)));
    } catch (error) {
      console.error('Error invoking IPC for MySQL query:', error);
      callback(this.createMySQLError(error));
    }
  }

  get isElectron(): boolean {
    return !!window?.process?.type;
  }

  getUserDataPath(): Promise<string> {
    return this.ipcRenderer.invoke('getUserDataPath');
  }

  isForceMigrationReplayRequested(): Promise<boolean> {
    return this.ipcRenderer.invoke('is-force-migration-replay-requested');
  }

  clearForceMigrationReplayRequest(): Promise<{ success: boolean }> {
    return this.ipcRenderer.invoke('clear-force-migration-replay-request');
  }

  openDialog(method: any, config: any): any {
    this.ipcRenderer.invoke('dialog', method, config);
  }

  execSqliteQuery(sql: any, args?: any): Promise<any> {
    return new Promise((resolve, reject) => {
      const uniqueEvent = `sqlite3-reply-${window.require('crypto').randomUUID()}`;

      // WHY: a reply that never arrives (main process restarted, renderer
      // reloaded mid-query, reply send threw) would otherwise leave both this
      // promise and its IPC listener alive forever. Callers that await this —
      // notably the log batch writer — would then stall permanently and grow
      // their queue without bound. Always settle, always unregister.
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        this.ipcRenderer.removeAllListeners(uniqueEvent);
        fn();
      };

      const timeoutHandle = setTimeout(() => {
        finish(() => reject(new Error(
          `SQLite query timed out after ${ElectronService.SQLITE_QUERY_TIMEOUT_MS}ms`
        )));
      }, ElectronService.SQLITE_QUERY_TIMEOUT_MS);

      this.ipcRenderer.once(uniqueEvent, (_, arg) => {
        if (arg?.__sqliteError) {
          finish(() => reject(new Error(arg.message || 'Unknown SQLite error')));
        } else {
          finish(() => resolve(arg));
        }
      });

      try {
        this.ipcRenderer.send('sqlite3-query', sql, args, uniqueEvent);
      } catch (error) {
        finish(() => reject(error instanceof Error ? error : new Error(String(error))));
      }
    });
  }

  executeSqliteWalCheckpoint(): Promise<any> {
    return this.ipcRenderer.invoke('sqlite3-wal-checkpoint');
  }

  /**
   * Asks for the SQLite file to be rewritten without its free pages, so it
   * shrinks, at the next start. With `restartNow`, the tool restarts at once.
   */
  rewriteSqliteAtStart(restartNow: boolean): Promise<{ success: boolean }> {
    return this.ipcRenderer.invoke('rewrite-sqlite-at-start', restartNow);
  }

  // WHY: these are fire-and-forget. Without a catch, an IPC failure (main
  // process shutting down, window torn down mid-call) surfaces as an unhandled
  // rejection rather than a dropped log line.
  logInfo(message: string, instrumentId: string = null) {
    this.invokeQuietly('log-info', message, instrumentId);
  }

  logError(message: string, instrumentId: string = null) {
    this.invokeQuietly('log-error', message, instrumentId);
  }

  logWarning(message: string, instrumentId: string = null) {
    this.invokeQuietly('log-warning', message, instrumentId);
  }

  private invokeQuietly(channel: string, message: string, instrumentId: string | null): void {
    try {
      const result = this.ipcRenderer.invoke(channel, message, instrumentId);
      if (result && typeof result.catch === 'function') {
        result.catch(() => undefined);
      }
    } catch {
      // Losing a log line must never interrupt instrument processing.
    }
  }
}
