import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { from, EMPTY, merge, Subscription } from 'rxjs';
import { catchError, startWith, switchMap, throttleTime } from 'rxjs/operators';
import { BackgroundSyncService } from '../../services/background-sync.service';
import { ConnectionManagerService, connectionLabel, connectionTone, ConnectionState } from '../../services/connection-manager.service';
import { DatabaseService, ResultCounts } from '../../services/database.service';
import { InstrumentInterfaceService } from '../../services/instrument-interface.service';
import { LogBufferService } from '../../services/log-buffer.service';

type Row = ResultCounts & { instrument?: any };

/** How many results each instrument sent, and what the LIS has. */
@Component({
  standalone: false,
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardComponent implements OnInit, OnDestroy {
  rows: Row[] = [];
  /** Zeros are shown only after a count, never for a count that failed. */
  counted: 'not yet' | 'yes' | 'failed' = 'not yet';
  totals = { received: 0, synced: 0, waiting: 0, notSynced: 0 };
  readonly tone = connectionTone;
  readonly label = connectionLabel;
  private instruments: any[] = [];
  private counts: ResultCounts[] = [];
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly cdRef: ChangeDetectorRef,
    private readonly connectionManager: ConnectionManagerService,
    private readonly database: DatabaseService,
    private readonly instrumentInterface: InstrumentInterfaceService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly logBuffer: LogBufferService
  ) { }

  ngOnInit(): void {
    this.subscriptions.add(this.connectionManager.getActiveInstruments().subscribe(instruments => {
      this.instruments = instruments;
      this.show();
    }));
    // A connection can change without a change in the list above. It writes a log line.
    this.subscriptions.add(this.logBuffer.changes$.pipe(throttleTime(1000, undefined, { leading: false, trailing: true }))
      .subscribe(() => this.cdRef.detectChanges()));
    this.subscriptions.add(merge(this.instrumentInterface.resultSaved$, this.backgroundSync.resultsChanged$)
      .pipe(throttleTime(1000, undefined, { leading: true, trailing: true }), startWith(null), switchMap(() => from(this.database.countResultsByInstrument()).pipe(
        // One failed read must not stop the reads after it
        catchError(error => {
          console.error('Could not count the results:', error);
          this.counted = 'failed';
          this.cdRef.detectChanges();
          return EMPTY;
        })
      )))
      .subscribe(counts => {
        this.counts = counts;
        this.counted = 'yes';
        this.show();
      }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  stateOf(instrument: any): ConnectionState {
    return this.connectionManager.connectionState(instrument);
  }

  /** The instruments in Settings first, then the ones that only have results. */
  private show(): void {
    const known = new Set(this.instruments.map(instrument => instrument.connectionParams.instrumentId));
    this.rows = [
      ...this.instruments.map(instrument => {
        const name = instrument.connectionParams.instrumentId;
        const counts = this.counts.find(item => item.name === name)
          ?? { name, received: 0, synced: 0, waiting: 0, notSynced: 0, lastReceived: null, lastSynced: null };
        return { ...counts, instrument };
      }),
      ...this.counts.filter(item => !known.has(item.name))
    ];
    const sum = (field: 'received' | 'synced' | 'waiting' | 'notSynced') => this.rows.reduce((total, row) => total + row[field], 0);
    this.totals = { received: sum('received'), synced: sum('synced'), waiting: sum('waiting'), notSynced: sum('notSynced') };
    this.cdRef.detectChanges();
  }
}
