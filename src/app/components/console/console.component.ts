import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, merge, Subscription } from 'rxjs';
import { catchError, debounceTime, startWith, switchMap, throttleTime } from 'rxjs/operators';
import { analyzerTypeLabel, CONNECTION_MODE, protocolLabel } from '../../constants/domain.constants';
import { BackgroundSyncService } from '../../services/background-sync.service';
import { ConnectionManagerService, ConnectionState } from '../../services/connection-manager.service';
import { InstrumentInterfaceService } from '../../services/instrument-interface.service';
import { LogBufferService } from '../../services/log-buffer.service';
import { TcpConnectionService } from '../../services/tcp-connection.service';
import { UtilitiesService } from '../../services/utilities.service';

/** The instruments, the state of their connections and their live logs. */
@Component({
  standalone: false,
  selector: 'app-console',
  templateUrl: './console.component.html',
  styleUrls: ['./console.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsoleComponent implements OnInit, OnDestroy {
  /** The instrument the operator chose, kept while other pages are open. */
  private static chosenId: string | null = null;

  instruments: any[] = [];
  selected: any = null;
  latestResult: { order_id: string; results: string; test_unit: string } | null = null;
  lastReceived = '';
  lastSynced = '';
  private readonly subscriptions = new Subscription();
  private readonly visibilityChangeHandler = () => {
    if (document.visibilityState === 'visible') this.verifyConnections();
  };

  constructor(
    private readonly cdRef: ChangeDetectorRef,
    private readonly connectionManager: ConnectionManagerService,
    private readonly tcpService: TcpConnectionService,
    private readonly instrumentInterface: InstrumentInterfaceService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly logBuffer: LogBufferService,
    private readonly utilitiesService: UtilitiesService,
    private readonly router: Router
  ) { }

  ngOnInit(): void {
    document.addEventListener('visibilitychange', this.visibilityChangeHandler);

    this.subscriptions.add(this.connectionManager.getActiveInstruments().subscribe(instruments => {
      this.instruments = instruments;
      this.selected = this.instrumentToShow();
      this.reconnectAfterSettings();
      this.cdRef.detectChanges();
    }));

    // A server starts to listen, or an instrument leaves, without a change in
    // the list above. Both write a log line.
    this.subscriptions.add(this.logBuffer.changes$.pipe(throttleTime(250, undefined, { leading: false, trailing: true }))
      .subscribe(() => this.cdRef.detectChanges()));

    this.subscriptions.add(merge(this.instrumentInterface.resultSaved$, this.backgroundSync.resultsChanged$)
      .pipe(debounceTime(250), startWith(null), switchMap(() => this.utilitiesService.fetchLastSyncTimes().pipe(
        // One failed read must not stop the reads after it
        catchError(error => {
          console.error('Could not read the last sync times:', error);
          return EMPTY;
        })
      )))
      .subscribe(times => {
        this.latestResult = times.latestResult;
        this.lastReceived = this.utilitiesService.humanReadableDateTime(times.lastResultReceived);
        this.lastSynced = this.utilitiesService.humanReadableDateTime(times.lastLimsSync);
        this.cdRef.detectChanges();
      }));
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
    this.subscriptions.unsubscribe();
  }

  select(instrument: any): void {
    ConsoleComponent.chosenId = instrument.connectionParams.instrumentId;
    this.selected = instrument;
    this.connectionManager.refreshConnectionStatus(instrument);
  }

  state(instrument: any): ConnectionState {
    return this.connectionManager.connectionState(instrument);
  }

  tone(state: ConnectionState): 'ok' | 'wait' | 'bad' {
    if (state === 'connected' || state === 'receiving') return 'ok';
    return state === 'waiting' || state === 'starting' ? 'wait' : 'bad';
  }

  stateLabel(instrument: any, state: ConnectionState): string {
    switch (state) {
      case 'connected': return 'Connected';
      case 'receiving': return 'Receiving data';
      case 'waiting': return 'Waiting for the instrument';
      case 'starting': return this.isServer(instrument) ? 'Starting' : 'Connecting';
      case 'failing': return this.isServer(instrument) ? 'Cannot start' : 'Cannot connect';
      default: return 'Not connected';
    }
  }

  isServer(instrument: any): boolean {
    return instrument.connectionParams.connectionMode === CONNECTION_MODE.SERVER;
  }

  /** `any`: the tool listens on every address. `local`: only programs on this computer reach it. */
  addressKind(host: string): 'any' | 'local' | 'network' {
    if (!host || host === '0.0.0.0' || host === '::') return 'any';
    return host === 'localhost' || host === '::1' || host.startsWith('127.') ? 'local' : 'network';
  }

  facts(instrument: any, state: ConnectionState): string[] {
    const params = instrument.connectionParams;
    const facts = [
      analyzerTypeLabel(params.machineType),
      protocolLabel(params.connectionProtocol),
      this.isServer(instrument) ? 'TCP Server' : 'TCP Client',
      `${params.host}:${params.port}`
    ];
    if (this.tone(state) === 'ok' && instrument.lastConnectTime) {
      facts.push(`connected since ${this.utilitiesService.humanReadableDateTime(instrument.lastConnectTime)}`);
    } else if (instrument.lastDisconnectTime) {
      facts.push(`last connected until ${this.utilitiesService.humanReadableDateTime(instrument.lastDisconnectTime)}`);
    }
    return facts.filter(Boolean);
  }

  connect(instrument: any): void {
    this.connectionManager.reconnect(instrument);
  }

  disconnect(instrument: any): void {
    this.connectionManager.disconnect(instrument);
  }

  stop(instrument: any): void {
    this.connectionManager.cancelConnection(instrument);
  }

  /** Closes this connection, waits for the port to be released, and opens it again. */
  restart(instrument: any): void {
    this.connectionManager.forceRestartConnection(instrument);
  }

  private instrumentToShow(): any {
    return this.instruments.find(instrument => instrument.connectionParams.instrumentId === ConsoleComponent.chosenId)
      ?? this.instruments.find(instrument => instrument === this.selected && instrument.isConnected)
      ?? this.instruments.find(instrument => instrument.isConnected)
      ?? this.instruments.find(instrument => instrument === this.selected)
      ?? this.instruments[0]
      ?? null;
  }

  private verifyConnections(): void {
    this.instruments.forEach(instrument => {
      if (instrument.isConnected && !this.tcpService.verifyConnection(instrument.connectionParams)) {
        this.connectionManager.refreshConnectionStatus(instrument);
      }
    });
    this.cdRef.detectChanges();
  }

  /** Saving Settings disconnects the instruments and opens the console with this mark. */
  private reconnectAfterSettings(): void {
    const marked = this.router.getCurrentNavigation()?.extras?.state?.returnFromSettings
      || localStorage.getItem('returnFromSettings') === 'true'
      || sessionStorage.getItem('returnFromSettings') === 'true'
      || (window as any).returnFromSettings === true;
    localStorage.removeItem('returnFromSettings');
    sessionStorage.removeItem('returnFromSettings');
    (window as any).returnFromSettings = false;
    if (marked) {
      // Not cancelled when the page closes: the instruments must connect again
      setTimeout(() => this.connectionManager.reconnectAllAutoConnectInstruments(), 1000);
    }
  }
}
