import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, merge, Subscription } from 'rxjs';
import { catchError, debounceTime, startWith, switchMap, throttleTime } from 'rxjs/operators';
import { analyzerTypeLabel, CONNECTION_MODE, protocolLabel } from '../../constants/domain.constants';
import { BackgroundSyncService } from '../../services/background-sync.service';
import { ConnectionManagerService, ConnectionState, connectionLabel, connectionTone } from '../../services/connection-manager.service';
import { InstrumentInterfaceService } from '../../services/instrument-interface.service';
import { LogBufferService } from '../../services/log-buffer.service';
import { TcpConnectionService } from '../../services/tcp-connection.service';
import { UtilitiesService } from '../../services/utilities.service';
import { WindowStateService } from '../../services/window-state.service';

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
  /**
   * The last failed try when the user pressed Try Again Now, for each
   * instrument. A different one ends the try, also after a clock change.
   */
  private readonly failedBefore = new Map<string, number>();
  private tryTimer: ReturnType<typeof setInterval> | null = null;
  private pulseTimer: ReturnType<typeof setInterval> | null = null;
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
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly host: ElementRef<HTMLElement>,
    private readonly zone: NgZone,
    private readonly windowState: WindowStateService
  ) { }

  ngOnInit(): void {
    this.pulse();
    this.subscriptions.add(this.windowState.shown$.subscribe(() => this.draw()));
    document.addEventListener('visibilitychange', this.visibilityChangeHandler);
    // The Dashboard links to one instrument: ?instrument=<name>
    ConsoleComponent.chosenId = this.route.snapshot.queryParamMap.get('instrument') ?? ConsoleComponent.chosenId;

    this.subscriptions.add(this.connectionManager.getActiveInstruments().subscribe(instruments => {
      this.instruments = instruments;
      this.selected = this.instrumentToShow();
      this.reconnectAfterSettings();
      this.draw();
    }));

    // A server starts to listen, or an instrument leaves, without a change in
    // the list above. Both write a log line.
    this.subscriptions.add(this.logBuffer.changes$.pipe(throttleTime(250, undefined, { leading: false, trailing: true }))
      .subscribe(() => this.draw()));

    this.subscriptions.add(merge(this.instrumentInterface.resultSaved$, this.backgroundSync.resultsChanged$)
      .pipe(debounceTime(250), this.windowState.whenShown(), startWith(null), switchMap(() => this.utilitiesService.fetchLastSyncTimes().pipe(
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
        this.draw();
      }));
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
    this.subscriptions.unsubscribe();
    clearInterval(this.tryTimer);
    clearInterval(this.pulseTimer);
  }

  select(instrument: any): void {
    ConsoleComponent.chosenId = instrument.connectionParams.instrumentId;
    this.selected = instrument;
    this.connectionManager.refreshConnectionStatus(instrument);
  }

  state(instrument: any): ConnectionState {
    return this.connectionManager.connectionState(instrument);
  }

  readonly tone = connectionTone;

  readonly stateLabel = connectionLabel;

  /** Why this computer cannot open the port of a server. */
  portProblem(instrument: any): 'address' | 'used' | 'other' {
    const code = this.tcpService.connectionError(instrument.connectionParams);
    if (code === 'EADDRNOTAVAIL') return 'address';
    return code === 'EADDRINUSE' ? 'used' : 'other';
  }

  isServer(instrument: any): boolean {
    return instrument.connectionParams.connectionMode === CONNECTION_MODE.SERVER;
  }

  /** `any`: the tool listens on every address. `local`: only programs on this computer reach it. */
  addressKind(host: string): 'any' | 'local' | 'network' {
    if (!host || host === '0.0.0.0' || host === '::') return 'any';
    return host === 'localhost' || host === '::1' || host.startsWith('127.') ? 'local' : 'network';
  }

  facts(instrument: any): string[] {
    const params = instrument.connectionParams;
    return [
      analyzerTypeLabel(params.machineType),
      protocolLabel(params.connectionProtocol),
      this.isServer(instrument) ? 'TCP Server' : 'TCP Client',
      `${params.host}:${params.port}`
    ].filter(Boolean);
  }

  icon(state: ConnectionState): string {
    switch (state) {
      case 'connected': return 'ph-check-circle';
      case 'receiving': return 'ph-download-simple';
      case 'waiting': return 'ph-clock';
      case 'starting': return 'ph-circle-notch';
      case 'failing': return 'ph-warning-circle';
      default: return 'ph-plugs';
    }
  }

  nextLine(state: ConnectionState): string {
    return state === 'connected' || state === 'receiving'
      ? 'The instrument is connected. Its next message shows here.'
      : 'Messages from the instrument show here when it connects.';
  }

  connectedSince(instrument: any): string {
    return this.utilitiesService.humanReadableDateTime(instrument.lastConnectTime);
  }

  disconnectedAt(instrument: any): string {
    return this.utilitiesService.humanReadableDateTime(instrument.lastDisconnectTime);
  }

  connect(instrument: any): void {
    this.connectionManager.reconnect(instrument);
  }

  /** A second failure of the same kind writes no log line, so the page looks for the end of the try. */
  tryAgain(instrument: any): void {
    const params = instrument.connectionParams;
    this.failedBefore.set(params.instrumentId, this.tcpService.lastFailedTry(params));
    this.connect(instrument);
    clearInterval(this.tryTimer);
    this.tryTimer = setInterval(() => {
      if (!this.instruments.some(item => this.isTrying(item))) clearInterval(this.tryTimer);
      this.draw();
    }, 250);
  }

  isTrying(instrument: any): boolean {
    const before = this.failedBefore.get(instrument.connectionParams.instrumentId);
    return before !== undefined && this.connectionManager.connectionState(instrument) === 'failing'
      && this.tcpService.lastFailedTry(instrument.connectionParams) === before;
  }

  /** The time of the last try that failed, once the user asked for one. */
  failedAgainAt(instrument: any): string {
    if (!this.failedBefore.has(instrument.connectionParams.instrumentId) || this.isTrying(instrument)) return '';
    const at = this.tcpService.lastFailedTry(instrument.connectionParams);
    return at ? this.utilitiesService.humanReadableDateTime(new Date(at)).split(' ').pop() : '';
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

  /**
   * Dims the icon of a waiting instrument and lights it again. An instrument
   * can wait for hours, and a CSS animation draws the page all that time: 4 to
   * 20 % of a processor without a graphics card, against about 1 % for this.
   */
  private pulse(): void {
    this.zone.runOutsideAngular(() => {
      this.pulseTimer = setInterval(() => {
        if (this.windowState.shown) this.host.nativeElement.classList.toggle('dim');
      }, 1200);
    });
  }

  private draw(): void {
    if (this.windowState.shown) this.cdRef.detectChanges();
  }

  private verifyConnections(): void {
    this.instruments.forEach(instrument => {
      if (instrument.isConnected && !this.tcpService.verifyConnection(instrument.connectionParams)) {
        this.connectionManager.refreshConnectionStatus(instrument);
      }
    });
    this.draw();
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
