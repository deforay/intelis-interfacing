import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { BACKGROUND_INTERVAL_MS } from '../constants/domain.constants';
import { ElectronStoreService } from './electron-store.service';
import { UtilitiesService } from './utilities.service';

/** `off` when no MySQL host is set. MySQL is optional. */
export type MysqlState = 'off' | 'connected' | 'disconnected';

/**
 * The regular work with the databases: it checks MySQL, copies results to it,
 * and reads the answers of the LIS from it. It runs for as long as the app
 * does, whichever page is open.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundSyncService implements OnDestroy {
  private timers: ReturnType<typeof setInterval>[] = [];
  private readonly mysql = new BehaviorSubject<MysqlState>('off');
  private readonly resultsChanged = new Subject<void>();

  readonly mysql$ = this.mysql.asObservable();
  /** Stored results may have changed: a page that shows them reads them again. */
  readonly resultsChanged$ = this.resultsChanged.asObservable();

  constructor(
    private readonly store: ElectronStoreService,
    private readonly utilitiesService: UtilitiesService
  ) { }

  start(): void {
    if (this.timers.length > 0) return;
    this.checkMysql();
    this.timers = [
      setInterval(() => this.checkMysql(), BACKGROUND_INTERVAL_MS.MYSQL_HEALTH),
      setInterval(() => {
        this.syncResults();
        this.syncTelemetry();
        this.copyMissedRawData();
        this.utilitiesService.resyncIntelisStatusesToMySQL(() => { }, () => { });
        this.resultsChanged.next();
      }, BACKGROUND_INTERVAL_MS.RESULT_REFRESH),
      setInterval(() => this.pullLimsStatus(), BACKGROUND_INTERVAL_MS.LIMS_STATUS_PULL),
      setInterval(() => this.utilitiesService.sqlite3WalCheckpoint(), BACKGROUND_INTERVAL_MS.WAL_CHECKPOINT)
    ];
  }

  ngOnDestroy(): void {
    this.timers.forEach(timer => clearInterval(timer));
    this.timers = [];
  }

  /** Copies results that MySQL does not have yet, and reads the LIS answers. */
  syncResults(): void {
    if (this.mysql.value !== 'connected') return;
    this.utilitiesService.resyncTestResultsToMySQL(
      (message: string) => console.log(message),
      (error: unknown) => console.error(error)
    );
    this.pullLimsStatus();
  }

  private checkMysql(): void {
    if (!this.store.get('commonConfig')?.mysqlHost?.trim()) {
      this.setMysql('off');
      return;
    }
    this.utilitiesService.checkMysqlConnection(
      undefined,
      () => this.setMysql('connected'),
      () => this.setMysql('disconnected')
    );
  }

  private setMysql(state: MysqlState): void {
    if (state === this.mysql.value) return;
    this.mysql.next(state);
    // Results saved while MySQL was away wait for this
    this.syncResults();
  }

  /**
   * Any LIS that can reach MySQL writes its answers there. While nothing is
   * new, this costs two small queries.
   */
  private pullLimsStatus(): void {
    if (this.mysql.value !== 'connected') return;
    this.utilitiesService.syncLimsStatusToSQLite(
      result => {
        if (result?.updatedCount > 0) this.resultsChanged.next();
      },
      (error: unknown) => console.error(error)
    );
  }

  private copyMissedRawData(): void {
    if (this.mysql.value !== 'connected') return;
    this.utilitiesService.copyMissedRawDataToMySQL()
      .catch((error: unknown) => console.error('Could not copy raw data to MySQL:', error));
  }

  private syncTelemetry(): void {
    if (this.mysql.value !== 'connected') return;
    this.utilitiesService.resyncTelemetryToMySQL(
      (message: string) => console.log(message),
      (error: unknown) => console.error('Usage statistics MySQL synchronization failed:', error)
    );
  }
}
