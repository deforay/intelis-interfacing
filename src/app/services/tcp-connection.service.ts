import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { ElectronService } from '../core/services';
import { ConnectionParams } from '../interfaces/connection-params.interface';
import { InstrumentConnectionStack } from '../interfaces/instrument-connections.interface';
import { UtilitiesService } from './utilities.service';
import { DatabaseService } from './database.service';

interface ConnectionHealth {
  lastDataReceived: Date;
  bytesReceived: number;
  bytesSent: number;
  reconnectCount: number;
  lastDataSent: Date;
}

@Injectable({
  providedIn: 'root'
})
export class TcpConnectionService implements OnDestroy {
  private static readonly OUTAGE_LOG_REMINDER_INTERVAL_MS = 15 * 60 * 1000;

  public connectionParams: ConnectionParams = null;
  protected handleTCPCallback: (connectionIdentifierKey: string, data: any) => void;
  public socketClient = null; // Restored from old code
  public server = null;
  public net = null;

  protected clientConnectionOptions: any = null;

  public connectionStack: Map<string, InstrumentConnectionStack> = new Map();
  private readonly connectionHealth: Map<string, ConnectionHealth> = new Map();
  /** The last failed try of each connection that fails now. */
  private readonly activeConnectionOutages = new Map<string, { code: string; at: number }>();
  private readonly lastConnectionOutageLogAt = new Map<string, number>();

  public connectionTimeout = 300000; // 5 minutes in milliseconds

  constructor(
    public electronService: ElectronService,
    public utilitiesService: UtilitiesService,
    private readonly databaseService: DatabaseService
  ) {
    this.net = this.electronService.net;
  }

  ngOnDestroy() {
    // Disconnect all active connections
    this.connectionStack.forEach((connection, key) => {
      const connectionParams = this.parseConnectionKey(key);
      if (connectionParams) {
        this.disconnect(connectionParams, { logStopped: false });
      }
    });

    // Clear all maps
    this.connectionHealth.clear();
    this.activeConnectionOutages.clear();
    this.lastConnectionOutageLogAt.clear();
  }

  // Helper method to parse connection key back to connection params
  private parseConnectionKey(key: string): ConnectionParams | null {
    const parts = key.split(':');
    if (parts.length < 4) return null;

    return {
      host: parts[0],
      port: Number.parseInt(parts[1], 10),
      connectionMode: parts[2] as any,
      connectionProtocol: parts[3]
    } as ConnectionParams;
  }

  /**
   * Gives a known connection the name, type and laboratory that are in the
   * settings now. Its key has only the address, the mode and the protocol.
   */
  useSettings(connectionParams: ConnectionParams): void {
    const connection = this.connectionStack.get(this._generateConnectionIdentifierKey(connectionParams));
    if (connection) {
      connection.instrumentId = connectionParams.instrumentId;
      connection.machineType = connectionParams.machineType;
      connection.labName = connectionParams.labName;
    }
  }

  // Method used to connect to the Testing Machine
  connect(connectionParams: ConnectionParams, handleTCPCallback: (connectionIdentifierKey: string, data: any) => void) {

    this.handleTCPCallback = handleTCPCallback;
    let instrumentConnectionData: InstrumentConnectionStack = null;

    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);

    // Initialize connection health tracking
    if (!this.connectionHealth.has(connectionIdentifierKey)) {
      this.connectionHealth.set(connectionIdentifierKey, {
        lastDataReceived: new Date(),
        bytesReceived: 0,
        bytesSent: 0,
        reconnectCount: 0,
        lastDataSent: new Date(0)
      });
    }

    if (this.connectionStack.has(connectionIdentifierKey)) {
      instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);
      this.useSettings(connectionParams);
      // The error of an earlier connection says nothing about this one
      instrumentConnectionData.errorOccurred = false;
    }
    else {

      const statusSubject = new BehaviorSubject(false);
      const transmissionStatusSubject = new BehaviorSubject(false);
      const connectionAttemptStatusSubject = new BehaviorSubject(false);

      instrumentConnectionData = {
        connectionMode: connectionParams.connectionMode,
        connectionProtocol: connectionParams.connectionProtocol,
        instrumentId: connectionParams.instrumentId,
        labName: connectionParams.labName,
        machineType: connectionParams.machineType,
        statusSubject: statusSubject,
        connectionAttemptStatusSubject: connectionAttemptStatusSubject,
        transmissionStatusSubject: transmissionStatusSubject,
        connectionSocket: null,
        connectionServer: null,
        errorOccurred: false,
        reconnectAttempts: 0,
      };

      this.connectionStack.set(connectionIdentifierKey, instrumentConnectionData);
    }

    instrumentConnectionData.connectionAttemptStatusSubject.next(true);
    const shouldLogConnectionAttempt = this.recordConnectionAttempt(connectionParams);

    if (connectionParams.connectionMode === 'tcpserver') {
      if (shouldLogConnectionAttempt) {
        this.utilitiesService.logger('info', `Listening for connection on ${connectionParams.host}:${connectionParams.port}`, instrumentConnectionData.instrumentId);
      }
      instrumentConnectionData.connectionServer = this.net.createServer();

      // Confirm the OS accepted our bind. The persistent UI state already shows
      // that we are waiting, so periodic messages would only grow the log.
      instrumentConnectionData.connectionServer.on('listening', () => {
        const addr = instrumentConnectionData.connectionServer.address();
        const boundAddress = addr && typeof addr === 'object'
          ? `${addr.address}:${addr.port}`
          : `${connectionParams.host}:${connectionParams.port}`;
        this.utilitiesService.logger('success', `Server bound and listening on ${boundAddress}. Waiting for a client to connect…`, instrumentConnectionData.instrumentId);
      });

      instrumentConnectionData.connectionServer.listen({
        port: connectionParams.port,
        host: connectionParams.host,
        reuseAddress: true
      });

      const sockets = [];
      instrumentConnectionData.connectionServer.on('connection', (socket) => {
        const clientAddress = socket.remoteAddress;
        this.utilitiesService.logger('info', `Client ${clientAddress} has connected to the Interfacing Server ${connectionParams.host}:${connectionParams.port}`, instrumentConnectionData.instrumentId);

        // Reset retry attempts once a client has successfully connected
        instrumentConnectionData.reconnectAttempts = 0;
        this.recordConnectionSuccess(connectionParams);

        // confirm socket connection from client
        sockets.push(socket);
        instrumentConnectionData.connectionSocket = socket;

        // Enable TCP keep-alive with a 1-minute interval (kept as it's essential)
        socket.setKeepAlive(true, 60000);

        // No timeout for medical devices - they can have hours-long silent periods
        // TCP keep-alive will handle real disconnections
        socket.setTimeout(0); // Infinite timeout

        socket.on('timeout', () => {
          // This should never fire now with setTimeout(0), but keep for safety
          this.utilitiesService.logger('warn', 'Unexpected socket timeout event', instrumentConnectionData.instrumentId);
        });

        socket.on('data', (data: any) => {
          // Only update status to true if it's currently false (connection recovery)
          if (!instrumentConnectionData.statusSubject.value) {
            instrumentConnectionData.statusSubject.next(true);
          }

          // Update connection health
          const health = this.connectionHealth.get(connectionIdentifierKey);
          if (health) {
            health.lastDataReceived = new Date();
            health.bytesReceived += data.length;
          }

          this.handleTCPCallback(connectionIdentifierKey, data);
          // No need to reset timeout since we're using infinite timeout
        });

        instrumentConnectionData.statusSubject.next(true);


        // Add a 'close' event handler to this instance of socket
        socket.on('close', (hadError) => {
          if (instrumentConnectionData.errorOccurred) {
            instrumentConnectionData.errorOccurred = false;
            return;
          }
          const index = sockets.findIndex(function (o) {
            return o.remoteAddress === socket.remoteAddress && o.remotePort === socket.remotePort;
          });
          if (index !== -1) {
            sockets.splice(index, 1);
          }
          const msg = hadError
            ? `Client ${socket.remoteAddress}:${socket.remotePort} disconnected with error`
            : `Client ${socket.remoteAddress}:${socket.remotePort} disconnected normally`;

          const logType = hadError ? 'error' : 'info';
          this.utilitiesService.logger(logType, msg, instrumentConnectionData.instrumentId);
          // An older connection can close after the instrument opened a new one
          if (!this.isActuallyConnected(connectionParams)) {
            instrumentConnectionData.statusSubject.next(false);
          }
        });

      });

      instrumentConnectionData.connectionServer.on('close', () => {
        this.utilitiesService.logger('info', 'Server closed', instrumentConnectionData.instrumentId);
      });

      instrumentConnectionData.connectionServer.on('error', (e) => {
        instrumentConnectionData.errorOccurred = true;
        const message = e.code === 'EADDRNOTAVAIL'
          ? `This computer does not have the IP address ${connectionParams.host} now. Check the network cable, and check the IP address in Settings.`
          : `This computer cannot open port ${connectionParams.port} (${e.code}).`;
        this._handleClientConnectionIssue(instrumentConnectionData, connectionParams, message, true, e.code);
      });

    } else if (connectionParams.connectionMode === 'tcpclient') {
      instrumentConnectionData.connectionSocket = this.socketClient = new this.net.Socket();
      this.clientConnectionOptions = {
        port: connectionParams.port,
        host: connectionParams.host,
        reuseAddress: true
      };

      // since this is a CLIENT connection, we don't need a server object, so we set it to null
      instrumentConnectionData.connectionServer = null;

      if (shouldLogConnectionAttempt) {
        this.utilitiesService.logger('info', 'Trying to connect as client', instrumentConnectionData.instrumentId);
      }

      // Attempt to connect
      instrumentConnectionData.connectionSocket.connect(this.clientConnectionOptions);

      // Set connection timeout for client - disabled for medical devices
      instrumentConnectionData.connectionSocket.setTimeout(0); // Infinite timeout

      // Enable TCP keep-alive with a 1-minute interval (kept as it's essential)
      instrumentConnectionData.connectionSocket.setKeepAlive(true, 60000);

      instrumentConnectionData.connectionSocket.on('timeout', () => {
        // This should never fire now with setTimeout(0), but keep for safety
        this.utilitiesService.logger('warn', 'Unexpected client socket timeout event', instrumentConnectionData.instrumentId);
      });

      // Successful connection
      instrumentConnectionData.connectionSocket.on('connect', () => {
        instrumentConnectionData.statusSubject.next(true);
        instrumentConnectionData.reconnectAttempts = 0; // Reset retry attempts
        this.utilitiesService.logger('success', 'Connected as client successfully', instrumentConnectionData.instrumentId);
        this.recordConnectionSuccess(connectionParams);
      });

      instrumentConnectionData.connectionSocket.on('data', (data) => {
        // Only update status to true if it's currently false (connection recovery)
        if (!instrumentConnectionData.statusSubject.value) {
          instrumentConnectionData.statusSubject.next(true);
        }

        // Update connection health
        const health = this.connectionHealth.get(connectionIdentifierKey);
        if (health) {
          health.lastDataReceived = new Date();
          health.bytesReceived += data.length;
        }

        this.handleTCPCallback(connectionIdentifierKey, data);
      });

      // Connection closed
      instrumentConnectionData.connectionSocket.on('error', (err) => {
        instrumentConnectionData.errorOccurred = true;
        this._handleClientConnectionIssue(
          instrumentConnectionData,
          connectionParams,
          `Connection error: ${err.message}`,
          true,
          err.code
        );
      });

      instrumentConnectionData.connectionSocket.on('close', (hadError) => {
        if (instrumentConnectionData.errorOccurred) {
          // Since the error has already been handled, reset the flag and exit
          instrumentConnectionData.errorOccurred = false;
          return;
        }
        const message = hadError ? 'Connection closed due to a transmission error' : 'Connection closed';
        this._handleClientConnectionIssue(instrumentConnectionData, connectionParams, message, hadError);
      });
    } else {
      // handle other connection modes if any
    }
  }

  private _handleClientConnectionIssue(instrumentConnectionData, connectionParams, message, isError, errorCode?: string) {
    instrumentConnectionData.statusSubject.next(false);
    this.disconnect(connectionParams, { logStopped: false });
    let isNewOutage = false;

    if (isError) {
      isNewOutage = this.recordConnectionFailure(connectionParams, errorCode || 'connection_error');
      if (isNewOutage) {
        this.utilitiesService.logger('error', message, instrumentConnectionData.instrumentId);
      }
    }

    // ✅ Always restart the TCP server after an error — the server must keep listening
    if (connectionParams.connectionMode === 'tcpserver') {
      instrumentConnectionData.connectionAttemptStatusSubject.next(true);

      // EADDRNOTAVAIL means the configured host IP isn't on any local NIC right
      // now (interface down / DHCP slow / wrong config). Use a fixed long delay
      // instead of exponential backoff, and don't bump the attempt counter so a
      // real client-disconnect retry afterwards isn't penalised.
      const isAddressUnavailable = errorCode === 'EADDRNOTAVAIL';
      const attempt = instrumentConnectionData.reconnectAttempts ?? 0;
      const delay = isAddressUnavailable ? 30000 : this.getRetryDelay(attempt);

      if (!isError || isNewOutage) {
        this.utilitiesService.logger(
          'info',
          `The tool tries to open port ${connectionParams.port} on this computer again in ${delay === 1000 ? '1 second' : `${delay / 1000} seconds`}`,
          instrumentConnectionData.instrumentId
        );
      }

      if (!isAddressUnavailable) {
        instrumentConnectionData.reconnectAttempts = attempt + 1;
      }
      instrumentConnectionData.pendingReconnectTimer = setTimeout(() => {
        instrumentConnectionData.pendingReconnectTimer = null;
        // The laboratory name can have changed in the settings since
        this.connect({ ...connectionParams, labName: instrumentConnectionData.labName }, this.handleTCPCallback);
      }, delay);
    }

    // ✅ Only reconnect (and log) for TCP client if autoconnect is enabled
    if (connectionParams.connectionMode === 'tcpclient' && connectionParams.interfaceAutoConnect === 'yes') {
      instrumentConnectionData.connectionAttemptStatusSubject.next(true);
      const attempt = instrumentConnectionData.reconnectAttempts ?? 0;
      const delay = this.getRetryDelay(attempt);

      if (!isError || isNewOutage) {
        this.utilitiesService.logger(
          'info',
          `The tool tries to connect to ${connectionParams.host}:${connectionParams.port} again in ${delay === 1000 ? '1 second' : `${delay / 1000} seconds`}`,
          instrumentConnectionData.instrumentId
        );
      }

      instrumentConnectionData.reconnectAttempts = attempt + 1;
      instrumentConnectionData.pendingReconnectTimer = setTimeout(() => {
        instrumentConnectionData.pendingReconnectTimer = null;
        // The laboratory name can have changed in the settings since
        this.connect({ ...connectionParams, labName: instrumentConnectionData.labName }, this.handleTCPCallback);
      }, delay);
    }
  }

  private recordConnectionEvent(
    eventType: string,
    connectionParams: ConnectionParams,
    outcome: 'success' | 'failed' | 'started',
    failureCode?: string
  ): void {
    // Usage reporting is intentionally fire-and-forget: an unavailable reporting
    // database must never affect the analyzer connection lifecycle.
    void this.databaseService.recordTelemetryEvent({
      eventType,
      category: failureCode ? 'failure' : 'instrument',
      instrumentId: connectionParams.instrumentId,
      machineType: connectionParams.machineType,
      protocol: connectionParams.connectionProtocol,
      connectionMode: connectionParams.connectionMode,
      outcome,
      failureCode
    });
  }

  private recordConnectionAttempt(connectionParams: ConnectionParams): boolean {
    const key = this._generateConnectionOutageKey(connectionParams);
    if (this.activeConnectionOutages.has(key)) return false;
    this.recordConnectionEvent('instrument.connection_attempted', connectionParams, 'started');
    return true;
  }

  private recordConnectionFailure(connectionParams: ConnectionParams, failureCode: string): boolean {
    const key = this._generateConnectionOutageKey(connectionParams);
    const now = Date.now();
    const known = this.activeConnectionOutages.get(key);
    // The reason can change, such as when a cable comes back but the port is in use
    this.activeConnectionOutages.set(key, { code: failureCode, at: now });
    if (known !== undefined) {
      const lastLoggedAt = this.lastConnectionOutageLogAt.get(key) ?? 0;
      if (now - lastLoggedAt < TcpConnectionService.OUTAGE_LOG_REMINDER_INTERVAL_MS) return false;

      this.lastConnectionOutageLogAt.set(key, now);
      return true;
    }

    // A retry is part of the existing outage, not a new failure. Recording only
    // this state transition keeps aggregate reporting meaningful and bounded.
    this.lastConnectionOutageLogAt.set(key, now);
    this.recordConnectionEvent('instrument.connection_failed', connectionParams, 'failed', failureCode);
    return true;
  }

  private recordConnectionSuccess(connectionParams: ConnectionParams): void {
    this.clearConnectionOutage(connectionParams);
    this.recordConnectionEvent('instrument.connected', connectionParams, 'success');
  }

  private clearConnectionOutage(connectionParams: ConnectionParams): void {
    const key = this._generateConnectionOutageKey(connectionParams);
    this.activeConnectionOutages.delete(key);
    this.lastConnectionOutageLogAt.delete(key);
  }

  private getRetryDelay(attempt: number): number {
    const maxDelay = 300000; // Maximum delay of 5 minutes
    const baseDelay = 1000; // Start with 1 second
    return Math.min(maxDelay, baseDelay * Math.pow(2, attempt));
  }

  reconnect(connectionParams: ConnectionParams, handleTCPCallback: (connectionIdentifierKey: string, data: any) => void) {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);

    // Reset reconnect attempts on manual reconnection
    if (instrumentConnectionData) {
      instrumentConnectionData.reconnectAttempts = 0;
    }

    this.disconnect(connectionParams);
    this.connect(connectionParams, handleTCPCallback);
  }

  // Simplified disconnect method - back to original approach
  disconnect(connectionParams: ConnectionParams, options: { logStopped?: boolean } = {}) {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);

    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);
    if (instrumentConnectionData) {
      try {
        // Cancel any pending auto-reconnect so a user-initiated stop isn't
        // silently undone by a timer scheduled before the click.
        if (instrumentConnectionData.pendingReconnectTimer) {
          clearTimeout(instrumentConnectionData.pendingReconnectTimer);
          instrumentConnectionData.pendingReconnectTimer = null;
        }
        instrumentConnectionData.statusSubject.next(false);
        instrumentConnectionData.connectionAttemptStatusSubject.next(false);

        if (instrumentConnectionData.connectionSocket) {
          // Remove all event listeners
          instrumentConnectionData.connectionSocket.removeAllListeners();

          // Register the 'close' event listener before ending the socket
          instrumentConnectionData.connectionSocket.on('close', () => {
            // Check if the socket is not null before destroying
            if (instrumentConnectionData.connectionSocket) {
              instrumentConnectionData.connectionSocket.destroy();
            }
          });

          // Register an 'error' event listener
          instrumentConnectionData.connectionSocket.on('error', (error) => {
            this.utilitiesService.logger('error', `Socket error: ${error}`, instrumentConnectionData.instrumentId);
          });

          // End the socket connection
          instrumentConnectionData.connectionSocket.end();
        }

        if (instrumentConnectionData.connectionServer) {
          // Remove all listeners for the server to avoid any leaks or potential issues
          instrumentConnectionData.connectionServer.removeAllListeners();

          instrumentConnectionData.connectionServer.close(() => {
            if (options.logStopped !== false) {
              this.utilitiesService.logger('info', 'Server Stopped', instrumentConnectionData.instrumentId);
            }
          });

          // Handle errors during close
          instrumentConnectionData.connectionServer.on('error', (error) => {
            this.utilitiesService.logger('error', `Error while closing server: ${error.message}`, instrumentConnectionData.instrumentId);
          });
        }
      } catch (error) {
        this.utilitiesService.logger('error', `Error during disconnection: ${error}`, instrumentConnectionData.instrumentId);
      } finally {
        // Clean up resources
        instrumentConnectionData.connectionSocket = null;
        instrumentConnectionData.connectionServer = null;
      }
    }
  }

  sendData(connectionParams: ConnectionParams, data: string) {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);

    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);

    if (instrumentConnectionData) {
      instrumentConnectionData.transmissionStatusSubject.next(true); // Set flag when transmission starts

      instrumentConnectionData.connectionSocket.write(data, 'utf8', (err) => {
        instrumentConnectionData.transmissionStatusSubject.next(false); // Reset flag when transmission ends

        if (err) {
          console.error('Failed to send data:', err);
        } else {
          console.log('Data sent successfully');

          // Update connection health
          const health = this.connectionHealth.get(connectionIdentifierKey);
          if (health) {
            health.bytesSent += Buffer.byteLength(data, 'utf8');
            health.lastDataSent = new Date();
          }
        }
      });
    }
  }

  private _generateConnectionIdentifierKey(connectionParams: ConnectionParams): string {
    return `${connectionParams.host}:${connectionParams.port}:${connectionParams.connectionMode}:${connectionParams.connectionProtocol}`;
  }

  private _generateConnectionOutageKey(connectionParams: ConnectionParams): string {
    return `${connectionParams.instrumentId}:${this._generateConnectionIdentifierKey(connectionParams)}`;
  }

  getStatusObservable(connectionParams: ConnectionParams): Observable<boolean> {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);
    return instrumentConnectionData?.statusSubject.asObservable();
  }

  getConnectionAttemptObservable(connectionParams: ConnectionParams): Observable<boolean> {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);
    return instrumentConnectionData?.connectionAttemptStatusSubject.asObservable();
  }

  getTransmissionStatusObservable(connectionParams: ConnectionParams): Observable<boolean> {
    const connectionIdentifierKey = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(connectionIdentifierKey);
    return instrumentConnectionData?.transmissionStatusSubject.asObservable();
  }

  // Keep the useful health tracking methods
  getConnectionHealth(connectionParams: ConnectionParams): ConnectionHealth | null {
    const key = this._generateConnectionIdentifierKey(connectionParams);
    return this.connectionHealth.get(key) || null;
  }

  getAllConnectionHealth(): Map<string, ConnectionHealth> {
    return new Map(this.connectionHealth);
  }

  /** True while the server waits at its port. An instrument can connect then. */
  isListening(connectionParams: ConnectionParams): boolean {
    const stack = this.connectionStack.get(this._generateConnectionIdentifierKey(connectionParams));
    return stack?.connectionServer?.listening === true;
  }

  /** True from the first failed attempt until the next connection. */
  hasConnectionOutage(connectionParams: ConnectionParams): boolean {
    return this.connectionError(connectionParams) !== undefined;
  }

  /** The error code of the failed attempts, such as EADDRINUSE. */
  connectionError(connectionParams: ConnectionParams): string | undefined {
    return this.activeConnectionOutages.get(this._generateConnectionOutageKey(connectionParams))?.code;
  }

  /** When the last try failed, in milliseconds, or 0 when the connection does not fail. */
  lastFailedTry(connectionParams: ConnectionParams): number {
    return this.activeConnectionOutages.get(this._generateConnectionOutageKey(connectionParams))?.at ?? 0;
  }

  // Conservative connection checking - only checks obvious failures
  isActuallyConnected(connectionParams: ConnectionParams): boolean {
    const key = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(key);

    if (!instrumentConnectionData?.connectionSocket) {
      return false;
    }

    try {
      // Only check for obvious failures - don't check writable status as it can be temporarily false
      return !instrumentConnectionData.connectionSocket.destroyed &&
        instrumentConnectionData.connectionSocket.readyState !== 'closed';
    } catch (e) {
      this.utilitiesService.logger('error', `Error checking connection status: ${e}`, instrumentConnectionData.instrumentId);
      return false;
    }
  }

  // Safe verification for UI components - doesn't trigger automatic reconnections
  verifyConnection(connectionParams: ConnectionParams): boolean {
    const key = this._generateConnectionIdentifierKey(connectionParams);
    const instrumentConnectionData = this.connectionStack.get(key);

    if (!instrumentConnectionData) {
      return false;
    }

    const isConnected = this.isActuallyConnected(connectionParams);

    // Only update status if there's an OBVIOUS problem (socket destroyed or closed)
    // This is safe for UI components to call without disrupting connections
    if (!isConnected && instrumentConnectionData.connectionSocket?.destroyed) {
      instrumentConnectionData.statusSubject.next(false);
    }

    // Don't auto-trigger reconnections from verification - let the UI or natural error handling do it
    return isConnected;
  }
}
