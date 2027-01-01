import { Component, ChangeDetectionStrategy, OnInit } from '@angular/core';
import { ElectronService } from './core/services';
import { TranslateService } from '@ngx-translate/core';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from './services/database.service';
import { IntelisResultSyncService } from './services/intelis-result-sync.service';
import { IntelisUsageSyncService } from './services/intelis-usage-sync.service';
import { ResultWebhookSyncService } from './services/result-webhook-sync.service';
import { HealthReportService } from './services/health-report.service';
import { BackgroundSyncService } from './services/background-sync.service';
import { RawDataProcessorService } from './services/raw-data-processor.service';

@Component({
  standalone: false,
  selector: 'app-root',
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class AppComponent implements OnInit {
  private sessionId: string | null = null;

  constructor(
    private readonly electronService: ElectronService,
    private readonly translate: TranslateService,
    private readonly databaseService: DatabaseService,
    private readonly intelisResultSync: IntelisResultSyncService,
    private readonly intelisUsageSync: IntelisUsageSyncService,
    private readonly resultWebhookSync: ResultWebhookSyncService,
    private readonly rawDataProcessor: RawDataProcessorService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly healthReport: HealthReportService
  ) {
    this.translate.setFallbackLang('en');

    if (electronService.isElectron) {
      this.initializeSession();
      this.intelisResultSync.start();
      this.intelisUsageSync.start();
      this.resultWebhookSync.start();
      this.backgroundSync.start();
      this.healthReport.start();
      this.rawDataProcessor.scheduleAutomaticCompaction();
      console.log('Run in electron');
    } else {
      console.log('Run in browser');
    }


    window.addEventListener('beforeunload', this.handleBeforeUnload.bind(this));
  }

  ngOnInit(): void {
    if (this.electronService.isElectron) {
      void this.databaseService.recordTelemetryEvent({
        eventType: 'application.started',
        category: 'usage',
        outcome: 'started'
      });
    }
  }

  initializeSession(): void {
    const storedSessionId = localStorage.getItem('sessionId');

    if (storedSessionId) {
      this.sessionId = storedSessionId;
    } else {
      this.sessionId = uuidv4();
      localStorage.setItem('sessionId', this.sessionId);
    }

    const startTime = this.getFormattedDateTime();
    localStorage.setItem(`${this.sessionId}_startTime`, startTime);
  }

  getFormattedDateTime(): string {
    const now = new Date();
    const year = String(now.getFullYear()).padStart(4, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  }

  handleBeforeUnload(event: Event): void {
    if (this.sessionId) {
      const closeTime = this.getFormattedDateTime();
      localStorage.setItem(`${this.sessionId}_closeTime`, closeTime);
    }
  }
}
