import { afterEach, describe, expect, it, vi } from 'vitest';
import { TcpConnectionService } from './tcp-connection.service';

describe('TcpConnectionService usage statistics', () => {
  const connectionParams = {
    host: '192.0.2.10',
    port: 3120,
    connectionMode: 'tcpclient',
    connectionProtocol: 'hl7',
    instrumentId: 'instrument-1',
    machineType: 'analyzer',
    labName: 'Lab',
    interfaceAutoConnect: 'yes'
  } as any;

  function createService() {
    const utilitiesService = { logger: vi.fn() };
    const databaseService = {
      recordTelemetryEvent: vi.fn().mockResolvedValue(true)
    };
    const service = new TcpConnectionService(
      { net: {} } as any,
      utilitiesService as any,
      databaseService as any
    );
    return { service: service as any, databaseService, utilitiesService };
  }

  it('records one failure for all retries in the same outage', () => {
    const { service, databaseService } = createService();

    service.recordConnectionAttempt(connectionParams);
    service.recordConnectionFailure(connectionParams, 'ETIMEDOUT');
    expect(service.recordConnectionAttempt(connectionParams)).toBe(false);
    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(false);
    expect(service.recordConnectionFailure(connectionParams, 'ECONNREFUSED')).toBe(false);

    expect(databaseService.recordTelemetryEvent).toHaveBeenCalledTimes(2);
    // The console explains the newest reason
    expect(service.connectionError(connectionParams)).toBe('ECONNREFUSED');
    expect(databaseService.recordTelemetryEvent).toHaveBeenNthCalledWith(1, expect.objectContaining({
      eventType: 'instrument.connection_attempted'
    }));
    expect(databaseService.recordTelemetryEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      eventType: 'instrument.connection_failed',
      failureCode: 'ETIMEDOUT'
    }));
  });

  it('reports whether an outage should produce an operational log', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T00:00:00Z'));
    const { service } = createService();

    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(true);
    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(false);
    vi.setSystemTime(new Date('2026-07-20T00:15:00Z'));
    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(true);
    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(false);
    service.recordConnectionSuccess(connectionParams);
    expect(service.recordConnectionFailure(connectionParams, 'ETIMEDOUT')).toBe(true);
    vi.useRealTimers();
  });

  it('logs only the first error and retry schedule during an outage', () => {
    vi.useFakeTimers();
    const { service, utilitiesService } = createService();
    const connectionState = {
      instrumentId: connectionParams.instrumentId,
      statusSubject: { next: vi.fn() },
      connectionAttemptStatusSubject: { next: vi.fn() },
      reconnectAttempts: 0,
      pendingReconnectTimer: null
    };

    service._handleClientConnectionIssue(
      connectionState,
      connectionParams,
      'Connection timed out',
      true,
      'ETIMEDOUT'
    );
    service._handleClientConnectionIssue(
      connectionState,
      connectionParams,
      'Connection timed out',
      true,
      'ETIMEDOUT'
    );

    expect(utilitiesService.logger).toHaveBeenCalledTimes(2);
    expect(utilitiesService.logger).toHaveBeenNthCalledWith(
      1,
      'error',
      'Connection timed out',
      connectionParams.instrumentId
    );
    expect(utilitiesService.logger).toHaveBeenNthCalledWith(
      2,
      'info',
      expect.stringContaining('The tool tries to connect to'),
      connectionParams.instrumentId
    );
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('records a new outage only after connectivity has recovered', () => {
    const { service, databaseService } = createService();

    service.recordConnectionFailure(connectionParams, 'ETIMEDOUT');
    service.recordConnectionSuccess(connectionParams);
    service.recordConnectionFailure(connectionParams, 'ETIMEDOUT');

    expect(databaseService.recordTelemetryEvent).toHaveBeenCalledTimes(3);
    expect(databaseService.recordTelemetryEvent).toHaveBeenNthCalledWith(2, expect.objectContaining({
      eventType: 'instrument.connected',
      outcome: 'success'
    }));
    expect(databaseService.recordTelemetryEvent).toHaveBeenNthCalledWith(3, expect.objectContaining({
      eventType: 'instrument.connection_failed'
    }));
  });

  it('suppresses server stopped logs during automatic retry cleanup', () => {
    const { service, utilitiesService } = createService();
    const server = {
      removeAllListeners: vi.fn(),
      close: vi.fn(callback => callback()),
      on: vi.fn()
    };
    const connectionState = {
      instrumentId: connectionParams.instrumentId,
      statusSubject: { next: vi.fn() },
      connectionAttemptStatusSubject: { next: vi.fn() },
      connectionSocket: null,
      connectionServer: server,
      pendingReconnectTimer: null
    };
    service.connectionStack.set(service._generateConnectionIdentifierKey(connectionParams), connectionState);

    service.disconnect(connectionParams, { logStopped: false });

    expect(server.close).toHaveBeenCalledOnce();
    expect(utilitiesService.logger).not.toHaveBeenCalledWith(
      'info',
      'Server Stopped',
      connectionParams.instrumentId
    );
  });

  it('keeps one server stopped log for an explicit stop', () => {
    const { service, utilitiesService } = createService();
    const server = {
      removeAllListeners: vi.fn(),
      close: vi.fn(callback => callback()),
      on: vi.fn()
    };
    service.connectionStack.set(service._generateConnectionIdentifierKey(connectionParams), {
      instrumentId: connectionParams.instrumentId,
      statusSubject: { next: vi.fn() },
      connectionAttemptStatusSubject: { next: vi.fn() },
      connectionSocket: null,
      connectionServer: server,
      pendingReconnectTimer: null
    });

    service.disconnect(connectionParams);

    expect(utilitiesService.logger).toHaveBeenCalledWith(
      'info',
      'Server Stopped',
      connectionParams.instrumentId
    );
  });
});

describe('TcpConnectionService with real connections', () => {
  // Loaded when the tests run, as in the application
  const net = (() => { const load = (name: string) => require(name); return load('node:net'); });
  const connected = (server: any) => new Promise<any>(resolve => server.once('connection', resolve));
  const listen = (server: any, port = 0) => new Promise<number>(resolve =>
    server.listen(port, '127.0.0.1', () => resolve(server.address().port)));
  const open: { service: any; params: any }[] = [];

  afterEach(() => open.splice(0).forEach(({ service, params }) => service.disconnect(params)));

  const start = (port: number, connectionMode: string) => {
    const service = new TcpConnectionService(
      { net: net() } as any, { logger: vi.fn() } as any, { recordTelemetryEvent: vi.fn().mockResolvedValue(true) } as any
    ) as any;
    service.getRetryDelay = () => 20;
    const params = {
      host: '127.0.0.1', port, connectionMode, connectionProtocol: 'hl7', interfaceAutoConnect: 'yes',
      instrumentId: 'OLD-NAME', machineType: 'generic', labName: 'Old Lab'
    } as any;
    open.push({ service, params });
    service.connect(params, vi.fn());
    return { service, params };
  };

  it('connects again after an instrument that was off at first closes the connection', async () => {
    const probe = net().createServer();
    const port = await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const { service, params } = start(port, 'tcpclient');
    await vi.waitFor(() => expect(service.hasConnectionOutage(params)).toBe(true));

    const instrument = net().createServer();
    const first = connected(instrument);
    await listen(instrument, port);
    const socket = await first;
    await vi.waitFor(() => expect(service.isActuallyConnected(params)).toBe(true));
    const second = connected(instrument);
    service.useSettings({ ...params, labName: 'New Lab' });
    socket.end();

    (await second).destroy();
    expect([...service.connectionStack.values()][0].labName).toBe('New Lab');
    service.disconnect(params);
    instrument.close();
  });

  it('sees that an instrument disconnects after the port could not be opened at first', async () => {
    const other = net().createServer();
    const port = await listen(other);
    const { service, params } = start(port, 'tcpserver');
    await vi.waitFor(() => expect(service.connectionError(params)).toBe('EADDRINUSE'));
    await new Promise(resolve => other.close(resolve));
    await vi.waitFor(() => expect(service.isListening(params)).toBe(true));

    const status = service.connectionStack.get(service._generateConnectionIdentifierKey(params)).statusSubject;
    const instrument = net().connect(port, '127.0.0.1');
    await vi.waitFor(() => expect(status.value).toBe(true));
    instrument.end();

    await vi.waitFor(() => expect(status.value).toBe(false));
  });

  it('uses the name, type and laboratory that are in the settings now', () => {
    const { service, params } = start(0, 'tcpserver');
    service.disconnect(params);
    const now = { ...params, instrumentId: 'NEW-NAME', machineType: 'abbott-alinity-m', labName: 'New Lab' };
    service.connect(now, vi.fn());

    expect(service.connectionStack.size).toBe(1);
    expect([...service.connectionStack.values()][0]).toMatchObject({
      instrumentId: 'NEW-NAME', machineType: 'abbott-alinity-m', labName: 'New Lab'
    });
  });
});
