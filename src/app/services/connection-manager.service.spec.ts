import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionManagerService } from './connection-manager.service';

describe('ConnectionManagerService.waitForSaves', () => {
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    vi.useFakeTimers();
    const service = Object.create(ConnectionManagerService.prototype) as any;
    const state = { unsaved: true, done: false };
    service.instrumentInterfaceService = { hasUnsavedData: () => state.unsaved };
    return { service, state };
  };

  // Settings loads the page again after this, and a result still in memory would be lost
  it('waits until everything received is stored', async () => {
    const { service, state } = setup();
    void service.waitForSaves().then(() => { state.done = true; });

    await vi.advanceTimersByTimeAsync(5000);
    expect(state.done).toBe(false);

    state.unsaved = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(state.done).toBe(true);
  });

  it('does not wait forever for a save that never ends', async () => {
    const { service, state } = setup();
    void service.waitForSaves(1000).then(() => { state.done = true; });

    await vi.advanceTimersByTimeAsync(1200);
    expect(state.done).toBe(true);
  });
});

describe('ConnectionManagerService.connect', () => {
  // The record of a reconnect had another form, and the next connect stopped at it
  it('connects an instrument that was connected again before', () => {
    localStorage.setItem('sessionDatas', JSON.stringify({ 'HL7-1': { sessionId: 'x', startTime: 'y' } }));
    const service = Object.create(ConnectionManagerService.prototype) as any;
    service.activeInstruments = new Map();
    service.instrumentInterfaceService = { connect: vi.fn() };
    service.updateInstrumentStatusSubscription = vi.fn();
    service.notifyInstrumentsChanged = vi.fn();

    service.connect({ connectionParams: { instrumentId: 'HL7-1' } });

    expect(service.instrumentInterfaceService.connect).toHaveBeenCalledOnce();
    localStorage.removeItem('sessionDatas');
  });
});

describe('ConnectionManagerService.connectionState', () => {
  const state = (instrument: object, tcp: { connected?: boolean; listening?: boolean; outage?: boolean }) => {
    const service = Object.create(ConnectionManagerService.prototype) as any;
    service.tcpService = {
      isActuallyConnected: () => tcp.connected === true,
      isListening: () => tcp.listening === true,
      hasConnectionOutage: () => tcp.outage === true
    };
    return service.connectionState({ connectionParams: {}, ...instrument });
  };

  it('names each state of a connection', () => {
    expect(state({ isConnected: true }, { connected: true, listening: true })).toBe('connected');
    expect(state({ isConnected: true, transmissionInProgress: true }, { connected: true })).toBe('receiving');
    expect(state({ connectionInProcess: true }, { listening: true })).toBe('waiting');
    expect(state({ connectionInProcess: true }, {})).toBe('starting');
    expect(state({ connectionInProcess: true }, { outage: true })).toBe('failing');
    expect(state({}, {})).toBe('stopped');
  });

  // The console said Disconnected here, and offered to start a server that was running
  it('still waits after the instrument closed its connection between runs', () => {
    expect(state({ isConnected: true, connectionInProcess: false }, { connected: false, listening: true })).toBe('waiting');
  });

  // The old port stayed open, and took results for an instrument that was removed
  it('closes a port that waits between runs when its instrument is removed or changed', () => {
    const service = Object.create(ConnectionManagerService.prototype) as any;
    const waiting = (instrumentId: string) => ({
      isConnected: false, connectionInProcess: false,
      connectionParams: { instrumentId, host: '127.0.0.1', port: 5001, connectionMode: 'tcpserver', connectionProtocol: 'hl7', machineType: 'other-hl7' }
    });
    service.tcpService = { isListening: () => true, disconnect: vi.fn() };
    service.commonSettings = { labName: 'Example Lab', interfaceAutoConnect: 'no' };
    service.activeInstruments = new Map([['REMOVED', waiting('REMOVED')], ['CHANGED', waiting('CHANGED')]]);
    service.pendingInstrumentTimers = new Map();
    service.instrumentStatusSubscriptions = new Map();
    service.activeInstrumentsSubject = { next: vi.fn() };
    service.instrumentsSettings = [{
      analyzerMachineName: 'CHANGED', analyzerMachineHost: '127.0.0.1', analyzerMachinePort: 5002,
      interfaceConnectionMode: 'tcpserver', interfaceCommunicationProtocol: 'hl7', analyzerMachineType: 'other-hl7'
    }];

    service.updateInstrumentsList();

    expect(service.tcpService.disconnect.mock.calls.map(([params]: any[]) => `${params.instrumentId} ${params.port}`))
      .toEqual(['REMOVED 5001', 'CHANGED 5001']);
  });

  it('records when an instrument left', () => {
    const instrument = { connectionParams: { instrumentId: 'HL7-1' }, isConnected: true } as any;
    const service = Object.create(ConnectionManagerService.prototype) as any;
    service.tcpService = { isActuallyConnected: () => false };
    service.activeInstruments = new Map([['HL7-1', instrument]]);
    service.activeInstrumentsSubject = { next: vi.fn() };
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });

    service.refreshConnectionStatus(instrument);
    vi.unstubAllGlobals();

    expect(instrument.isConnected).toBe(false);
    expect(instrument.lastDisconnectTime).toMatch(/^\d{4}-\d\d-\d\d /);
  });
});

describe('ConnectionManagerService after a change in Settings', () => {
  it('gives a waiting server the new laboratory name without connecting it again', () => {
    const service = Object.create(ConnectionManagerService.prototype) as any;
    const instrument = { analyzerMachineName: 'HL7-1', analyzerMachineType: 'other-hl7', interfaceCommunicationProtocol: 'hl7',
      interfaceConnectionMode: 'tcpserver', analyzerMachineHost: '127.0.0.1', analyzerMachinePort: 5001 };
    service.activeInstruments = new Map();
    service.instrumentsSettings = [instrument];
    service.commonSettings = { labName: 'Old Lab', interfaceAutoConnect: 'yes' };
    service.scheduleInstrumentTask = vi.fn();
    service.notifyInstrumentsChanged = vi.fn();
    service.tcpService = { useSettings: vi.fn(), disconnect: vi.fn(), isListening: () => true };
    service.updateInstrumentsList();
    service.scheduleInstrumentTask.mockClear();

    service.commonSettings = { labName: 'New Lab', interfaceAutoConnect: 'yes' };
    service.updateInstrumentsList();

    expect(service.tcpService.useSettings).toHaveBeenLastCalledWith(expect.objectContaining({ instrumentId: 'HL7-1', labName: 'New Lab' }));
    expect(service.tcpService.disconnect).not.toHaveBeenCalled();
    expect(service.scheduleInstrumentTask).not.toHaveBeenCalled();
  });
});

describe('ConnectionManagerService restarts', () => {
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    vi.useFakeTimers();
    const service = Object.create(ConnectionManagerService.prototype) as any;
    const setting = (port: number) => [{
      analyzerMachineName: 'HL7-1', analyzerMachineHost: '127.0.0.1', analyzerMachinePort: port,
      interfaceConnectionMode: 'tcpserver', interfaceCommunicationProtocol: 'hl7', analyzerMachineType: 'other-hl7'
    }];
    service.tcpService = { isListening: () => false, disconnect: vi.fn(), useSettings: vi.fn() };
    service.instrumentInterfaceService = { reconnect: vi.fn() };
    service.updateInstrumentStatusSubscription = vi.fn();
    service.commonSettings = { labName: 'Example Lab', interfaceAutoConnect: 'yes' };
    service.activeInstruments = new Map();
    service.pendingInstrumentTimers = new Map();
    service.instrumentStatusSubscriptions = new Map();
    service.activeInstrumentsSubject = { next: vi.fn() };
    const save = (port: number) => {
      service.instrumentsSettings = setting(port);
      service.updateInstrumentsList();
    };
    save(5001);
    vi.advanceTimersByTime(10_000);
    const instrument = service.activeInstruments.get('HL7-1');
    instrument.isConnected = false;
    instrument.connectionInProcess = false;
    const restarts = service.instrumentInterfaceService.reconnect;
    restarts.mockClear();
    return { service, save, restarts, instrument };
  };

  // The second restart closed the new connection, also while the instrument sent data
  it('restarts a changed instrument once when the console opens after saving', () => {
    const { service, save, restarts } = setup();
    save(5002);
    vi.advanceTimersByTime(1500);
    service.reconnectAllAutoConnectInstruments();
    vi.advanceTimersByTime(20_000);
    expect(restarts).toHaveBeenCalledOnce();
  });

  // After 3 seconds the first restart waits for the port to close
  it.each([1000, 3000])('restarts once when the settings are saved again after %i ms', wait => {
    const { save, restarts } = setup();
    save(5002);
    vi.advanceTimersByTime(wait);
    save(5003);
    vi.advanceTimersByTime(20_000);
    expect(restarts).toHaveBeenCalledOnce();
    expect(restarts.mock.calls[0][0].connectionParams.port).toBe(5003);
  });

  it('still connects an instrument that did not change', () => {
    const { service, restarts } = setup();
    service.reconnectAllAutoConnectInstruments();
    vi.advanceTimersByTime(20_000);
    expect(restarts).toHaveBeenCalledOnce();
  });
});
