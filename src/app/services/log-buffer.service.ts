import { Injectable, OnDestroy } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { ConnectionManagerService } from './connection-manager.service';
import { LogDisplayService, LogEntry } from './log-display.service';
import { UtilitiesService } from './utilities.service';

export type LogLevelFilter = LogEntry['type'] | 'all';

export interface LogView {
  /** The user emptied it. The page can then say why no line shows. */
  cleared?: boolean;
  /** Newest first. */
  logs: LogEntry[];
  /** The lines the filter lets through. Without a filter, the same array as `logs`. */
  shown: LogEntry[];
  searchText: string;
  level: LogLevelFilter;
}

/**
 * Keeps the latest log lines of each instrument while the app runs, whichever
 * page is open. The console shows them.
 */
@Injectable({ providedIn: 'root' })
export class LogBufferService implements OnDestroy {
  static readonly SYSTEM_LOG_ID = '__system__';
  static readonly MAX_ENTRIES = 1000;

  static readonly LEVELS: ReadonlyArray<{ value: LogLevelFilter; label: string }> = [
    { value: 'all', label: 'All logs' },
    { value: 'error', label: 'Errors' },
    { value: 'warn', label: 'Warnings' },
    { value: 'success', label: 'Success' },
    { value: 'info', label: 'Info' },
    { value: 'verbose', label: 'Verbose' }
  ];

  private readonly views = new Map<string, LogView>();
  private readonly loaded = new Set<string>();
  private readonly changes = new Subject<string>();
  private readonly subscriptions = new Subscription();

  /** The ID of each log that changed. */
  readonly changes$ = this.changes.asObservable();
  /** Warnings and errors since the System Logs were last open. */
  unseenAlerts = 0;

  constructor(
    logDisplayService: LogDisplayService,
    connectionManager: ConnectionManagerService,
    private readonly utilitiesService: UtilitiesService
  ) {
    this.subscriptions.add(logDisplayService.log$.subscribe(entry => this.add(entry)));
    this.subscriptions.add(connectionManager.getActiveInstruments().subscribe(instruments =>
      instruments.forEach(instrument => this.loadStored(instrument.connectionParams.instrumentId))
    ));
    this.loadStored(LogBufferService.SYSTEM_LOG_ID);
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  view(id: string): LogView {
    let view = this.views.get(id);
    if (!view) {
      const logs: LogEntry[] = [];
      view = { logs, shown: logs, searchText: '', level: 'all' };
      this.views.set(id, view);
    }
    return view;
  }

  setFilter(id: string, filter: { searchText?: string; level?: LogLevelFilter }): void {
    this.applyFilter(id, Object.assign(this.view(id), filter));
  }

  /** The shown lines as text, newest first. */
  text(id: string): string {
    return this.view(id).shown
      .map(entry => `[${LogBufferService.timestamp(entry.timestamp)}] [${entry.type}] ${entry.message}`)
      .join('\n');
  }

  private static timestamp(value: Date): string {
    const pad = (part: number, length = 2) => String(part).padStart(length, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} `
      + `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}.${pad(value.getMilliseconds(), 3)}`;
  }

  private add(entry: LogEntry): void {
    const isSystem = entry.category === 'system' || entry.category === 'database' || entry.category === 'migration';
    const id = isSystem || !entry.instrumentId ? LogBufferService.SYSTEM_LOG_ID : entry.instrumentId;
    const view = this.view(id);
    const filtered = view.shown !== view.logs;
    view.logs.unshift(entry);
    const dropped = view.logs.length > LogBufferService.MAX_ENTRIES ? view.logs.pop() : null;
    if (filtered) {
      if (LogBufferService.matches(entry, view)) view.shown.unshift(entry);
      if (dropped && view.shown.at(-1) === dropped) view.shown.pop();
    }
    if (id === LogBufferService.SYSTEM_LOG_ID && (entry.type === 'error' || entry.type === 'warn')) {
      this.unseenAlerts++;
    }
    this.changes.next(id);
  }

  private static matches(entry: LogEntry, view: LogView): boolean {
    const search = view.searchText.trim().toLowerCase();
    return (view.level === 'all' || entry.type === view.level)
      && (!search || entry.message.toLowerCase().includes(search));
  }

  private applyFilter(id: string, view: LogView): void {
    view.shown = view.level === 'all' && !view.searchText.trim()
      ? view.logs
      : view.logs.filter(entry => LogBufferService.matches(entry, view));
    this.changes.next(id);
  }

  /** Empties one view, or all. The stored log is unchanged. */
  clear(id?: string | null): void {
    (id ? [id] : [...this.views.keys()]).forEach(key => {
      const view = this.view(key);
      view.logs = [];
      view.cleared = true;
      this.applyFilter(key, view);
    });
  }

  /** Adds the lines stored by earlier runs below those of this run. */
  private loadStored(id: string): void {
    if (this.loaded.has(id)) return;
    this.loaded.add(id);
    const stored = id === LogBufferService.SYSTEM_LOG_ID
      ? this.utilitiesService.fetchRecentSystemLogs()
      : this.utilitiesService.fetchRecentLogs(id);
    stored.subscribe((oldestFirst: LogEntry[]) => {
      const view = this.view(id);
      // The lines of this run are stored too. They are already in the list.
      const firstOfThisRun = view.logs.at(-1)?.timestamp.getTime() ?? Infinity;
      const earlier = oldestFirst.filter(entry => !(entry.timestamp.getTime() >= firstOfThisRun)).reverse();
      view.logs = [...view.logs, ...earlier].slice(0, LogBufferService.MAX_ENTRIES);
      this.applyFilter(id, view);
    });
  }
}
