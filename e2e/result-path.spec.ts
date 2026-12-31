import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as https from 'https';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const ASTM_PORT = 45201;
const HL7_PORT = 45202;
const INSTRUMENT_PORT = 45203;
const LIS_PORT = 45443;
const CR = '\r';

type Wire = net.Socket & { received: string };

function collect(socket: net.Socket): Wire {
  const wire = Object.assign(socket, { received: '' });
  socket.on('data', data => { wire.received += data.toString('latin1'); });
  socket.on('error', () => { /* the tool is stopped on purpose */ });
  return wire;
}

/** Connects like an instrument, as soon as the tool listens. */
async function connect(port: number): Promise<Wire> {
  let wire: Wire;
  await expect.poll(() => new Promise<boolean>(resolve => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => { wire = collect(socket); resolve(true); });
    socket.once('error', () => resolve(false));
  }), { timeout: 15000 }).toBe(true);
  return wire;
}

/** Sends one part and waits until the tool answers it. */
async function sendPart(wire: Wire, part: string): Promise<void> {
  const before = wire.received.length;
  wire.write(part, 'latin1');
  await expect.poll(() => wire.received.length, { intervals: [10] }).toBeGreaterThan(before);
}

function astmFrames(sample: string, value: string): string[] {
  const records = [
    'H|\\^&|||m2000^8.20^Abbott|||||||P|1|20260714113000',
    'P|1',
    `O|1|${sample}||^^^HIV1RNA|R||||||||||||||||||||F`,
    `R|1|^^^HIV1RNA|${value}|copies/mL||||F||TECH01||20260714113000`,
    'L|1|N'
  ];
  return records.map((record, index) => {
    const body = `${(index + 1) % 8}${record}${CR}\x03`;
    const sum = [...body].reduce((total, character) => (total + character.charCodeAt(0)) & 255, 0);
    return `\x02${body}${sum.toString(16).toUpperCase().padStart(2, '0')}\r\n`;
  });
}

async function sendAstm(wire: Wire, sample: string, value: string): Promise<void> {
  await sendPart(wire, '\x05');
  for (const frame of astmFrames(sample, value)) {
    await sendPart(wire, frame);
  }
  wire.write('\x04', 'latin1');
}

function hl7(sample: string, value: string): string {
  return '\x0b' + [
    `MSH|^~\\&|GeneXpert|LAB001|LIS|LAB001|20260714113000||OUL^R22^OUL_R22|M-${sample}|P|2.5.1|||NE|AL||UNICODE UTF-8`,
    `SPM|1|${sample}||PLAS`,
    'OBR|1|||HIVVL^HIV-1 Viral Load',
    `OBX|1|ST|HIVVL^HIV-1 Viral Load|1|${value}|copies/mL|||||F|||||TECH01|||20260714113000`
  ].join(CR) + CR + '\x1c' + CR;
}

/** The part of the InteLIS API that takes results. */
function startLis(keyFile: string, certificateFile: string) {
  const lis = { available: true, refused: 0, held: null as (() => void)[],  received: [] as any[], server: null as https.Server };
  lis.server = https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certificateFile) }, (request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const answer = (status: number, content: any) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(content));
      };
      const action = request.url.split('/').pop();
      if (action === 'activate') {
        return answer(200, { status: 'success', installation: {
          installationId: 'i1', sourceInstallationId: JSON.parse(body).sourceInstallationId, displayName: 'Test',
          credential: 'credential-1', scopes: ['results'], credentialVersion: 1
        } });
      }
      if (request.headers.authorization !== 'Bearer credential-1') {
        return answer(401, {});
      }
      if (action === 'connection') {
        return answer(200, { status: 'success', connection: {
          facility: { id: 1, code: 'LAB001', name: 'Example Lab' }, supportedTests: ['vl'], instruments: [],
          capabilities: { operations: { resultsWrite: true } },
          limits: { results: { maxItems: 100, maxBodyBytes: 1048576 } }
        } });
      }
      if (action !== 'results') {
        return answer(404, {});
      }
      if (!lis.available) {
        lis.refused++;
        return answer(503, {});
      }
      const { results } = JSON.parse(body);
      lis.received.push(...results);
      const accept = () => answer(200, { status: 'success', imported: results.length, results: results.map((result: any) =>
        ({ id: result.id, outcome: 'accepted', limsSyncStatus: 1, reason: '' })) });
      return lis.held ? lis.held.push(accept) : accept();
    });
  }).listen(LIS_PORT, '127.0.0.1');
  return lis;
}

// The path a result takes in a laboratory. A saved result must reach InteLIS
// once, although the tool is stopped and InteLIS is away in between.
test('receives, saves and sends each result once, through forced stops and a LIS that is away', async () => {
  test.setTimeout(120000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
  const keyFile = path.join(profile, 'test-key.pem');
  const certificateFile = path.join(profile, 'test-certificate.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certificateFile,
    '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  const instrument = (name: string, type: string, protocol: string, mode: string, port: number, order: number) => ({
    analyzerMachineName: name, analyzerMachineType: type, interfaceCommunicationProtocol: protocol,
    interfaceConnectionMode: mode, analyzerMachineHost: '127.0.0.1', analyzerMachinePort: port, displayorder: order
  });
  fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({
    commonConfig: { labID: 'LAB001', labName: 'Example Lab', interfaceAutoConnect: 'yes' },
    instrumentsConfig: [
      instrument('ASTM-1', 'abbott-m2000', 'astm-checksum', 'tcpserver', ASTM_PORT, 1),
      instrument('HL7-1', 'generic', 'hl7', 'tcpserver', HL7_PORT, 2),
      instrument('CLIENT-1', 'generic', 'hl7', 'tcpclient', INSTRUMENT_PORT, 3)
    ]
  }));

  const lis = startLis(keyFile, certificateFile);
  // An instrument that waits for the tool to connect, for TCP Client mode
  let waitingInstrument: Wire = null;
  const instrumentServer = net.createServer(socket => { waitingInstrument = collect(socket); }).listen(INSTRUMENT_PORT, '127.0.0.1');

  let app: ElectronApplication;
  let page: Page;
  const start = async () => {
    waitingInstrument = null;
    app = await electron.launch({ args: [
      path.join(__dirname, '../app/main.js'), path.join(__dirname, '../app/package.json'),
      `--user-data-dir=${profile}`, '--use-mock-keychain', '--ignore-certificate-errors'
    ] });
    page = await app.firstWindow();
    await page.waitForSelector('router-outlet + *');
  };
  const forceStop = async () => {
    const closed = new Promise(resolve => app.process().once('exit', resolve));
    app.process().kill('SIGKILL');
    await closed;
  };
  const query = (sql: string): Promise<any[]> => page.evaluate(statement =>
    new Promise(resolve => {
      const { ipcRenderer } = (window as any).require('electron');
      const reply = `e2e-${Math.random()}`;
      ipcRenderer.once(reply, (_event: any, rows: any) => resolve(rows));
      ipcRenderer.send('sqlite3-query', statement, [], reply);
    }), sql);
  const stored = (): Promise<{ order_id: string; results: string; lims_sync_status: number }[]> =>
    query('SELECT order_id, results, lims_sync_status FROM orders ORDER BY id');
  const isStored = (sample: string) => expect.poll(async () => (await stored()).filter(row => row.order_id === sample).length,
    { timeout: 15000, message: `${sample} is stored once` }).toBe(1);

  try {
    await start();
    const connection = await page.evaluate(baseUrl => (window as any).require('electron').ipcRenderer.invoke(
      'intelis-connection-connect', { baseUrl, connectionCode: 'ABCD-EFGH-JKMP', displayName: 'Test' }
    ), `https://localhost:${LIS_PORT}`);
    expect(connection.ok).toBe(true);
    // 2 is FULL: a save is on the disk before it is reported
    expect(await query('PRAGMA synchronous')).toEqual([{ synchronous: 2 }]);

    // InteLIS is away: results are kept
    lis.available = false;
    const astm = await connect(ASTM_PORT);
    await sendAstm(astm, 'ASTM-RESULT', '1250');
    expect(astm.received).not.toContain('\x15');
    await isStored('ASTM-RESULT');
    await expect.poll(() => waitingInstrument, { timeout: 15000 }).not.toBeNull();
    waitingInstrument.write(hl7('CLIENT-RESULT', "1'2\\3"));
    await isStored('CLIENT-RESULT');
    await expect.poll(() => lis.refused, { timeout: 30000 }).toBeGreaterThan(0);
    expect((await stored()).every(row => row.lims_sync_status !== 1)).toBe(true);

    // Stopped right after the instrument was told that the result is received
    const hl7Wire = await connect(HL7_PORT);
    // The older style, without the sample ID that the tool needs: the message is kept
    await sendPart(hl7Wire, hl7('OLD-STYLE', '777').replace('OUL^R22^OUL_R22', 'ORU^R01').replace(/SPM[^\r]*\r/, ''));
    expect(hl7Wire.received).toContain('||ACK^R01^ACK|');
    expect(hl7Wire.received).toContain('MSA|AA|M-OLD-STYLE');
    await expect.poll(() => query("SELECT COUNT(*) AS logged FROM app_log WHERE log_message LIKE '%M-OLD-STYLE has a result, but no SPM segment%'"),
      { timeout: 15000 }).toEqual([{ logged: 1 }]);
    hl7Wire.received = '';
    hl7Wire.write(hl7('HL7-RESULT', '820'));
    await expect.poll(() => hl7Wire.received, { intervals: [5] }).toContain('MSA|AA');
    await forceStop();
    await start();
    await isStored('HL7-RESULT');
    expect(await query("SELECT COUNT(*) AS kept FROM raw_data WHERE data LIKE '%M-OLD-STYLE%'")).toEqual([{ kept: 1 }]);

    // The same for ASTM: stopped after the answer to the last frame, before EOT
    const answered = await connect(ASTM_PORT);
    await sendPart(answered, '\x05');
    for (const frame of astmFrames('ASTM-ANSWERED', '910')) {
      await sendPart(answered, frame);
    }
    await forceStop();
    expect(answered.received).not.toContain('\x15');
    await start();
    await isStored('ASTM-ANSWERED');

    // Stopped in the middle of a transmission, which the instrument sends again
    const interrupted = await connect(ASTM_PORT);
    await sendPart(interrupted, '\x05');
    for (const frame of astmFrames('INTERRUPTED', '333').slice(0, 3)) {
      await sendPart(interrupted, frame);
    }
    await forceStop();
    lis.available = true;
    await start();
    await sendAstm(await connect(ASTM_PORT), 'INTERRUPTED', '333');
    await isStored('INTERRUPTED');

    await expect.poll(async () => (await stored()).every(row => row.lims_sync_status === 1), { timeout: 60000 }).toBe(true);
    expect((await stored()).map(row => `${row.order_id} ${row.results}`).sort()).toEqual([
      'ASTM-ANSWERED 910', 'ASTM-RESULT 1250', "CLIENT-RESULT 1'2\\3", 'HL7-RESULT 820', 'INTERRUPTED 333'
    ]);
    const sent = lis.received.map(result => `${result.order_id} ${result.results} ${result.test_unit}`).sort();
    expect(sent).toEqual([
      'ASTM-ANSWERED 910 copies/mL', 'ASTM-RESULT 1250 copies/mL', "CLIENT-RESULT 1'2\\3 copies/mL", 'HL7-RESULT 820 copies/mL', 'INTERRUPTED 333 copies/mL'
    ]);

    // Forgotten while a result is on its way: the answer must not bring the connection back
    lis.held = [];
    await sendAstm(await connect(ASTM_PORT), 'LAST-SENT', '444');
    await expect.poll(() => lis.held.length, { timeout: 30000 }).toBeGreaterThan(0);
    const ask = (channel: string) => page.evaluate(name => (window as any).require('electron').ipcRenderer.invoke(name), channel);
    await ask('intelis-connection-forget');
    lis.held.forEach(accept => accept());
    await expect.poll(async () => (await stored()).find(row => row.order_id === 'LAST-SENT')?.lims_sync_status).toBe(1);
    expect((await ask('intelis-connection-get')).data.configured).toBe(false);
  } finally {
    await app?.close().catch(() => { /* already stopped */ });
    instrumentServer.close();
    lis.server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
