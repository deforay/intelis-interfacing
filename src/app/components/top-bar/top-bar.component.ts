import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter, throttleTime } from 'rxjs/operators';
import { BackgroundSyncService, MysqlState } from '../../services/background-sync.service';
import { ConnectionManagerService } from '../../services/connection-manager.service';
import { ElectronStoreService } from '../../services/electron-store.service';
import { LogBufferService, LogView } from '../../services/log-buffer.service';
import { UpdateCheckService } from '../../services/update-check.service';

/** The menu and the state of the tool, above every page after sign-in. */
@Component({
  standalone: false,
  selector: 'app-top-bar',
  templateUrl: './top-bar.component.html',
  styleUrls: ['./top-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TopBarComponent implements OnInit, OnDestroy {
  /** The longest a restart for an installed update waits for analyzers that are sending. */
  private static readonly MAX_RESTART_WAIT_SECONDS = 120;

  readonly pages = [
    { path: '/console', label: 'Console' },
    { path: '/results', label: 'Results' },
    { path: '/raw-data', label: 'Raw Data' },
    { path: '/dashboard', label: 'Dashboard' },
    { path: '/settings', label: 'Settings' }
  ];
  readonly systemLogId = LogBufferService.SYSTEM_LOG_ID;

  /** False on the sign-in page. */
  signedIn = false;
  labName = '';
  appVersion = '';
  mysql: MysqlState = 'off';
  systemLogsOpen = false;

  /** The newer release to mention, or null when there is nothing to say. */
  availableUpdate: { version: string } | null = null;
  /** A version installed under the running one, which a restart takes up. */
  installedUpdate: { version: string } | null = null;
  /** True once the operator chose Later. The version text still says it. */
  installedUpdateDeferred = false;
  restartingForUpdate = false;
  /** Instruments the restart is waiting for. */
  restartWaitingFor: string[] = [];
  /** True while results that arrived are still being saved. */
  restartWaitingForSaves = false;
  private restartWaitTimer: ReturnType<typeof setInterval> | null = null;
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly router: Router,
    private readonly store: ElectronStoreService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly logBuffer: LogBufferService,
    private readonly connectionManager: ConnectionManagerService,
    private readonly updateCheck: UpdateCheckService,
    private readonly snackBar: MatSnackBar,
    private readonly cdRef: ChangeDetectorRef
  ) { }

  ngOnInit(): void {
    this.showPage(this.router.url);
    this.subscriptions.add(this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => this.showPage(event.urlAfterRedirects)));
    this.subscriptions.add(this.store.electronStoreObservable().subscribe(settings => {
      this.labName = settings?.commonConfig?.labName ?? '';
      this.appVersion = settings?.appVersion ?? '';
      this.cdRef.detectChanges();
    }));
    this.subscriptions.add(this.backgroundSync.mysql$.subscribe(state => {
      this.mysql = state;
      this.cdRef.detectChanges();
    }));
    this.subscriptions.add(this.logBuffer.changes$
      .pipe(filter(id => id === this.systemLogId), throttleTime(250, undefined, { leading: true, trailing: true }))
      .subscribe(() => {
        if (this.systemLogsOpen) this.logBuffer.unseenAlerts = 0;
        this.cdRef.detectChanges();
      }));
    this.subscriptions.add(this.updateCheck.availableUpdate().subscribe(update => {
      this.availableUpdate = update;
      this.cdRef.detectChanges();
    }));
    this.subscriptions.add(this.updateCheck.installedUpdate().subscribe(update => {
      this.installedUpdate = update;
      this.cdRef.detectChanges();
    }));
    this.updateCheck.start();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.stopRestartWait();
  }

  get systemLog(): LogView {
    return this.logBuffer.view(this.systemLogId);
  }

  get systemAlerts(): number {
    return this.logBuffer.unseenAlerts;
  }

  toggleSystemLogs(): void {
    this.systemLogsOpen = !this.systemLogsOpen;
    this.logBuffer.unseenAlerts = 0;
  }

  /** Escape closes the logs wherever focus is. */
  @HostListener('document:keydown.escape')
  closeSystemLogs(): void {
    this.systemLogsOpen = false;
  }

  dismissUpdate(): void {
    if (this.availableUpdate) {
      this.updateCheck.dismiss(this.availableUpdate.version);
    }
  }

  openReleasesPage(): void {
    void this.updateCheck.openReleasesPage();
  }

  /**
   * Restarts into the installed version once no instrument is sending and
   * everything received is saved, so no transmission or result is cut off.
   * The wait is capped, as it is for the database restart, because a
   * connection stuck mid-transmission would hold it forever.
   */
  restartForInstalledUpdate(): void {
    if (this.restartingForUpdate) return;
    this.restartingForUpdate = true;
    let waitedSeconds = 0;
    const tryRestart = () => {
      this.restartWaitingFor = this.connectionManager.instrumentsReceiving();
      this.restartWaitingForSaves = this.restartWaitingFor.length === 0 && this.connectionManager.hasUnsavedData();
      const busy = this.restartWaitingFor.length > 0 || this.restartWaitingForSaves;
      if (!busy || waitedSeconds >= TopBarComponent.MAX_RESTART_WAIT_SECONDS) {
        this.stopRestartWait();
        this.updateCheck.restart().catch(err => {
          console.error('Could not restart to finish the update:', err);
          this.restartingForUpdate = false;
          this.cdRef.detectChanges();
        });
      }
      waitedSeconds++;
      this.cdRef.detectChanges();
    };
    tryRestart();
    if (this.restartingForUpdate && !this.restartWaitTimer && (this.restartWaitingFor.length > 0 || this.restartWaitingForSaves)) {
      this.restartWaitTimer = setInterval(tryRestart, 1000);
    }
  }

  private stopRestartWait(): void {
    if (this.restartWaitTimer) {
      clearInterval(this.restartWaitTimer);
      this.restartWaitTimer = null;
    }
  }

  private showPage(url: string): void {
    const page = url.split('?')[0];
    this.signedIn = page !== '/' && page !== '/home';
    this.systemLogsOpen = false;
    // A question of the page before, such as Discard Changes, ends with it
    this.snackBar.dismiss();
    this.cdRef.detectChanges();
  }
}
