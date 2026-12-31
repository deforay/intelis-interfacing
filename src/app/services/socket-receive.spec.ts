import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionParams } from '../interfaces/connection-params.interface';
import { ABBOTT_M2000_HIV_VL } from '../testing/fixtures/astm.fixtures';
import { GENERIC_HIV_VL } from '../testing/fixtures/hl7.fixtures';
import { ACK, ENQ, EOT, astmFrames, createWireHarness, mllp, parseHL7Response } from '../testing/wire-harness';
import { InstrumentInterfaceService } from './instrument-interface.service';
import { TcpConnectionService } from './tcp-connection.service';

// Use loopback sockets so that the instrument, not the tool, ends the stream.
const load = (name: string) => require(name);
const net = load('node:net') as typeof import('node:net');
const host = '127.0.0.1';
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach(close => close()));

async function closeFromInstrument(peer: import('node:net').Socket, local: import('node:net').Socket) {
  const closed = new Promise<void>(resolve => local.once('close', () => resolve()));
  peer.end();
  await closed;
}

async function start(mode: 'tcpserver' | 'tcpclient', protocol: 'hl7' | 'astm-checksum') {
  const wire = createWireHarness({ protocol });
  const tcp = new TcpConnectionService({ net } as any, wire.utilities, wire.dbService);
  (tcp as any).getRetryDelay = () => 20;
  const service = new InstrumentInterfaceService(wire.dbService, tcp, wire.utilities, wire.hl7Helper, wire.astmHelper);
  const peers: import('node:net').Socket[] = [];
  const instrument = net.createServer(socket => peers.push(socket));
  const connectionParams: ConnectionParams = {
    host, port: 0, connectionMode: mode, connectionProtocol: protocol, interfaceAutoConnect: 'yes',
    instrumentId: 'ANALYZER-1', machineType: protocol === 'hl7' ? 'generic' : 'abbott-m2000', labName: 'LAB001'
  };
  cleanup.push(() => {
    tcp.disconnect(connectionParams);
    peers.forEach(socket => socket.destroy());
    if (instrument.listening) instrument.close();
  });
  if (mode === 'tcpclient') {
    await new Promise<void>(resolve => instrument.listen(0, host, resolve));
    connectionParams.port = (instrument.address() as import('node:net').AddressInfo).port;
  }
  service.connect({ connectionParams });
  const stack = [...tcp.connectionStack.values()][0];
  const wait = (condition: () => boolean) => vi.waitFor(() => expect(condition()).toBe(true), { interval: 10 });
  let count = 0;
  const connect = async () => {
    if (mode === 'tcpserver') {
      const previous = stack.connectionSocket;
      await wait(() => tcp.isListening(connectionParams));
      peers.push(net.connect({ port: stack.connectionServer.address().port, host, allowHalfOpen: true }));
      await wait(() => !!stack.connectionSocket && stack.connectionSocket !== previous);
    }
    await wait(() => peers.length > count && tcp.isActuallyConnected(connectionParams) && stack.statusSubject.value);
    const socket = peers[count++];
    let received = '';
    socket.on('data', bytes => { received += bytes.toString('binary'); });
    const write = async (bytes: string) => {
      const before = tcp.getConnectionHealth(connectionParams).bytesReceived;
      socket.write(bytes, 'binary');
      await wait(() => tcp.getConnectionHealth(connectionParams).bytesReceived >= before + bytes.length);
    };
    return { socket, write, received: () => received };
  };
  return { wire, connect, wait, stack, service };
}

for (const mode of ['tcpserver', 'tcpclient'] as const) {
  describe(mode, () => {
    it('answers only the new HL7 message after the instrument closes midway', async () => {
      const { wire, connect, wait, stack } = await start(mode, 'hl7');
      const first = await connect();
      const message = mllp(GENERIC_HIV_VL);
      await first.write(message.replace('MSG-GX-001', 'BROKEN').slice(0, message.indexOf('SPM')));
      await closeFromInstrument(first.socket, stack.connectionSocket);
      const second = await connect();
      await second.write(message);
      await wait(() => second.received().includes('\x1c'));
      expect(parseHL7Response(second.received()).MSA.slice(1, 3)).toEqual(['AA', 'MSG-GX-001']);
      expect(wire.saved().map(row => row.order_id)).toEqual(['SAMPLE-GX-001']);
    });

    it('answers ENQ and saves once after the instrument closes inside a checksum frame', async () => {
      const { wire, connect, wait, stack } = await start(mode, 'astm-checksum');
      const frames = astmFrames(ABBOTT_M2000_HIV_VL);
      const first = await connect();
      await first.write(ENQ + frames[0].slice(0, 10));
      await wait(() => first.received() === ACK);
      await closeFromInstrument(first.socket, stack.connectionSocket);
      const second = await connect();
      await second.write(ENQ);
      await wait(() => second.received() === ACK);
      await second.write(frames.join('') + EOT);
      await wait(() => second.received() === ACK.repeat(frames.length + 2));
      expect(wire.saved().map(row => row.order_id)).toEqual(['SAMPLE-M2000-001']);
    });
  });
}

it('keeps the new HL7 prefix when the previous socket closes late', async () => {
  const { wire, connect, wait, stack } = await start('tcpserver', 'hl7');
  const first = await connect();
  const message = mllp(GENERIC_HIV_VL);
  const split = message.indexOf('SPM');
  await first.write(message.slice(0, split).replace('MSG-GX-001', 'BROKEN'));
  const old = stack.connectionSocket;
  const second = await connect();
  await second.write(message.slice(0, split));
  expect(old.destroyed).toBe(false);
  await closeFromInstrument(first.socket, old);
  await second.write(message.slice(split));
  await wait(() => second.received().includes('\x1c'));
  expect(parseHL7Response(second.received()).MSA.slice(1, 3)).toEqual(['AA', 'MSG-GX-001']);
  expect(wire.saved()).toHaveLength(1);
});

it('keeps acknowledged ASTM records while discarding the unfinished next frame', async () => {
  const { wire, connect, wait, stack, service } = await start('tcpserver', 'astm-checksum');
  const frames = astmFrames(ABBOTT_M2000_HIV_VL);
  const first = await connect();
  await first.write(ENQ + frames.slice(0, 2).join('') + frames[2].slice(0, 8));
  await wait(() => first.received() === ACK.repeat(3));
  await closeFromInstrument(first.socket, stack.connectionSocket);
  expect(service.hasUnsavedData()).toBe(true);
  const second = await connect();
  await second.write(ENQ);
  await wait(() => second.received() === ACK);
  await second.write(frames.slice(2).join('') + EOT);
  await wait(() => second.received() === ACK.repeat(frames.length));
  expect(wire.saved().map(row => row.order_id)).toEqual(['SAMPLE-M2000-001']);
  expect(wire.raw()[0]).toContain(frames[1].trimEnd());
  expect(service.hasUnsavedData()).toBe(false);
});
