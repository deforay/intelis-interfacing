/**
 * Each transmission is stored once, in raw_data, and every result read from
 * it carries its identifier and only the records it was read from. These
 * tests run the real services against a real SQLite database built from the
 * application's own migrations, so what they check is the stored rows.
 */
import { describe, expect, it, vi } from 'vitest';
import { BehaviorSubject, Subject, firstValueFrom } from 'rxjs';
import { IntelisResultSyncService } from './intelis-result-sync.service';
import { DatabaseService } from './database.service';
import { InstrumentInterfaceService } from './instrument-interface.service';
import { RawDataProcessorService } from './raw-data-processor.service';
import { UtilitiesService } from './utilities.service';
import { ASTMHelperService } from './astm-helper.service';
import { HL7HelperService } from './hl7-helper.service';
import { ENQ, EOT, mllp } from '../testing/wire-harness';
import { M2000_RUN_SAMPLES, m2000Frames, m2000Message, m2000Session } from '../testing/fixtures/captured/abbott-m2000';
import { COBAS_4800_RUN, cobas4800Run } from '../testing/fixtures/captured/roche-cobas-4800';

// Loaded when the tests run: the test bundler cannot bundle node:sqlite.
const nodeRequire = (name: string) => require(name);
const { readdirSync, readFileSync } = nodeRequire('node:fs');
const { join } = nodeRequire('node:path');
const { createHash } = nodeRequire('node:crypto');
const { DatabaseSync } = nodeRequire('node:sqlite');
type DatabaseSync = any;

const MIGRATIONS = join(process.cwd(), 'app', 'sqlite-migrations');

function migratedDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).filter((name: string) => name.endsWith('.sql')).sort()) {
    database.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  return database;
}

interface Setup {
  database: DatabaseSync;
  dbService: any;
  service: InstrumentInterfaceService;
  processor: RawDataProcessorService;
  connection: any;
  store: { get(key: string): any; set: ReturnType<typeof vi.fn<(key: string, value: any) => void>> };
  receive(bytes: string): Promise<void>;
  rows(sql: string, params?: any[]): any[];
  setInstrument(changes: Record<string, unknown>): void;
}

function setup(protocol: 'hl7' | 'astm-checksum', machineType: string): Setup {
  const globalObject = globalThis as any;
  globalObject.window = globalObject.window ?? {};
  if (typeof globalObject.window.require !== 'function') {
    globalObject.window.require = (moduleName: string) => require(moduleName);
  }

  const database = migratedDatabase();
  const rows = (sql: string, params: any[] = []) => database.prepare(sql).all(...params).map((row: any) => ({ ...row }));
  const instrument: any = {
    analyzerMachineName: 'ANALYZER-1',
    analyzerMachineType: machineType,
    interfaceCommunicationProtocol: protocol,
    labName: 'LAB001'
  };
  const saved: Record<string, any> = {};
  const store = {
    get: (key: string) => key === 'instrumentsConfig' ? [instrument] : saved[key],
    set: vi.fn((key: string, value: any) => { saved[key] = value; })
  };

  // The real service without its constructor, which would start the
  // application's configuration subscriptions and MySQL.
  const dbService = Object.create(DatabaseService.prototype) as any;
  dbService.store = store;
  dbService.mysqlPool = null;
  dbService.commonSettings = {};
  dbService.resultRecordedSubject = { next: vi.fn() };
  dbService.usageRecordedSubject = { next: vi.fn() };
  dbService.checkMysqlConnection = (_params: unknown, _success: unknown, failure: (error: Error) => void) => failure(new Error('no MySQL'));
  dbService.recordTelemetryEvent = vi.fn().mockResolvedValue(true);
  dbService.execSqlite = async (sql: string, params: any[] = []) => {
    const statement = database.prepare(sql);
    if (/^\s*(select|pragma|with)\b/i.test(sql)) {
      return statement.all(...(params ?? [])).map((row: any) => ({ ...row }));
    }
    const result = statement.run(...(params ?? []));
    return { changes: Number(result.changes), lastID: Number(result.lastInsertRowid) };
  };

  const utilities = new UtilitiesService(null, null, { log: vi.fn() } as any);
  const service = new InstrumentInterfaceService(
    dbService,
    { connectionStack: new Map(), sendData: vi.fn(), disconnect: vi.fn() } as any,
    utilities,
    new HL7HelperService(utilities),
    new ASTMHelperService(utilities),
    store as any
  );
  const processor = new RawDataProcessorService(utilities, store as any, service);

  const connection = {
    connectionProtocol: protocol,
    connectionMode: 'tcpserver',
    instrumentId: 'ANALYZER-1',
    machineType,
    labName: 'LAB001',
    connectionSocket: { writable: true, write: vi.fn() },
    statusSubject: new BehaviorSubject(false),
    connectionAttemptStatusSubject: new BehaviorSubject(false),
    transmissionStatusSubject: new BehaviorSubject(false),
    errorOccurred: false,
    reconnectAttempts: 0
  };
  (service as any).tcpService.connectionStack.set('key', connection);

  return {
    database,
    dbService,
    service,
    processor,
    connection,
    store,
    rows,
    setInstrument: changes => Object.assign(instrument, changes),
    async receive(bytes: string) {
      service.handleTCPResponse('key', Buffer.from(bytes, 'binary'));
      // Let the writes, which go through promises, land.
      for (let i = 0; i < 20; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  };
}

const COBAS_4800_MESSAGE = cobas4800Run('MSG-4800-RUN', COBAS_4800_RUN);

describe('a transmission received live', () => {
  it('is stored once with an identifier and fingerprint that each of its results carries', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));

    const [transmission] = s.rows('SELECT * FROM raw_data');
    expect(transmission.transmission_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(transmission.sha256).toBe(createHash('sha256').update(transmission.data, 'utf8').digest('hex'));

    const results = s.rows('SELECT order_id, transmission_id, raw_text FROM orders ORDER BY id');
    expect(results).toHaveLength(COBAS_4800_RUN.length);
    expect(new Set(results.map(result => result.transmission_id))).toEqual(new Set([transmission.transmission_id]));
  });

  it('gives each result of a batch only the segments it was read from', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));

    for (const result of s.rows('SELECT order_id, raw_text FROM orders')) {
      const others = COBAS_4800_RUN.map(sample => sample.sampleId).filter(id => id !== result.order_id);
      expect(result.raw_text).toMatch(/^MSH\|/);
      expect(result.raw_text).toContain(result.order_id);
      for (const other of others) {
        expect(result.raw_text).not.toContain(other);
      }
      expect(result.raw_text.length).toBeLessThan(COBAS_4800_MESSAGE.length / 2);
    }
  });

  it('gives each ASTM result the records of its own order', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    await s.receive(m2000Session(M2000_RUN_SAMPLES));

    const results = s.rows('SELECT order_id, raw_text FROM orders');
    expect(results).toHaveLength(M2000_RUN_SAMPLES.length);
    for (const result of results) {
      const orderRecords = result.raw_text.split('<CR>').filter((record: string) => /^\d*O\|/.test(record));
      expect(orderRecords).toHaveLength(1);
      expect(orderRecords[0]).toContain(result.order_id);
      expect(result.raw_text).toMatch(/^\d*H\|/);
    }
  });
});

describe('the records a result keeps', () => {
  it('gives each order of a two-patient ASTM batch its own patient record, not the next one\'s', () => {
    const utilities = new UtilitiesService(null, null, { log: vi.fn() } as any);
    const astm = new ASTMHelperService(utilities);
    const records = [
      'H|\\^&|||ANALYZER^1.0|||||||P|1|20260101120000',
      'P|1|||PATIENT-ONE',
      'O|1|S1||^^^HIV|R|20260101110000|||||||||||||||||||F',
      'R|1|^^^HIV|120|cp/mL||||F||op||20260101115000',
      'P|2|||PATIENT-TWO',
      'C|1||patient two comment',
      'O|1|S2||^^^HIV|R|20260101110000|||||||||||||||||||F',
      'R|1|^^^HIV|<40|cp/mL||||F||op||20260101115000',
      'L|1|N'
    ];

    const [first, second] = astm.extractASTMResults(records, records.join('<CR>')).results;

    expect(first.raw_text.split('<CR>')).toEqual([records[0], records[1], records[2], records[3]]);
    expect(second.raw_text.split('<CR>')).toEqual([records[0], records[4], records[5], records[6], records[7]]);
  });
});

describe('an ASTM save that takes too long', () => {
  // The page stops waiting after two minutes, and the database can still finish
  it('stores each result once when the save succeeds after all', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const write = s.dbService.execSqlite;
    let late = true;
    s.dbService.execSqlite = async (sql: string, params: any[]) => {
      const result = await write(sql, params);
      if (late && /INSERT INTO `?orders/i.test(sql)) {
        late = false;
        throw new Error('SQLite query timed out after 120000ms');
      }
      return result;
    };

    await s.receive(m2000Session(M2000_RUN_SAMPLES));

    expect(late).toBe(false);
    const stored = s.rows('SELECT order_id, ingestion_id FROM orders');
    expect(stored).toHaveLength(M2000_RUN_SAMPLES.length);
    expect(new Set(stored.map(result => result.ingestion_id)).size).toBe(M2000_RUN_SAMPLES.length);
    expect(s.dbService.recordTelemetryEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ failureCode: 'result_persistence_failed' })
    );
    const counted = s.dbService.recordTelemetryEvent.mock.calls.filter(([event]: any[]) => ['test.processed', 'control.processed'].includes(event.eventType));
    expect(counted).toHaveLength(M2000_RUN_SAMPLES.length);
  });
});

describe('a transmission with UTF-8 text', () => {
  it('is stored as the same bytes that arrived', async () => {
    const s = setup('hl7', 'generic');
    const bytes = Buffer.from(mllp(COBAS_4800_MESSAGE.replace('Target Not Detected', 'NON D\u00c9TECT\u00c9')), 'utf8');
    await s.receive(bytes.toString('binary'));

    const [{ stored, sha256 }] = s.rows('SELECT CAST(data AS BLOB) AS stored, sha256 FROM raw_data');
    expect(Buffer.from(stored).equals(bytes)).toBe(true);
    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  });
});

describe('reading an HL7 message', () => {
  it('keeps the other specimens when one cannot be read', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const hl7Helper = (s.service as any).hl7Helper;
    const extract = hl7Helper.extractHL7OrderAndTestIDs.bind(hl7Helper);
    let calls = 0;
    vi.spyOn(hl7Helper, 'extractHL7OrderAndTestIDs').mockImplementation((...args: any[]) => {
      if (++calls === 2) {
        throw new Error('unreadable specimen');
      }
      return extract(...args);
    });

    await s.receive(mllp(COBAS_4800_MESSAGE));

    expect(s.rows('SELECT order_id FROM orders')).toHaveLength(COBAS_4800_RUN.length - 1);
  });

  it('reports a reprocessed transmission as failed when one specimen cannot be read', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const hl7Helper = (s.service as any).hl7Helper;
    const extract = hl7Helper.extractHL7OrderAndTestIDs.bind(hl7Helper);
    const unreadableSample = COBAS_4800_RUN[1].sampleId;
    vi.spyOn(hl7Helper, 'extractHL7OrderAndTestIDs').mockImplementation((...args: any[]) => {
      const ids = extract(...args);
      if (ids.order_id === unreadableSample) {
        throw new Error('unreadable specimen');
      }
      return ids;
    });
    await s.receive(mllp(COBAS_4800_MESSAGE));

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ success: 0, failed: 1, unchanged: COBAS_4800_RUN.length - 1 });
  });
});

describe('reprocessing a specimen with no result', () => {
  it('stores nothing for a specimen group with only a run-time range, and reports reprocessing it as failed', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    // The second group keeps its run-time range but lost its result OBX.
    const groups = COBAS_4800_MESSAGE.split('\r');
    let spmSeen = 0;
    const message = groups.filter(segment => {
      if (segment.startsWith('SPM|')) spmSeen++;
      return !(spmSeen === 2 && segment.startsWith('OBX|2|'));
    }).join('\r');
    await s.receive(mllp(message));
    expect(s.rows('SELECT results FROM orders WHERE order_id = ?', [COBAS_4800_RUN[1].sampleId])).toEqual([]);
    expect(s.rows('SELECT order_id FROM orders')).toHaveLength(COBAS_4800_RUN.length - 1);

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ success: 0, failed: 1, unchanged: COBAS_4800_RUN.length - 1 });
  });
});

describe('reprocessing', () => {
  it('stores nothing again when every result is already stored as read', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    const before = s.rows('SELECT id FROM orders').length;

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ success: 1, failed: 0, saved: 0, unchanged: before });
    expect(s.rows('SELECT id FROM orders')).toHaveLength(before);
  });

  it('stores a final result over one stored as preliminary, though result_status is the same', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    s.database.exec("UPDATE orders SET result_status_as_sent = 'P' WHERE order_id = 'VL260004'");

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ saved: 1, unchanged: COBAS_4800_RUN.length - 1 });
    expect(s.rows("SELECT result_status_as_sent FROM orders WHERE order_id = 'VL260004' ORDER BY id")).toEqual([
      { result_status_as_sent: 'P' }, { result_status_as_sent: 'F' }
    ]);
  });

  it('stores a result that now reads differently as a repeat linked to the same transmission', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    const [transmission] = s.rows('SELECT transmission_id FROM raw_data');

    s.setInstrument({ resultRules: [{ match: 'exact', value: 'Invalid', replaceWith: 'Invalid run' }] });
    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ saved: 1, unchanged: COBAS_4800_RUN.length - 1 });
    const repeat = s.rows('SELECT * FROM orders WHERE repeated = 1');
    expect(repeat).toHaveLength(1);
    expect(repeat[0]).toMatchObject({ order_id: 'VL260004', results: 'Invalid run', transmission_id: transmission.transmission_id });
  });

  // The LIS has the wrong value as its newest one until the correct one is sent again
  it('stores the correct result again after a wrong rule was used and then corrected', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    const values = () => s.rows("SELECT results, repeated, lims_sync_status FROM orders WHERE order_id = 'VL260004' ORDER BY id");

    s.setInstrument({ resultRules: [{ match: 'exact', value: 'Invalid', replaceWith: 'Not Detected' }] });
    await s.processor.reprocessMatching('sqlite', {});
    s.database.exec('UPDATE orders SET lims_sync_status = 1');
    s.setInstrument({ resultRules: [] });

    expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 1, unchanged: COBAS_4800_RUN.length - 1 });
    expect(values()).toEqual([
      { results: 'Invalid', repeated: 0, lims_sync_status: 1 },
      { results: 'Not Detected', repeated: 1, lims_sync_status: 1 },
      { results: 'Invalid', repeated: 1, lims_sync_status: 0 }
    ]);
    // Only one time
    expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 0, unchanged: COBAS_4800_RUN.length });
  });

  describe('when the sample was tested again', () => {
    const LATER = COBAS_4800_MESSAGE.replace('MSG-4800-RUN', 'MSG-4800-LATER').replaceAll('Invalid', 'Target Not Detected');
    const wrongRule = (value: string) => ({ resultRules: [{ match: 'contains', value, replaceWith: 'Wrong' }] });
    const newest = (s: Setup) => s.rows("SELECT results FROM orders WHERE order_id = 'VL260004' ORDER BY id DESC LIMIT 1")[0].results;

    it('does not send the older result after the newer one', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      await s.receive(mllp(COBAS_4800_MESSAGE));
      s.setInstrument(wrongRule('d'));
      await s.processor.reprocessMatching('sqlite', {});
      expect(newest(s)).toBe('Wrong');
      s.setInstrument({ resultRules: [] });
      await s.receive(mllp(LATER));

      expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 0 });

      expect(newest(s)).toBe('Target Not Detected');
    });

    it('does not send the older result after a newer one that reprocessing recovered', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      await s.receive(mllp(COBAS_4800_MESSAGE));
      const last = s.rows('SELECT MAX(id) AS id FROM orders')[0].id;
      await s.receive(mllp(LATER));
      // As when the version of that day could not read it
      s.database.exec(`DELETE FROM orders WHERE id > ${last}`);

      await s.processor.reprocessMatching('sqlite', {});
      expect(newest(s)).toBe('Target Not Detected');

      expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 0 });
      expect(newest(s)).toBe('Target Not Detected');
    });

    it('sends the newer result last when only the older transmission is reprocessed', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      await s.receive(mllp(COBAS_4800_MESSAGE));
      await s.receive(mllp(LATER));
      s.database.exec('UPDATE orders SET lims_sync_status = 1');
      s.setInstrument(wrongRule('i'));
      const counted = () => s.dbService.recordTelemetryEvent.mock.calls.filter(([event]: any) => event.eventType === 'test.processed').length;
      const before = counted();

      const status = await s.processor.reprocessRawData(s.rows('SELECT * FROM raw_data ORDER BY id').slice(0, 1));

      // The statistics do not count the copies as tests
      const copies = s.rows("SELECT id FROM orders WHERE repeated = 1 AND results <> 'Wrong'").length;
      expect(copies).toBeGreaterThan(0);
      expect(counted() - before).toBe(status.saved - copies);
      const stored = s.rows("SELECT * FROM orders WHERE order_id = 'VL260004' ORDER BY id");
      expect(stored.map(row => row.results)).toEqual(['Invalid', 'Target Not Detected', 'Wrong', 'Target Not Detected']);
      const { id, ingestion_id, repeated, lims_sync_status, added_on, ...copy } = stored[3];
      expect({ repeated, lims_sync_status }).toEqual({ repeated: 1, lims_sync_status: 0 });
      expect(ingestion_id).not.toBe(stored[1].ingestion_id);
      expect(stored[1]).toMatchObject(copy);
      // Only one time
      expect(await s.processor.reprocessRawData(s.rows('SELECT * FROM raw_data ORDER BY id').slice(0, 1))).toMatchObject({ saved: 0 });
    });

    it('goes by the test time when the instrument sends an old result late', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      const timed = (message: string, year: string) => message.replace(/^(OBX.*\|)20\d\d(\d{10})/gm, `$1${year}$2`);
      expect(timed(LATER, '2027')).not.toBe(LATER);
      await s.receive(mllp(timed(LATER, '2027')));
      await s.receive(mllp(timed(COBAS_4800_MESSAGE, '2026')));
      expect(newest(s)).toBe('Invalid');

      await s.processor.reprocessMatching('sqlite', {});
      expect(newest(s)).toBe('Target Not Detected');
      expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 0 });

      s.setInstrument(wrongRule('i'));
      await s.processor.reprocessMatching('sqlite', {});
      expect(newest(s)).toBe('Target Not Detected');
    });

    it('sends nothing again when it is not certain which result is the latest one', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      await s.receive(mllp(COBAS_4800_MESSAGE));
      await s.receive(mllp(LATER));
      // As with raw data that only MySQL has
      s.database.exec('UPDATE orders SET result_accepted_date_time = NULL');
      s.database.exec("UPDATE orders SET transmission_id = 'not-here' WHERE results = 'Target Not Detected'");
      s.setInstrument(wrongRule('i'));

      await s.processor.reprocessRawData(s.rows('SELECT * FROM raw_data ORDER BY id').slice(0, 1));

      expect(s.rows("SELECT results FROM orders WHERE order_id = 'VL260004' ORDER BY id").map(row => row.results))
        .toEqual(['Invalid', 'Target Not Detected', 'Wrong']);
      expect(await s.dbService.latestResult(s.rows("SELECT * FROM orders WHERE order_id = 'VL260004' LIMIT 1")[0])).toBeUndefined();
    });

    it('does not guess the order of two results with the same test time when one has no transmission', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      await s.receive(mllp(COBAS_4800_MESSAGE));
      await s.receive(mllp(LATER));
      // As a result from before 4.8.0 that Compact Storage could not link
      s.database.exec("UPDATE orders SET transmission_id = NULL WHERE results = 'Target Not Detected'");

      await s.processor.reprocessRawData(s.rows('SELECT * FROM raw_data ORDER BY id').slice(0, 1));

      expect(newest(s)).toBe('Target Not Detected');
    });

    it('keeps a unitless negative last when an older quantified result is recovered or reinterpreted', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      const sampleId = 'VL230101';
      const negative = 'Target Not Detected';
      await s.receive(mllp(cobas4800Run('OLD', [{ sampleId, value: '4.12E+03 cp/mL' }])));
      await s.receive(mllp(cobas4800Run('NEW', [{ sampleId, value: negative }])));
      s.database.exec('DELETE FROM orders WHERE id = 1');
      const older = s.rows('SELECT * FROM raw_data ORDER BY id LIMIT 1');
      const last = () => s.rows('SELECT results, test_unit FROM orders ORDER BY id DESC LIMIT 1')[0];

      await s.processor.reprocessRawData(older);
      expect.soft(last()).toEqual({ results: negative, test_unit: '' });
      // A rule can make the text equal while the units still differ.
      s.setInstrument({ resultRules: [{ match: 'contains', value: '4.12', replaceWith: negative }] });
      await s.processor.reprocessRawData(older);
      expect(last()).toEqual({ results: negative, test_unit: '' });
      expect(await s.processor.reprocessRawData(older)).toMatchObject({ saved: 0 });

      // An earlier parser produced an extra unit for the newest transmission.
      // Re-reading it must not resurrect that value beside the negative.
      const newest = s.rows('SELECT * FROM raw_data ORDER BY id DESC LIMIT 1');
      s.database.exec("UPDATE orders SET test_unit = '1/mL', results = 'obsolete' WHERE id = 2");
      expect(await s.processor.reprocessRawData(newest)).toMatchObject({ saved: 0 });
      s.database.exec('UPDATE orders SET id = 100 WHERE id = 2');
      expect(await s.processor.reprocessRawData(newest)).toMatchObject({ saved: 1 });
      expect(s.rows('SELECT results, test_unit FROM orders WHERE id > 100')).toEqual([{ results: negative, test_unit: '' }]);
    });

    it.each([
      ['3.0', false],
      ['1004', true]
    ] as const)('restores both units after an older %s cp/mL is stored', async (older, includeLog) => {
      const s = setup('hl7', 'roche-cobas-4800');
      const sample = { order_id: 'S1', test_type: 'VL' };
      const latest = [
        { ...sample, transmission_id: 'new', test_unit: 'cp/mL', results: '1000' },
        { ...sample, transmission_id: 'new', test_unit: 'log', results: '3.0' }
      ];
      const add = s.database.prepare(
        "INSERT INTO orders (order_id, test_type, results, test_unit, transmission_id, result_accepted_date_time) VALUES ('S1', 'VL', ?, ?, ?, ?)"
      );
      for (const row of latest) add.run(row.results, row.test_unit, 'new', '2026-01-02 10:00:00');
      add.run(older, 'cp/mL', 'old', '2026-01-01 10:00:00');
      if (includeLog) add.run('3.0', 'log', 'old', '2026-01-01 10:00:00');

      const service = s.service as any;
      // A corrected rule must restore the affected unit even when another unit has its previous value.
      const corrected = [{ ...latest[0], results: '999' }, { ...latest[1], results: '1000' }];
      expect.soft(await service.isReplaced(corrected[0], corrected)).toBe(true);
      const restore = () => service.keepLatestLast(sample, s.connection, {});
      expect(await restore()).toBe(true);
      expect(await service.isReplaced(latest[0], latest)).toBe(false);
      expect(await restore()).toBe(true);
      expect(s.rows("SELECT results FROM orders WHERE transmission_id = 'new' ORDER BY id").map(row => row.results))
        .toEqual(['1000', '3.0', '1000', '3.0']);
    });

    it('stores the copies of a result with two units together or not at all', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      const add = (id: string, value: string, unit: string, time: string) => s.database.prepare(
        "INSERT INTO orders (order_id, test_type, results, test_unit, transmission_id, result_accepted_date_time, ingestion_id) VALUES ('S1', 'VL', ?, ?, ?, ?, ?)"
      ).run(value, unit, id, time, `${id}-${unit}`);
      add('new', '1000', 'cp/mL', '2026-01-02 10:00:00');
      add('new', '3.0', 'log', '2026-01-02 10:00:00');
      add('old', '20', 'cp/mL', '2026-01-01 10:00:00');
      const log = vi.spyOn((s.service as any).utilitiesService, 'logger');
      const keep = () => (s.service as any).keepLatestLast({ order_id: 'S1', test_type: 'VL' }, s.connection, {});
      const values = () => s.rows("SELECT results FROM orders WHERE order_id = 'S1' ORDER BY id").map(row => row.results);

      s.database.exec("CREATE TRIGGER full BEFORE INSERT ON orders WHEN NEW.results = '3.0' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
      expect(await keep()).toBe(false);
      expect(values()).toEqual(['1000', '3.0', '20']);
      expect(log).toHaveBeenCalledWith('error', expect.stringContaining('disk full'), 'ANALYZER-1');

      s.database.exec('DROP TRIGGER full');
      expect(await keep()).toBe(true);
      expect(values()).toEqual(['1000', '3.0', '20', '1000', '3.0']);
      expect(JSON.stringify(log.mock.calls)).not.toContain('S1');
    });

    it('does not take an older test as the latest one because a test time between them is missing', async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      for (const [index, time] of ['2026-01-01 12:00:00', null, '2026-01-01 10:00:00'].entries()) {
        s.database.prepare("INSERT INTO raw_data (data, machine, transmission_id) VALUES ('x', 'ANALYZER-1', ?)").run(`t${index}`);
        s.database.prepare("INSERT INTO orders (order_id, test_type, results, transmission_id, result_accepted_date_time, ingestion_id) VALUES ('S1', 'VL', ?, ?, ?, ?)")
          .run(`${index}`, `t${index}`, time, `i${index}`);
      }

      expect(await s.dbService.latestResult({ order_id: 'S1', test_type: 'VL' })).toBeUndefined();
    });

    // The letter i is in the older value only, the letter d is in both
    for (const [changed, letter] of [['only the older one', 'i'], ['both', 'd']]) {
      it(`sends only the newer result again when ${changed} had the wrong value`, async () => {
        const s = setup('hl7', 'roche-cobas-4800');
        await s.receive(mllp(COBAS_4800_MESSAGE));
        await s.receive(mllp(LATER));
        s.setInstrument(wrongRule(letter));
        await s.processor.reprocessRawData(s.rows('SELECT * FROM raw_data ORDER BY id').slice(0, letter === 'i' ? 1 : 2));
        // As versions before 5.0.3 left it, with the older result as the newest row
        if (letter === 'i') s.database.exec("DELETE FROM orders WHERE repeated = 1 AND results = 'Target Not Detected'");
        const count = () => s.rows("SELECT id FROM orders WHERE order_id = 'VL260004'").length;
        const before = count();
        expect(newest(s)).toBe('Wrong');
        s.setInstrument({ resultRules: [] });

        await s.processor.reprocessMatching('sqlite', {});

        expect(newest(s)).toBe('Target Not Detected');
        expect(count()).toBe(before + 1);
        expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ saved: 0 });
      });
    }
  });

  it('counts an analyzer\'s order query as holding no results, not as a failure', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const query = [
      'MSH|^~\\&|cobas 4800 software 2.2.0.1509|""|LIS|LIS Facility|20250415151356+0200||QBP^Q11^QBP_Q11|Q-1|P|2.5.1|||ER|AL||UNICODE UTF-8|||LAB-27^IHE',
      'QPD|WOS^Work Order Step^IHELAW|Q-1-1|VL0001',
      'RCP|I||R'
    ].join('\r');
    await s.receive(mllp(query));
    await s.receive(mllp(COBAS_4800_MESSAGE));

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ processedCount: 2, success: 1, empty: 1, failed: 0 });
  });

  it('counts an ASTM session with no order record as holding no results', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    s.database.prepare('INSERT INTO raw_data (data, machine, instrument_id) VALUES (?, ?, ?)')
      .run('\x021H|\\^&|||m2000\rQ|1|ALL||^^^\rL|1|N\r\x0333\r\n', 'ANALYZER-1', 'ANALYZER-1');

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ processedCount: 1, empty: 1, failed: 0 });
  });

  it('counts ASTM reprocessed under an HL7 setting as a failure, not as holding no results', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    s.database.prepare('INSERT INTO raw_data (data, machine, instrument_id) VALUES (?, ?, ?)')
      .run('\x021H|\\^&|||ANALYZER\rP|1\rO|1|VL0001||^^^HIV\rR|1|^^^HIV|1250|cp/mL\rL|1|N\r\x0333\r\n', 'ANALYZER-1', 'ANALYZER-1');

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ processedCount: 1, empty: 0, failed: 1 });
  });

  it('counts an ASTM session with results but no readable order as a failure', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    s.database.prepare('INSERT INTO raw_data (data, machine, instrument_id) VALUES (?, ?, ?)')
      .run('\x021H|\\^&|||m2000\rP|1\rR|1|^^^HIV|1250|cp/mL\rL|1|N\r\x0333\r\n', 'ANALYZER-1', 'ANALYZER-1');

    const status = await s.processor.reprocessMatching('sqlite', {});

    expect(status).toMatchObject({ processedCount: 1, empty: 0, failed: 1 });
  });

  it('reprocesses only the transmissions the filter matches, a batch at a time', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    for (let i = 0; i < 25; i++) {
      await s.receive(mllp(cobas4800Run(`MSG-${i}`, [{ sampleId: `VL-${i}`, value: 'Target Not Detected' }])));
    }
    s.database.exec("UPDATE raw_data SET added_on = '2026-01-10 10:00:00' WHERE id <= 5");
    s.database.exec("UPDATE raw_data SET added_on = '2026-01-11 23:59:59' WHERE id BETWEEN 6 AND 7");
    s.database.exec("UPDATE raw_data SET added_on = '2026-01-12 00:00:00' WHERE id > 7");

    const status = await s.processor.reprocessMatching('sqlite', { instrumentId: 'ANALYZER-1', from: '2026-01-10', to: '2026-01-11' });

    expect(status).toMatchObject({ totalCount: 7, processedCount: 7, success: 7, unchanged: 7, saved: 0 });
  });

  it('stops when asked and reports how far it got', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    for (let i = 0; i < 30; i++) {
      await s.receive(mllp(cobas4800Run(`MSG-${i}`, [{ sampleId: `VL-${i}`, value: 'Target Not Detected' }])));
    }
    const subscription = s.processor.getReprocessingStatus().subscribe(status => {
      if (status.processedCount === 3) {
        s.processor.cancel();
      }
    });

    const status = await s.processor.reprocessMatching('sqlite', {});
    subscription.unsubscribe();

    expect(status.cancelled).toBe(true);
    expect(status.processedCount).toBe(3);
    expect(status.totalCount).toBe(30);
  });
});

describe('compacting storage', () => {
  /** Stores a transmission and results the way builds before identifiers did. */
  function storeAsOldBuild(s: Setup, message: string, receivedAt: string, resultStoredAt: string) {
    s.database.prepare('INSERT INTO raw_data (data, machine, instrument_id, added_on) VALUES (?, ?, ?, ?)')
      .run(mllp(message), 'ANALYZER-1', 'ANALYZER-1', receivedAt);
    const insert = s.database.prepare(`INSERT INTO orders
      (order_id, test_id, test_type, results, results_as_sent, raw_text, added_on, lims_sync_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)`);
    for (const result of s.service.readHL7Results(s.connection, message, false)) {
      // Older builds kept the whole message on every result.
      insert.run(result.order_id, result.test_id, result.test_type, result.results, result.results, message, resultStoredAt);
    }
  }

  /** Starts the background compaction now and waits for it to end. */
  async function compactInBackground(s: Setup) {
    s.processor.scheduleAutomaticCompaction(0);
    await new Promise(resolve => setTimeout(resolve, 0));
    await (s.processor as any).backgroundRun;
  }

  it('compacts older results by itself, once', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');

    await compactInBackground(s);

    const [transmission] = s.rows('SELECT transmission_id FROM raw_data');
    expect(s.rows('SELECT transmission_id FROM orders').every(row => row.transmission_id === transmission.transmission_id)).toBe(true);
    const walk = vi.spyOn(s.dbService, 'countUnlinkedResults');
    await compactInBackground(s);
    expect(walk).not.toHaveBeenCalled();
  });

  it('records a database with nothing to link without reading its transmissions', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    const read = vi.spyOn(s.dbService, 'nextRawDataBatch');

    await compactInBackground(s);

    expect(read).not.toHaveBeenCalled();
    expect(s.store.set).toHaveBeenCalledWith('storageCompacted', { sqlite: expect.any(String) });
  });

  it('gives way when stopped, and compacts again at the next start', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const read = s.dbService.nextRawDataBatch.bind(s.dbService);
    const slowRead = vi.spyOn(s.dbService, 'nextRawDataBatch').mockImplementationOnce(async (...args: any[]) => {
      await gate;
      return read(...args);
    });

    s.processor.scheduleAutomaticCompaction(0);
    await vi.waitFor(() => expect(slowRead).toHaveBeenCalled());
    const stopped = s.processor.stopBackgroundCompaction();
    release();
    await stopped;

    expect(s.rows('SELECT transmission_id FROM orders WHERE transmission_id IS NOT NULL')).toHaveLength(0);
    expect(s.store.set).not.toHaveBeenCalledWith('storageCompacted', expect.anything());

    await compactInBackground(s);
    expect(s.rows('SELECT transmission_id FROM orders WHERE transmission_id IS NULL')).toHaveLength(0);
  });

  it('leaves results still to be sent, or stored in the last week, to Compact Storage', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const [pending, fresh] = s.rows('SELECT id FROM orders ORDER BY id LIMIT 2').map(row => row.id);
    s.database.prepare('UPDATE orders SET lims_sync_status = 0 WHERE id = ?').run(pending);
    s.database.prepare('UPDATE orders SET added_on = ? WHERE id = ?').run(recent, fresh);

    await compactInBackground(s);

    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL ORDER BY id').map(row => row.id)).toEqual([pending, fresh]);
    await s.processor.compactStorage('sqlite');
    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL')).toHaveLength(0);
  });

  it('leaves results the result webhook has not delivered, once forwarding is set up', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    s.store.set('resultWebhookConfigured', true);
    s.database.prepare('UPDATE orders SET result_webhook_status = 1').run();
    const [undelivered] = s.rows('SELECT id FROM orders ORDER BY id LIMIT 1').map(row => row.id);
    s.database.prepare('UPDATE orders SET result_webhook_status = 0 WHERE id = ?').run(undelivered);

    await compactInBackground(s);

    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL').map(row => row.id)).toEqual([undelivered]);
  });

  it('asks for the database to be rewritten at the next start only when compacting freed real space', async () => {
    const small = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(small, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    await compactInBackground(small);
    expect(small.store.get('storageReclaimPending')?.sqlite).toBeUndefined();

    const large = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(large, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const threshold = (RawDataProcessorService as any).RECLAIM_MIN_CHARACTERS;
    (RawDataProcessorService as any).RECLAIM_MIN_CHARACTERS = 1;
    try {
      await compactInBackground(large);
    } finally {
      (RawDataProcessorService as any).RECLAIM_MIN_CHARACTERS = threshold;
    }
    expect(large.store.get('storageReclaimPending')).toMatchObject({ sqlite: expect.any(String) });
  });

  it('keeps the space a stopped run freed toward the rewrite', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    // Compaction walks newest first: the eight-sample run, whose copies it
    // trims, comes before the one-sample run it is stopped ahead of.
    storeAsOldBuild(s, cobas4800Run('MSG-FIRST', [{ sampleId: 'VL-FIRST', value: 'Target Not Detected' }]), '2025-08-16 04:00:00', '2025-08-16 04:00:02');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const subscription = s.processor.backgroundCompaction$.subscribe(progress => {
      if (progress) void s.processor.stopBackgroundCompaction();
    });

    await compactInBackground(s);
    subscription.unsubscribe();

    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL').length).toBeGreaterThan(0);
    expect(s.store.get('storageReclaimPending')?.freedCharacters).toBeGreaterThan(0);
    expect(s.store.get('storageCompacted')).toBeUndefined();
  });

  it('keeps the space a failed run freed toward the rewrite', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, cobas4800Run('MSG-FIRST', [{ sampleId: 'VL-FIRST', value: 'Target Not Detected' }]), '2025-08-16 04:00:00', '2025-08-16 04:00:02');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const read = s.dbService.nextRawDataBatch.bind(s.dbService);
    vi.spyOn(s.dbService, 'nextRawDataBatch')
      .mockImplementationOnce(async (...args: any[]) => (await read(...args)).slice(0, 1))
      .mockRejectedValueOnce(new Error('database went away'));

    await compactInBackground(s);

    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NOT NULL').length).toBeGreaterThan(0);
    expect(s.store.get('storageReclaimPending')?.freedCharacters).toBeGreaterThan(0);
    expect(s.store.get('storageCompacted')).toBeUndefined();
  });

  it('does not link a result that was requeued for sending after it was read', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const [row] = s.rows('SELECT id, LENGTH(raw_text) AS length FROM orders LIMIT 1');
    s.database.prepare('UPDATE orders SET lims_sync_status = 0 WHERE id = ?').run(row.id);

    const linked = await s.dbService.linkResultToTransmission(
      'sqlite', row.id, 'transmission-1', 'MSH|short', row.length, { storedBefore: '2099-01-01 00:00:00', webhookDelivered: false }
    );

    expect(linked).toBe(false);
    expect(s.rows('SELECT transmission_id FROM orders WHERE id = ?', [row.id])[0].transmission_id).toBeNull();
  });

  it('links a result the webhook has not delivered only while the webhook is off', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const [row] = s.rows('SELECT id, LENGTH(raw_text) AS length FROM orders LIMIT 1');
    s.database.prepare('UPDATE orders SET lims_sync_status = 1, result_webhook_status = 0 WHERE id = ?').run(row.id);
    const link = (webhookDelivered: boolean) => s.dbService.linkResultToTransmission(
      'sqlite', row.id, 'transmission-1', 'MSH|short', row.length, { storedBefore: '2099-01-01 00:00:00', webhookDelivered }
    );

    expect(await link(true)).toBe(false);
    expect(s.rows('SELECT transmission_id FROM orders WHERE id = ?', [row.id])[0].transmission_id).toBeNull();

    expect(await link(false)).toBe(true);
    expect(s.rows('SELECT transmission_id FROM orders WHERE id = ?', [row.id])[0].transmission_id).toBe('transmission-1');
  });

  it('waits for a run the operator started before compacting in the background', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const count = vi.spyOn(s.dbService, 'countUnlinkedResults');
    let finishManualRun: () => void = () => {};
    const manualRun = s.processor.holdingBackgroundCompaction(() => new Promise<void>(resolve => { finishManualRun = resolve; }));

    s.processor.scheduleAutomaticCompaction(5);
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(count).not.toHaveBeenCalled();

    finishManualRun();
    await manualRun;
    await vi.waitFor(() => expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL')).toHaveLength(0));
  });

  it('links each result to its transmission and keeps only its own segments', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const expected = s.service.readHL7Results(s.connection, COBAS_4800_MESSAGE, false);

    const report = await s.processor.compactStorage('sqlite');

    const [transmission] = s.rows('SELECT * FROM raw_data');
    expect(transmission.transmission_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(transmission.data).toBe(mllp(COBAS_4800_MESSAGE));
    expect(transmission.sha256).toBe(createHash('sha256').update(transmission.data, 'utf8').digest('hex'));
    expect(report).toMatchObject({ transmissions: 1, linkedResults: COBAS_4800_RUN.length, trimmedResults: COBAS_4800_RUN.length });
    for (const row of s.rows('SELECT order_id, transmission_id, raw_text FROM orders')) {
      expect(row.transmission_id).toBe(transmission.transmission_id);
      expect(row.raw_text).toBe(expected.find(result => result.order_id === row.order_id).raw_text);
    }
  });

  it('links but keeps whole a result when the sample ran twice alike in the transmission', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const twice = cobas4800Run('MSG-TWICE', [
      { sampleId: 'VL260001', value: 'Target Not Detected' },
      { sampleId: 'VL260001', value: 'Target Not Detected' },
      { sampleId: 'VL260002', value: '< Titer min' }
    ]);
    s.database.prepare('INSERT INTO raw_data (data, machine, instrument_id, added_on) VALUES (?, ?, ?, ?)')
      .run(mllp(twice), 'ANALYZER-1', 'ANALYZER-1', '2025-08-17 04:00:00');
    const insert = s.database.prepare(`INSERT INTO orders
      (order_id, test_id, test_type, results, results_as_sent, raw_text, added_on, lims_sync_status)
      VALUES (?, ?, ?, ?, ?, ?, '2025-08-17 04:00:02', 1)`);
    for (const result of s.service.readHL7Results(s.connection, twice, false)) {
      insert.run(result.order_id, result.test_id, result.test_type, result.results, result.results, twice);
    }

    const report = await s.processor.compactStorage('sqlite');

    expect(report).toMatchObject({ linkedResults: 3, trimmedResults: 1 });
    for (const row of s.rows("SELECT raw_text, transmission_id FROM orders WHERE order_id = 'VL260001'")) {
      expect(row.transmission_id).not.toBeNull();
      expect(row.raw_text).toBe(twice);
    }
  });

  it('leaves whole a result whose transmission is not stored', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    // The same sample in a message whose transmission was never stored.
    const lost = COBAS_4800_MESSAGE.replace('MSG-4800-RUN', 'MSG-NOT-STORED');
    s.database.prepare(`INSERT INTO orders (order_id, test_type, results, raw_text, added_on, lims_sync_status)
      VALUES ('VL260001', 'HIV', 'Target Not Detected', ?, '2025-08-18 09:00:00', 1)`).run(lost);

    await s.processor.compactStorage('sqlite');

    const [kept] = s.rows("SELECT transmission_id, raw_text FROM orders WHERE raw_text LIKE '%MSG-NOT-STORED%'");
    expect(kept).toEqual({ transmission_id: null, raw_text: lost });
  });

  it('does not link a result stored well before the transmission arrived', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    // The analyzer sent the same message again an hour later; only the
    // results of the second sending are that transmission's.
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 05:00:00', '2025-08-17 04:00:02');

    const report = await s.processor.compactStorage('sqlite');

    expect(report.linkedResults).toBe(0);
    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL')).toHaveLength(COBAS_4800_RUN.length);
  });

  it('never changes a stored transmission', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    storeAsOldBuild(s, COBAS_4800_MESSAGE, '2025-08-17 04:00:00', '2025-08-17 04:00:02');
    const [before] = s.rows('SELECT data, added_on, instrument_id, machine FROM raw_data');

    await s.processor.compactStorage('sqlite');

    expect(s.rows('SELECT data, added_on, instrument_id, machine FROM raw_data')).toEqual([before]);
  });
});

describe('comparing a result with its transmission', () => {
  it('reads the records under any framing an older build stored', () => {
    const records = 'H|@^\\|GXM-1\nP|1\nO|1|724\nR|1|^UV2^^TBPos^Xpert MTB-RIF Ultra^4^MTB^|NOT DETECTED^';
    // As stored by older builds: frame digit kept, <CR> markers, the checksum as a line.
    const stored = '1H|@^\\|GXM-1<CR>P|1<CR>O|1|724<CR>R|1|^UV2^^TBPos^Xpert MTB-RIF Ultra^4^MTB^|NOT DETECTED^<CR>35';
    // As it arrived: start marker, frames, a record cut across two frames.
    const arrived = '##START##\x021H|@^\\|GXM-1\rP|1\rO|1|724\rR|1|^UV2^^TBPos^\x17A6\r\n\x022Xpert MTB-RIF Ultra^4^MTB^|NOT DETECTED^\r\x0335\r\n';
    const utilities = new UtilitiesService(null, null, { log: vi.fn() } as any);

    expect(RawDataProcessorService.recordsOf(stored)).toBe(records);
    expect(RawDataProcessorService.recordsOf(utilities.removeControlCharacters(arrived, true))).toBe(records);
  });

  it('keeps a value that only looks like framing inside a record', () => {
    expect(RawDataProcessorService.recordsOf('R|1|^^^HIV|35|cp/mL')).toBe('R|1|^^^HIV|35|cp/mL');
  });

  it('links ASTM results whose records keep their frame numbers', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    await s.receive(m2000Session(M2000_RUN_SAMPLES));
    // The records kept on these results carry their frame numbers ("1H|"),
    // which the transmission, read the way the parser reads it, does not.
    expect(s.rows('SELECT raw_text FROM orders')[0].raw_text).toMatch(/^1H\|/);
    s.database.exec('UPDATE raw_data SET transmission_id = NULL, sha256 = NULL');
    s.database.exec('UPDATE orders SET transmission_id = NULL');

    const report = await s.processor.compactStorage('sqlite');

    expect(report.linkedResults).toBe(M2000_RUN_SAMPLES.length);
    expect(s.rows('SELECT id FROM orders WHERE transmission_id IS NULL')).toHaveLength(0);
  });
});

describe('finding a stored result', () => {
  for (const name of ['001', '123', 'ANALYZER-1']) {
    it(`finds the same result again for the instrument ${name}, with the laboratory name of the settings`, async () => {
      const s = setup('hl7', 'roche-cobas-4800');
      s.setInstrument({ analyzerMachineName: name, labName: undefined });
      s.store.set('commonConfig', { labName: 'Example Lab' });
      s.connection.instrumentId = name;
      await s.receive(mllp(COBAS_4800_MESSAGE));

      expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ failed: 0, saved: 0, unchanged: COBAS_4800_RUN.length });
      expect(s.rows('SELECT id FROM orders')).toHaveLength(COBAS_4800_RUN.length);

      s.database.exec('DELETE FROM orders');
      await s.processor.reprocessMatching('sqlite', {});
      expect(s.rows('SELECT DISTINCT test_location FROM orders')).toEqual([{ test_location: 'Example Lab' }]);
    });
  }

  it('finds the results again after only capital letters or spaces of the instrument name changed', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    s.connection.instrumentId = 'ÉCHO-1';
    await s.receive(mllp(COBAS_4800_MESSAGE));
    s.setInstrument({ analyzerMachineName: 'écho-1 ' });

    expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ failed: 0, saved: 0, unchanged: COBAS_4800_RUN.length });
  });

  it('does not take the result of another instrument whose name differs only in capital letters', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    s.database.exec("UPDATE orders SET instrument_id = 'analyzer-1', machine_used = 'analyzer-1'");

    expect(await s.processor.reprocessMatching('sqlite', {})).toMatchObject({ failed: 0, saved: COBAS_4800_RUN.length, unchanged: 0 });
  });

  it('never takes a sample ID that differs only in case for the same sample', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    // As MySQL's usual collation would answer "ab12" for "AB12".
    s.dbService.execSqlite = vi.fn().mockResolvedValue([{ order_id: 'ab12' }]);

    expect(await s.dbService.findIdenticalResult({ order_id: 'AB12', result_status: 1 })).toBe(false);
    expect(await s.dbService.hasEarlierResult({ order_id: 'AB12' })).toBe(false);
  });
});

describe('listing raw data', () => {
  it('filters with parameters, so search text is never read as SQL', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));

    expect((await s.dbService.listRawData({ search: "' OR 1=1 --" }, 50, 0)).total).toBe(0);
    expect((await s.dbService.listRawData({ search: '100%' }, 50, 0)).total).toBe(0);
    expect((await s.dbService.listRawData({ search: 'VL260003' }, 50, 0)).total).toBe(1);
    expect((await s.dbService.listRawData({ instrumentId: 'OTHER' }, 50, 0)).total).toBe(0);
  });

  it('matches %, _ and ! in search text as themselves, not as wildcards', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));

    expect((await s.dbService.listRawData({ search: 'VL26000_' }, 50, 0)).total).toBe(0);
    expect((await s.dbService.listRawData({ search: 'VL2600%3' }, 50, 0)).total).toBe(0);
    expect((await s.dbService.listRawData({ search: 'VL260003!' }, 50, 0)).total).toBe(0);
    expect((await s.dbService.listRawData({ search: 'VL2600' }, 50, 0)).total).toBe(1);
  });

  it('finds a transmission by text that contains the escape character', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(cobas4800Run('MSG-4800!RUN', COBAS_4800_RUN)));

    expect((await s.dbService.listRawData({ search: 'MSG-4800!RUN' }, 50, 0)).total).toBe(1);
  });
});

describe('InteLIS delivery of controls', () => {
  it('leaves the entire oversized control pending and delivers other groups without repeated warnings', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const insert = s.database.prepare(
      "INSERT INTO orders (order_id, test_id, test_type, results, result_status, lims_sync_status) VALUES (?, ?, 'VL', '100', 1, 0)"
    );
    for (const id of ['QC', 'QC', 'QC', 'A', 'QC', 'QC', 'B']) insert.run(id, 'VL');
    insert.run('QC', 'other');
    const load = async () => ({ ok: true, data: { configured: true, connection: {
      capabilities: { operations: { resultsWrite: true } },
      limits: { results: { maxItems: 2, maxBodyBytes: 100000 } }
    } } });
    const submitted: number[] = [];
    const submitResults = async (rows: { id: number }[]) => {
      submitted.push(...rows.map(row => row.id));
      return { ok: true, data: { results: rows.map(row => ({ id: row.id, limsSyncStatus: 1, reason: 'updated' })) } };
    };
    const logSystemError = vi.fn();
    s.dbService.resyncTestResultsToMySQL = vi.fn();
    s.dbService.resyncIntelisStatusesToMySQL = vi.fn();
    const service = new IntelisResultSyncService(s.dbService, { load, refresh: load, submitResults } as any, { logSystemError } as any);
    for (let pass = 0; pass < 4; pass++) await (service as any).synchronize();
    expect(submitted).toEqual([4, 7, 8]);
    expect(logSystemError).toHaveBeenCalledOnce();
    expect(await (service as any).synchronize()).toBe(false);

    // Only the control remains. Wait normally, but deliver a new sample promptly.
    const arrivals = new Subject<void>();
    s.dbService.resultRecorded$ = arrivals;
    vi.useFakeTimers();
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(1000);
      insert.run('C', 'VL');
      arrivals.next();
      await vi.advanceTimersByTimeAsync(500);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(500);
      expect(submitted).toEqual([4, 7, 8, 9]);
      expect(logSystemError).toHaveBeenCalledOnce();
      insert.run('D', 'VL');
      vi.spyOn((service as any).connection, 'submitResults').mockResolvedValue({ ok: false, error: { code: 'offline' } });
      for (let pass = 0; pass < 3; pass++) await (service as any).synchronize();
      expect(logSystemError).toHaveBeenCalledTimes(2);
    } finally {
      service.ngOnDestroy();
      vi.useRealTimers();
    }
    expect(s.rows('SELECT id FROM orders WHERE lims_sync_status = 0 ORDER BY id').map(row => row.id)).toEqual([1, 2, 3, 5, 6, 10]);
  });
});

describe('controls', () => {
  const controls = (s: Setup) => s.rows('SELECT order_id, control_type FROM orders WHERE control_type IS NOT NULL ORDER BY id');

  it('marks the controls of a cobas 4800 run and no patient sample', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    await s.receive(mllp(COBAS_4800_MESSAGE));
    expect(controls(s)).toEqual([
      { order_id: '0PHJ100001N0QVJ', control_type: 'high_positive' },
      { order_id: '0PLJ100002N07UX', control_type: 'low_positive' },
      { order_id: '0N1J100003O0OEZ', control_type: 'negative' }
    ]);
    expect(s.rows('SELECT order_id FROM orders WHERE control_type IS NULL')).toHaveLength(5);
  });

  it('marks no patient sample when the segment of a control is before the first sample', async () => {
    const s = setup('hl7', 'roche-cobas-4800');
    const segments = COBAS_4800_MESSAGE.split('\r');
    const shared = segments.find(segment => segment.startsWith('INV|') && segment.includes('|CO^'));
    const withoutOwn = segments.filter(segment => !(segment.startsWith('INV|') && segment.includes('|CO^')));
    withoutOwn.splice(withoutOwn.findIndex(segment => segment.startsWith('SPM|')), 0, shared);
    await s.receive(mllp(withoutOwn.join('\r')));
    expect(s.rows('SELECT order_id FROM orders')).toHaveLength(8);
    expect(controls(s)).toEqual([]);
  });

  it('sends a patient result again, also when InteLIS took a later control with the same ID', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const insert = s.database.prepare(`INSERT INTO orders (order_id, test_id, test_type, results, result_status, control_type, lims_sync_status, lims_sync_reason,
      lims_sync_date_time, added_on) VALUES ('344', '344', 'VL', '100', 1, ?, ?, ?, datetime('now', '-2 hours'), datetime('now', '-3 hours'))`);
    insert.run(null, 2, 'no_matching_sample');
    insert.run('other', 1, 'control_stored');
    expect((await s.dbService.fetchPendingIntelisResults(9)).rows.map((row: any) => row.id)).toEqual([1]);
  });

  it('keeps the runs of a control together, and measures them as sent, for an older InteLIS', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const insert = s.database.prepare(`INSERT INTO orders (order_id, test_id, test_type, results, result_status, control_type, ingestion_id)
      VALUES (?, ?, 'VL', '100', 1, ?, ?)`);
    for (const id of ['a', 'b', 'c']) insert.run('HIV_NEG', 'HIV_NEG', 'negative', id);
    insert.run('HIV_HIPOS', 'HIV_HIPOS', 'high_positive', 'd'.repeat(36));
    const [control] = (await s.dbService.fetchPendingIntelisResults(9, [1, 2, 3], false)).rows;
    const { control_type, ingestion_id, ...asSent } = control;
    const load = async () => ({ ok: true, data: { configured: true, connection: {
      capabilities: { operations: { resultsWrite: true } },
      limits: { results: { maxItems: 2, maxBodyBytes: JSON.stringify({ results: [asSent] }).length } }
    } } });
    const submitResults = vi.fn(async (rows: { id: number }[]) =>
      ({ ok: true, data: { results: rows.map(row => ({ id: row.id, limsSyncStatus: 2, reason: 'no_matching_sample' })) } }));
    s.dbService.resyncTestResultsToMySQL = vi.fn();
    s.dbService.resyncIntelisStatusesToMySQL = vi.fn();
    const service = new IntelisResultSyncService(s.dbService, { load, refresh: load, submitResults } as any, { logSystemError: vi.fn() } as any);
    await (service as any).synchronize();
    expect(submitResults.mock.calls.map(([rows]) => rows)).toEqual([[asSent]]);
  });

  it('does not count the controls of an m2000 run as patient tests', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    await s.receive(m2000Session(M2000_RUN_SAMPLES));
    expect(controls(s)).toEqual([
      { order_id: 'HIV_NEG', control_type: 'negative' },
      { order_id: 'HIV_LOPOS', control_type: 'low_positive' },
      { order_id: 'HIV_HIPOS', control_type: 'high_positive' }
    ]);
    const events = s.dbService.recordTelemetryEvent.mock.calls.map(([event]: any[]) => event.eventType);
    expect(events.filter((type: string) => type === 'control.processed')).toHaveLength(3);
    expect(events.filter((type: string) => type === 'test.processed')).toHaveLength(5);
    expect((await s.dbService.countResultsByInstrument())[0]).toMatchObject({ received: 5, waiting: 5, notSynced: 0 });
  });

  it('uses the control names of the instrument, also for a result that is processed again', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    s.setInstrument({ controlNames: '344' });
    await s.receive(m2000Session(M2000_RUN_SAMPLES));
    expect(controls(s).at(-1)).toEqual({ order_id: '344', control_type: 'other' });

    s.database.exec('DELETE FROM orders');
    await s.processor.reprocessMatching('sqlite', {});
    expect(controls(s).at(-1)).toEqual({ order_id: '344', control_type: 'other' });
  });

  it('stores a lost older run of a control without a copy of the later run', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const session = (value: string, day: string) => ENQ + m2000Frames([
      m2000Message({ specimenId: 'HIV_LOPOS', well: 'A2', result: value }).map(record => record.replaceAll('20260112', day))
    ]).join('') + EOT;
    await s.receive(session('1500', '20260112'));
    await s.receive(session('1600', '20260113'));
    expect(s.rows('SELECT results FROM orders')).toHaveLength(2);
    s.database.exec("DELETE FROM orders WHERE results = '1500'");

    await s.processor.reprocessMatching('sqlite', {});

    expect(s.rows('SELECT results FROM orders ORDER BY id')).toEqual([{ results: '1600' }, { results: '1500' }]);
  });

  it('sends the type and ID of a control only to an InteLIS that accepts them', async () => {
    for (const controlsWrite of [true, undefined]) {
      const s = setup('astm-checksum', 'abbott-m2000');
      await s.receive(m2000Session(M2000_RUN_SAMPLES));
      const load = async () => ({ ok: true, data: { configured: true, connection: {
        capabilities: { operations: { resultsWrite: true, controlsWrite } },
        limits: { results: { maxItems: 50, maxBodyBytes: 1000000 } }
      } } });
      const submitResults = vi.fn(async (rows: { id: number }[]) =>
        ({ ok: true, data: { results: rows.map(row => ({ id: row.id, limsSyncStatus: 1, reason: 'updated' })) } }));
      s.dbService.resyncTestResultsToMySQL = vi.fn();
      s.dbService.resyncIntelisStatusesToMySQL = vi.fn();
      const service = new IntelisResultSyncService(s.dbService, { load, refresh: load, submitResults } as any, { logSystemError: vi.fn() } as any);
      await (service as any).synchronize();

      const sent: any[] = submitResults.mock.calls.flatMap(([rows]) => rows);
      expect(sent).toHaveLength(M2000_RUN_SAMPLES.length);
      expect(sent.filter(row => 'control_type' in row).map(row => row.control_type))
        .toEqual(controlsWrite ? ['negative', 'low_positive', 'high_positive'] : []);
      expect(sent.filter(row => 'ingestion_id' in row).map(row => row.ingestion_id))
        .toEqual(controlsWrite ? s.rows('SELECT ingestion_id FROM orders WHERE control_type IS NOT NULL ORDER BY id').map(row => row.ingestion_id) : []);
    }
  });

  it('sends each run of a control on its own, once, with its type and ID', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const insert = s.database.prepare(`INSERT INTO orders (order_id, test_id, test_type, results, result_status, control_type, ingestion_id)
      VALUES (?, ?, 'VL', '100', 1, ?, ?)`);
    for (const id of ['a', 'b', 'c']) insert.run('HIV_NEG', 'HIV_NEG', 'negative', id);
    insert.run('VL1', 'VL1', null, 'd');

    const page = await s.dbService.fetchPendingIntelisResults(2);
    expect(page).toMatchObject({ hasMore: true, oversizedResultCount: 0 });
    expect(page.rows.map((row: any) => [row.order_id, row.control_type, row.ingestion_id])).toEqual([
      ['HIV_NEG', 'negative', 'a'], ['HIV_NEG', 'negative', 'b']
    ]);
    // An older InteLIS compares the runs, so a page never ends between them
    s.database.exec("UPDATE orders SET order_id = 'A', test_id = 'A', control_type = NULL WHERE id = 1");
    expect((await s.dbService.fetchPendingIntelisResults(2, [], false)).rows.map((row: any) => row.id)).toEqual([1]);
    expect((await s.dbService.fetchPendingIntelisResults(2)).rows.map((row: any) => row.id)).toEqual([1, 2]);
    s.database.exec("UPDATE orders SET order_id = 'HIV_NEG', test_id = 'HIV_NEG', control_type = 'negative' WHERE id = 1");
    const patient = (await s.dbService.fetchPendingIntelisResults(9)).rows.at(-1);
    expect(patient).not.toHaveProperty('control_type');
    expect(patient).not.toHaveProperty('ingestion_id');

    // An older InteLIS does not know controls
    s.database.exec(`UPDATE orders SET lims_sync_status = 2, lims_sync_reason = 'no_matching_sample',
      lims_sync_date_time = datetime('now', '-2 hours'), added_on = datetime('now', '-3 hours')`);
    expect((await s.dbService.fetchPendingIntelisResults(9)).rows.map((row: any) => row.order_id)).toEqual(['VL1']);
  });

  it('warns about a date saved as a result until the right result is saved or somebody has checked it', async () => {
    const s = setup('hl7', 'other-hl7');
    const message = (sample: string, value: string) => '\x0b' + [
      `MSH|^~\\&|X|LAB001|LIS|LAB001|20260714113000||OUL^R22^OUL_R22|M-${sample}|P|2.5.1`, `SPM|1|${sample}||PLAS`,
      'OBR|1|||HIVVL^HIV-1 Viral Load', `OBX|1|ST|HIVVL^HIV-1 Viral Load|1|${value}|copies/mL|||||F|||||TECH01|||20260714113000`
    ].join('\r') + '\r\x1c\r';
    for (const sample of ['A', 'B', 'C', 'D']) await s.receive(message(sample, '820'));
    s.database.exec(`UPDATE orders SET results = '20260612163740' WHERE order_id IN ('A', 'B');
      UPDATE orders SET results = '2050 copies/mL' WHERE order_id = 'C'; UPDATE orders SET results = '20260612163740', control_type = 'negative' WHERE order_id = 'D'`);
    const shown = async () => (await firstValueFrom<any[]>(s.dbService.fetchRecentResults('', '', 'dateResult'))).map(row => row.order_id);

    // A failed run is no result, and two samples without an ID are not the same sample
    s.database.exec(`INSERT INTO orders (order_id, test_type, results) VALUES ('A', 'HIV-1 Viral Load', 'Failed');
      INSERT INTO orders (order_id, test_type, results) VALUES ('', 'VL', '20260612163740'), ('', 'VL', '90')`);
    expect(await shown()).toEqual(['', 'B', 'A']);
    s.database.exec("DELETE FROM orders WHERE order_id = '' OR results = 'Failed'");
    expect(await shown()).toEqual(['B', 'A']);
    expect((await s.dbService.countDateResults()).count).toBe(2);
    const transmissionIds = await s.dbService.transmissionsOfDateResults();
    expect(transmissionIds).toHaveLength(2);

    // Reads only their raw data, and the message of A has its real result
    const { rows: transmissions, total } = await s.dbService.listRawData({ transmissionIds }, 50, 0);
    expect(total).toBe(2);
    expect((await s.dbService.listRawData({ transmissionIds: [] }, 50, 0)).total).toBe(0);
    await s.processor.reprocessRawData(transmissions.filter((row: any) => row.data.includes('M-A')));
    expect(s.rows("SELECT results FROM orders WHERE order_id = 'A' ORDER BY id").map(row => row.results)).toEqual(['20260612163740', '820']);
    expect(await shown()).toEqual(['B']);

    s.dbService.markDateResultsChecked((await s.dbService.countDateResults()).newest);
    expect(await shown()).toEqual([]);
    expect((await s.dbService.countDateResults()).count).toBe(0);
    expect(await s.dbService.transmissionsOfDateResults()).toEqual([]);

    // A new one of the same sample: the older one in MySQL stays checked
    s.database.exec(`INSERT INTO orders (order_id, test_type, results, transmission_id)
      SELECT order_id, test_type, '20260701080000', 'new' FROM orders WHERE order_id = 'B'`);
    vi.spyOn(s.dbService as any, 'rawDataStore').mockResolvedValue('mysql');
    vi.spyOn(s.dbService as any, 'runOn').mockResolvedValue([
      { order_id: 'B', results: '20260612163740', transmission_id: 'checked in MySQL' },
      { order_id: 'B', results: '20260701080000', transmission_id: 'new in MySQL' }
    ]);
    expect(await shown()).toEqual(['B']);
    expect(await s.dbService.transmissionsOfDateResults()).toEqual(['new', 'new in MySQL']);

    // Nothing is left to check: the mark stays
    s.dbService.markDateResultsChecked((await s.dbService.countDateResults()).newest);
    s.dbService.markDateResultsChecked((await s.dbService.countDateResults()).newest);
    expect(await shown()).toEqual([]);
  });

  it('counts how many times a sample and test arrived, and lists its results', async () => {
    const s = setup('astm-checksum', 'abbott-m2000');
    const add = s.database.prepare(`INSERT INTO orders (order_id, test_type, results, test_unit, transmission_id, control_type, added_on)
      VALUES (?, ?, ?, ?, ?, ?, '2026-01-02 09:00:00')`);
    // One transmission with two units, which was read again later
    for (const [value, unit] of [['100', 'cp/mL'], ['2', 'log'], ['101', 'cp/mL']]) add.run('S', 'VL', value, unit, 'first', null);
    add.run('S', 'VL', '90', 'cp/mL', 'second', null);
    add.run('S', 'EID', 'Detected', null, 'third', null);
    for (const transmission of ['fourth', 'fifth']) add.run('QC', 'VL', '5', null, transmission, 'negative');
    // Saved before transmissions had an ID
    for (const value of ['7', '8']) add.run('OLD', 'VL', value, null, null, null);

    const rows = await firstValueFrom<any[]>(s.dbService.fetchRecentResults('', '', '', 'all'));
    expect(rows.map(row => [row.order_id, row.test_type, row.timesReceived])).toEqual([
      ['OLD', 'VL', 1], ['OLD', 'VL', 1], ['QC', 'VL', undefined], ['QC', 'VL', undefined],
      ['S', 'EID', 1], ['S', 'VL', 2], ['S', 'VL', 2], ['S', 'VL', 2], ['S', 'VL', 2]
    ]);
    expect((await s.dbService.resultsOfSameTest(rows[5])).map((row: any) => row.results)).toEqual(['90', '101', '2', '100']);
    expect(await s.dbService.resultsOfSameTest(rows[2])).toEqual([]);
  });
});
