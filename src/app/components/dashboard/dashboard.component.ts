import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, from, merge, Subject, Subscription } from 'rxjs';
import { catchError, concatMap, startWith, throttleTime } from 'rxjs/operators';
import { formatDisplayDateTime } from '../../../../shared/date-display';
import { getIntelisResultDeliveryLimits, IntelisConnectionHealth } from '../../../../shared/intelis-connection';
import { formatInTimeZone } from '../../../../shared/time-zone';
import { BackgroundSyncService, MysqlState } from '../../services/background-sync.service';
import { ConnectionManagerService, connectionLabel, connectionTone, ConnectionState } from '../../services/connection-manager.service';
import { DatabaseService, ResultActivity, ResultCounts } from '../../services/database.service';
import { ElectronStoreService } from '../../services/electron-store.service';
import { InstrumentInterfaceService } from '../../services/instrument-interface.service';
import { IntelisConnectionService } from '../../services/intelis-connection.service';
import { LogBufferService } from '../../services/log-buffer.service';
import { WindowStateService } from '../../services/window-state.service';

type Period = '7 days' | '30 days' | '12 months';
type Status = 'synced' | 'waiting' | 'notSynced';

interface Row {
  name: string;
  instrument?: any;
  received: number;
  synced: number;
  waiting: number;
  notSynced: number;
  noResult: number;
  lastReceived: string | null;
  lastSynced: string | null;
}

/** Something the lab has to look at, and the page where it can be corrected. */
interface Problem {
  tone: 'bad' | 'wait';
  title: string;
  text: string;
  button: string;
  link: string;
  params?: Record<string, string>;
}

interface Bar {
  title: string;
  label: string;
  count: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MOST_TESTS = 5;

/** What needs attention, and how many results arrive. */
@Component({
  standalone: false,
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly periods: Period[] = ['7 days', '30 days', '12 months'];
  /** The period of the numbers on the page. */
  period: Period = '30 days';
  /** The period the user chose. Its numbers can still be on their way. */
  chosen: Period = '30 days';
  /** Zeros are shown only after a count, never for a count that failed. */
  counted: 'not yet' | 'yes' | 'failed' = 'not yet';
  rows: Row[] = [];
  totals = { received: 0, synced: 0, waiting: 0, notSynced: 0, noResult: 0 };
  bars: Bar[] = [];
  /** The number at the top of the chart. */
  top = 2;
  tests: { name: string; count: number }[] = [];
  lastReceived: string | null = null;
  controls = 0;
  readonly tone = connectionTone;
  readonly label = connectionLabel;
  private mysql: MysqlState = 'off';
  private intelisTakesResults = false;
  private intelisHealth: IntelisConnectionHealth | null = null;
  private instruments: any[] = [];
  private counts: ResultCounts[] = [];
  private dateResults = 0;
  private activity: ResultActivity = { groups: [], noResult: {}, waiting: { count: 0, oldest: null }, controls: 0 };
  private readonly periodChanged = new Subject<void>();
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly cdRef: ChangeDetectorRef,
    private readonly connectionManager: ConnectionManagerService,
    private readonly database: DatabaseService,
    private readonly instrumentInterface: InstrumentInterfaceService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly logBuffer: LogBufferService,
    private readonly store: ElectronStoreService,
    private readonly intelis: IntelisConnectionService,
    private readonly windowState: WindowStateService
  ) { }

  ngOnInit(): void {
    this.subscriptions.add(this.windowState.shown$.subscribe(() => this.draw()));
    this.subscriptions.add(this.connectionManager.getActiveInstruments().subscribe(instruments => {
      this.instruments = instruments;
      this.show();
    }));
    this.subscriptions.add(this.backgroundSync.mysql$.subscribe(state => {
      this.mysql = state;
      this.draw();
    }));
    // A connection can change without a change in the list above. It writes a log line.
    this.subscriptions.add(this.logBuffer.changes$.pipe(throttleTime(1000, undefined, { leading: false, trailing: true }))
      .subscribe(() => this.draw()));
    const saved = merge(this.instrumentInterface.resultSaved$, this.backgroundSync.resultsChanged$)
      .pipe(throttleTime(5000, undefined, { leading: true, trailing: true }), this.windowState.whenShown());
    this.subscriptions.add(merge(saved, this.periodChanged).pipe(startWith(null), concatMap(() => from(this.count()).pipe(
      // One failed read must not stop the reads after it
      catchError(error => {
        console.error('Could not count the results:', error);
        this.counted = 'failed';
        this.draw();
        return EMPTY;
      })
    ))).subscribe(() => this.show()));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  choose(period: Period): void {
    this.chosen = period;
    this.periodChanged.next();
  }

  stateOf(instrument: any): ConnectionState {
    return this.connectionManager.connectionState(instrument);
  }

  /** Read for each drawing of the page, because a connection can change at any time. */
  get problems(): Problem[] {
    const problems: Problem[] = this.instruments
      .map(instrument => ({ instrument, state: this.stateOf(instrument) }))
      .filter(({ state }) => connectionTone(state) === 'bad')
      .map(({ instrument, state }) => ({
        tone: 'bad',
        title: `${instrument.connectionParams.instrumentId}: ${connectionLabel(instrument, state)}`,
        text: 'This instrument cannot send results now.',
        button: 'Open Console',
        link: '/console',
        params: { instrument: instrument.connectionParams.instrumentId }
      }));
    if (this.mysql === 'disconnected') {
      problems.push({
        tone: 'bad',
        title: 'MySQL is not connected',
        text: 'New results are saved on this computer. The tool copies them to MySQL when it is connected again.',
        button: 'Open Settings', link: '/settings', params: { section: 'database' }
      });
    }
    if (this.intelisHealth === 'revoked' || this.intelisHealth === 'attention') {
      const revoked = this.intelisHealth === 'revoked';
      problems.push({
        tone: 'bad',
        title: revoked ? 'InteLIS does not accept this connection' : 'The connection to InteLIS has a problem',
        text: revoked
          ? 'Results are saved on this computer. Connect to InteLIS again in Settings.'
          : 'Results are saved on this computer. The tool sends them when InteLIS answers again.',
        button: 'Open Settings', link: '/settings', params: { section: 'lisapi' }
      });
    }
    if (this.counted !== 'yes') return problems;
    const notSynced = this.counts.reduce((total, item) => total + item.notSynced, 0);
    if (notSynced > 0) {
      problems.push({
        tone: 'bad',
        title: `${this.results(notSynced)} could not sync to the LIS`,
        // Re-sync Selected works through MySQL
        text: this.mysql === 'off'
          ? 'The test results are unchanged. The Results page shows them.'
          : 'On the Results page, select them and press Re-sync Selected.',
        button: 'Open Results', link: '/results', params: { sync: 'notSynced' }
      });
    }
    if (this.dateResults > 0) {
      problems.push({
        tone: 'wait',
        title: this.dateResults === 1 ? '1 result is a date, not a test result' : `${this.results(this.dateResults)} are dates, not test results`,
        text: 'An older version of the tool saved the time of the run by mistake. Check the LIS too.',
        button: 'Open Results', link: '/results', params: { sync: 'dateResult' }
      });
    }
    const { count, oldest } = this.activity.waiting;
    if (!this.hasLis) {
      problems.push({
        tone: 'wait',
        title: 'No LIS connection is set up',
        text: 'Results are saved on this computer only.',
        button: 'Open Settings', link: '/settings', params: { section: 'lisapi' }
      });
    } else if (count > 0) {
      problems.push({
        tone: 'wait',
        title: `The LIS does not have ${this.results(count)} from more than one day ago`,
        text: `The oldest arrived on ${this.date(oldest)}. Check that the LIS takes results from this tool.`,
        button: 'Open Results', link: '/results', params: { sync: 'overdue' }
      });
    }
    return problems;
  }

  private get hasLis(): boolean {
    return this.mysql !== 'off' || this.intelisTakesResults;
  }

  private results(count: number): string {
    return count === 1 ? '1 result' : `${count.toLocaleString('en-US')} results`;
  }

  private date(value: string | null, format: unknown = this.store.get('commonConfig')?.dateFormat): string {
    return formatDisplayDateTime(value, format).split(' ')[0];
  }

  /** The days of the period, or its months, with the oldest first. */
  private dates(period: Period): string[] {
    const today = this.dayBefore(0);
    if (period === '12 months') {
      const [year, month] = today.split('-').map(Number);
      return Array.from({ length: 12 }, (_, index) =>
        new Date(Date.UTC(year, month - 12 + index, 1)).toISOString().slice(0, 7));
    }
    const length = period === '7 days' ? 7 : 30;
    // Whole days in UTC, so a change of the clock cannot repeat or leave out a day
    return Array.from({ length }, (_, index) =>
      new Date(Date.parse(today) - (length - 1 - index) * DAY_MS).toISOString().slice(0, 10));
  }

  /** The day after a day, or the month after a month. */
  private after(date: string): string {
    const [year, month, day] = date.split('-').map(Number);
    return day
      ? new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)
      : new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  }

  /** The day in the time zone that the tool writes with a result. */
  private dayBefore(days: number): string {
    return this.timeBefore(days).slice(0, 10);
  }

  private timeBefore(days: number): string {
    return formatInTimeZone(new Date(Date.now() - days * DAY_MS), this.store.get('commonConfig')?.timeZone);
  }

  private async count(): Promise<void> {
    const connection = await this.intelis.load();
    this.intelisTakesResults = getIntelisResultDeliveryLimits(connection.data?.connection) !== null;
    this.intelisHealth = connection.data?.configured ? connection.data.health ?? null : null;
    const period = this.chosen;
    const dates = this.dates(period);
    const perMonth = period === '12 months';
    const [counts, activity, dateResults] = await Promise.all([
      this.database.countResultsByInstrument(),
      this.database.readResultActivity(dates[0], this.after(dates[dates.length - 1]), perMonth, this.timeBefore(1)),
      this.database.countDateResults()
    ]);
    this.counts = counts;
    this.dateResults = dateResults.count;
    this.activity = activity;
    this.controls = activity.controls;
    this.counted = 'yes';
    this.period = period;

    const perDate = this.sumBy(group => group.date);
    this.bars = dates.map(date => {
      const name = perMonth ? this.date(`${date}-01`, 'DD-MMM-YYYY').slice(3) : this.date(date);
      return { title: name, label: perMonth ? name.slice(0, 3) : this.date(date, 'DD-MMM-YYYY').slice(0, 6), count: perDate.get(date) ?? 0 };
    });
    this.top = this.roundUp(Math.max(...this.bars.map(bar => bar.count)));

    const perTest = [...this.sumBy(group => group.test || 'No test type')].map(([name, count]) => ({ name, count }))
      .sort((one, other) => other.count - one.count || one.name.localeCompare(other.name));
    // One more test is shown by its name, because its line is needed anyway
    const shown = perTest.length === MOST_TESTS + 1 ? perTest.length : MOST_TESTS;
    const others = perTest.slice(shown);
    this.tests = perTest.slice(0, shown);
    if (others.length > 0) {
      this.tests.push({ name: `${others.length} other test types`, count: others.reduce((total, test) => total + test.count, 0) });
    }
  }

  private sumBy(key: (group: ResultActivity['groups'][number]) => string): Map<string, number> {
    const sums = new Map<string, number>();
    for (const group of this.activity.groups) sums.set(key(group), (sums.get(key(group)) ?? 0) + group.count);
    return sums;
  }

  /** The next even number that is easy to read, such as 20, 40 or 100. */
  private roundUp(count: number): number {
    const size = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, count))));
    return [2, 4, 6, 8, 10, 20].map(step => step * size).find(step => step >= count);
  }

  private draw(): void {
    if (this.windowState.shown) this.cdRef.detectChanges();
  }

  /** The instruments in Settings first, then the ones that only have results. */
  private show(): void {
    const known = this.instruments.map(instrument => instrument.connectionParams.instrumentId);
    const row = (name: string, instrument?: any): Row => {
      const groups = this.activity.groups.filter(group => group.name === name);
      const stored = this.counts.find(item => item.name === name);
      const sum = (status?: Status) => groups.reduce((total, group) =>
        !status || group.status === status ? total + group.count : total, 0);
      return {
        name, instrument, received: sum(), synced: sum('synced'), waiting: sum('waiting'), notSynced: sum('notSynced'),
        noResult: this.activity.noResult[name] ?? 0,
        lastReceived: stored?.lastReceived ?? null,
        lastSynced: stored?.lastSynced ?? null
      };
    };
    this.rows = [
      ...this.instruments.map((instrument, index) => row(known[index], instrument)),
      ...this.counts.filter(item => !known.includes(item.name)).map(item => row(item.name))
    ];
    const total = (field: keyof DashboardComponent['totals']) => this.rows.reduce((sum, item) => sum + item[field], 0);
    this.totals = {
      received: total('received'), synced: total('synced'), waiting: total('waiting'),
      notSynced: total('notSynced'), noResult: total('noResult')
    };
    this.lastReceived = this.counts.reduce<ResultCounts | null>((latest, item) =>
      latest && latest.newestId > item.newestId ? latest : item, null)?.lastReceived ?? null;
    this.draw();
  }
}
