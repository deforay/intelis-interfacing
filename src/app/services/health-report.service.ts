import { Injectable, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ElectronService } from '../core/services';
import { BackgroundSyncService } from './background-sync.service';
import { DatabaseService } from './database.service';

const FIRST_CHECK_MS = 2 * 60_000;
const CHECK_INTERVAL_MS = 60 * 60_000;
/** A short break of MySQL is normal, for example while its computer restarts. */
const MYSQL_OUTAGE_MS = 5 * 60_000;
const GB = 1024 ** 3;

/**
 * Tells InteLIS once a day that the tool runs, which results are stuck, and
 * whether the disk is nearly full. Without it, a laboratory that has no tests
 * looks the same as one where the tool is switched off.
 */
@Injectable({ providedIn: 'root' })
export class HealthReportService implements OnDestroy {
  private timers: ReturnType<typeof setTimeout>[] = [];
  private outageTimer: ReturnType<typeof setTimeout> | null = null;
  private subscription: Subscription | null = null;

  constructor(
    private readonly database: DatabaseService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly electronService: ElectronService
  ) { }

  start(): void {
    if (this.subscription) return;
    const check = () => void this.report();
    this.timers = [setTimeout(check, FIRST_CHECK_MS), setInterval(check, CHECK_INTERVAL_MS)];
    this.subscription = this.backgroundSync.mysql$.subscribe(state => {
      if (this.outageTimer) clearTimeout(this.outageTimer);
      this.outageTimer = state !== 'disconnected' ? null : setTimeout(() => {
        void this.database.recordTelemetryEvent({ eventType: 'mysql.unavailable', category: 'failure', outcome: 'failed' });
      }, MYSQL_OUTAGE_MS);
    });
  }

  ngOnDestroy(): void {
    this.timers.forEach(timer => clearTimeout(timer));
    if (this.outageTimer) clearTimeout(this.outageTimer);
    this.subscription?.unsubscribe();
  }

  private async report(): Promise<void> {
    try {
      if (!await this.database.recordDailyHealth()) return;
      const free: number | null = await this.electronService.ipcRenderer.invoke('free-disk-space');
      if (free === null || free >= 5 * GB) return;
      await this.database.recordTelemetryEvent({
        eventType: 'computer.disk_low',
        category: 'failure',
        outcome: 'failed',
        failureCode: free < GB ? 'below_1_gb' : 'below_5_gb'
      });
    } catch (error) {
      // Usage reporting must never disturb the work with results
      console.warn('Could not record the daily report:', error);
    }
  }
}
