import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from './database.service';
import { formatInTimeZone } from '../../../shared/time-zone';

// Loaded when the tests run: the test bundler cannot bundle node:sqlite.
const nodeRequire = (name: string) => require(name);

describe('DatabaseService result durability', () => {
  const createService = () => {
    // The constructor starts configuration subscriptions. These focused tests
    // exercise the persistence decision without starting the application runtime.
    const service = Object.create(DatabaseService.prototype) as DatabaseService;
    (service as any).recordTelemetryEvent = vi.fn().mockResolvedValue(true);
    (service as any).resultRecordedSubject = { next: vi.fn() };
    return service as any;
  };

  const sampleResult = {
    order_id: 'SAMPLE-001',
    test_id: 'VL',
    test_type: 'HIVVL',
    results: '1250',
    machine_used: 'ANALYZER-1'
  };

  it('does not ask for a MySQL check when MySQL is not set up', async () => {
    const service = createService();
    service.electronService = { checkMysql: vi.fn().mockResolvedValue(undefined) };
    const check = (params?: unknown) => new Promise(resolve =>
      service.checkMysqlConnection(params, () => resolve('connected'), (error: Error) => resolve(error.message)));

    service.commonSettings = { labID: 'LAB001' };
    expect(await check()).toBe('MySQL is not set up.');
    expect(service.electronService.checkMysql).not.toHaveBeenCalled();

    expect(await check({ host: 'entered-in-settings' })).toBe('connected');
    service.commonSettings = { mysqlHost: '127.0.0.1' };
    expect(await check()).toBe('connected');
  });

  it('connects to MySQL once, and stays on that database while the page is at work', async () => {
    const service = createService();
    service.path = { join: (...parts: string[]) => parts.join('/') };
    service.setupDatabase = vi.fn().mockResolvedValue(undefined);
    const openMysql = vi.fn().mockResolvedValueOnce({ configured: false }).mockResolvedValue({ configured: true });
    service.electronService = { getUserDataPath: vi.fn().mockResolvedValue('/data'), openMysql, mysqlPool: {} };

    await service.init();
    expect(service.mysqlPool).toBeUndefined();

    // Every saved setting starts this again, also while the first is under way
    await Promise.all([service.init(), service.init()]);
    expect(service.setupDatabase).toHaveBeenCalledOnce();
    const asked = openMysql.mock.calls.length;
    await service.init();
    expect(openMysql).toHaveBeenCalledTimes(asked);
  });

  it('stores a pending SQLite copy when MySQL is unavailable', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, _success, failure) => failure(new Error('offline')));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults(sampleResult, () => resolve(), reject);
    });

    const [query, values] = service.execSqlite.mock.calls[0];
    expect(query).toContain('`instrument_id`');
    expect(query).toContain('`mysql_inserted`');
    expect(values).toContain('ANALYZER-1');
    expect(values.at(-1)).toBe(0);
  });

  it('stores the results of a message in one statement and copies each to MySQL with its own row', async () => {
    const service = createService();
    service.replicateOrderToMySQL = vi.fn();
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 12 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResultsTogether(['A', 'B', 'C'].map(order_id => ({ ...sampleResult, order_id })), () => resolve(), reject);
    });

    const inserts = service.execSqlite.mock.calls.filter(([query]) => query.startsWith('INSERT INTO `orders`'));
    expect(inserts).toHaveLength(1);
    const [query, values] = inserts[0];
    expect(query.match(/\?/g)).toHaveLength(values.length);
    expect(query.match(/\(\?/g)).toHaveLength(3);
    const copied = service.replicateOrderToMySQL.mock.calls.map(([record]) => record);
    expect(copied.map(record => [record.id, record.order_id])).toEqual([[10, 'A'], [11, 'B'], [12, 'C']]);
    expect(new Set(copied.map(record => record.ingestion_id)).size).toBe(3);
  });

  it('stamps the received time in the Settings time zone, the same in both databases', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-24T22:15:09Z'));
    try {
      const service = createService();
      service.commonSettings = { timeZone: 'Asia/Kolkata' };
      service.checkMysqlConnection = vi.fn((_params, success) => success());
      service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
      service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

      await new Promise<void>((resolve, reject) => {
        service.recordTestResults(sampleResult, () => resolve(), reject);
      });
      await new Promise<void>((resolve, reject) => {
        service.recordRawData({ data: 'H|\\^&', machine: 'ANALYZER-1', instrument_id: 'ANALYZER-1', sha256: 'f'.repeat(64) }, () => resolve(), reject);
      });

      const inserts = [...service.execSqlite.mock.calls, ...service.execQuery.mock.calls]
        .filter(([query]) => /^INSERT INTO `(orders|raw_data)`/.test(query));
      expect(inserts).toHaveLength(4);
      for (const [query, values] of inserts) {
        expect(query).toContain('`added_on`');
        expect(values).toContain('2026-09-25 03:45:09');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves raw data without waiting for a MySQL server that does not answer', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn();
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 7 });

    await new Promise<void>((resolve, reject) => {
      service.recordRawData({ data: 'H|\\^&', instrument_id: 'ANALYZER-1', sha256: 'f'.repeat(64) }, () => resolve(), reject);
    });

    expect(service.execSqlite.mock.calls[0][0]).toMatch(/^INSERT INTO `raw_data`/);
  });

  it('sends raw data to MySQL when SQLite cannot save it', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
    service.execSqlite = vi.fn().mockRejectedValue(new Error('disk full'));

    await expect(new Promise<void>((resolve, reject) => {
      service.recordRawData({ data: 'H|\\^&', instrument_id: 'ANALYZER-1', sha256: 'f'.repeat(64) }, () => resolve(), reject);
    })).rejects.toThrow('disk full');

    expect(service.execQuery.mock.calls[0][0]).toMatch(/^INSERT INTO `raw_data`/);
  });

  it('marks raw data as copied once MySQL has it', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 7 });

    await new Promise<void>((resolve, reject) => {
      service.recordRawData({ data: 'H|\\^&', instrument_id: 'ANALYZER-1', sha256: 'f'.repeat(64) }, () => resolve(), reject);
    });

    expect(service.execSqlite).toHaveBeenCalledWith('UPDATE raw_data SET mysql_inserted = 1 WHERE id = ?', [7]);
  });

  it('lists recent results newest row first, whatever their received times say', async () => {
    const service = createService();
    // Before the upgrade SQLite stored UTC; after it, a zone west of UTC stores
    // an earlier wall time for a later result.
    const rows = [
      { id: 1, added_on: '2026-09-24 14:00:00' },
      { id: 2, added_on: '2026-09-24 10:01:00' },
    ];
    service.execSqlite = vi.fn(async (query: string) => {
      expect(query).toMatch(/ORDER BY id DESC LIMIT 1000$/);
      return [...rows].sort((a, b) => b.id - a.id);
    });

    const results: any[] = await firstValueFrom(service.fetchRecentResults(''));

    expect(results.map(row => row.id)).toEqual([2, 1]);
  });

  it('reads the last sync time locally while the MySQL tables are not ready', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, _success, failed) => failed({ error: 'Database Connection not found' }));
    service.execSqlite = vi.fn(async (query: string) =>
      query.includes('lastLimsSync') ? [{ lastLimsSync: '2026-09-24 10:05:00' }] : [{ order_id: 'SAMPLE-008' }]);

    expect(await firstValueFrom(service.fetchLastSyncTimes())).toMatchObject({
      lastLimsSync: '2026-09-24 10:05:00', latestResult: { order_id: 'SAMPLE-008' }
    });
  });

  it('reports the newest local row as the last result received, even when MySQL copied it first', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    // In MySQL a result queued offline (A) was copied after a later one (B),
    // so A has the larger MySQL id. Locally B is the newer row.
    service.execQuery = vi.fn((query: string, _values, success) => {
      expect(query).not.toContain('added_on');
      success([{ lastLimsSync: '2026-09-24 10:05:00' }]);
    });
    const local = [
      { id: 7, added_on: '2026-09-24 09:00:00' },
      { id: 8, added_on: '2026-09-24 10:01:00' },
    ];
    service.execSqlite = vi.fn(async (query: string) => {
      expect(query).toMatch(/ORDER BY id DESC LIMIT 1$/);
      const newest = [...local].sort((a, b) => b.id - a.id)[0];
      return [{ lastResultReceived: newest.added_on, order_id: `SAMPLE-00${newest.id}` }];
    });

    const times = await new Promise<any>((resolve, reject) =>
      service.fetchLastSyncTimes().subscribe({ next: resolve, error: reject }));

    expect(times).toMatchObject({ lastLimsSync: '2026-09-24 10:05:00', lastResultReceived: '2026-09-24 10:01:00', latestResult: { order_id: 'SAMPLE-008' } });
  });

  it('keeps a received time that is already given', async () => {
    const service = createService();
    service.commonSettings = { timeZone: 'UTC' };
    service.checkMysqlConnection = vi.fn((_params, _success, failure) => failure(new Error('offline')));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults({ ...sampleResult, added_on: '2026-01-02 03:04:05' }, () => resolve(), reject);
    });

    expect(service.execSqlite.mock.calls[0][1]).toContain('2026-01-02 03:04:05');
  });

  it('marks the SQLite copy replicated only after MySQL succeeds', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults(sampleResult, () => resolve(), reject);
    });

    expect(service.execQuery).toHaveBeenCalledOnce();
    expect(service.execQuery.mock.calls[0][0]).toContain('ON DUPLICATE KEY UPDATE');
    const localInsertValues = service.execSqlite.mock.calls[0][1];
    const ingestionId = localInsertValues.find(
      value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value)
    );
    expect(ingestionId).toBeTruthy();
    expect(service.execQuery.mock.calls[0][1]).toContain(ingestionId);
    expect(localInsertValues.at(-1)).toBe(0);
    expect(service.execSqlite.mock.calls[1][0]).toContain('SET mysql_inserted = 1');
    expect(service.execSqlite.mock.calls[1][1]).toEqual([1, 0, null]);
  });

  it('falls back to a pending local copy when the MySQL insert fails', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, _success, failure) => failure(new Error('write failed')));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });
    service.logCriticalDatabaseIssue = vi.fn();

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults(sampleResult, () => resolve(), reject);
    });

    expect(service.execSqlite).toHaveBeenCalledOnce();
    expect(service.execSqlite.mock.calls[0][1].at(-1)).toBe(0);
  });

  it('does not attempt MySQL when the local durability write fails', async () => {
    const service = createService();
    const sqliteFailure = new Error('local disk unavailable');
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
    service.execSqlite = vi.fn().mockRejectedValue(sqliteFailure);

    const receivedError = await new Promise<Error>((resolve) => {
      service.recordTestResults(sampleResult, vi.fn(), resolve);
    });

    expect(service.execQuery).not.toHaveBeenCalled();
    expect(receivedError).toBe(sqliteFailure);
  });

  it('persists locally before attempting MySQL replication', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, _values, success) => success({ insertId: 1 }));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults(sampleResult, resolve, reject);
    });

    // WHY: local-first ordering closes the crash window between databases.
    expect(service.execSqlite.mock.invocationCallOrder[0])
      .toBeLessThan(service.execQuery.mock.invocationCallOrder[0]);
  });

  it('records a failed test outcome without changing the order contract', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, _success, failure) => failure(new Error('offline')));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults({
        ...sampleResult,
        results: 'Failed',
        telemetry_machine_type: 'roche-cobas-5800',
        telemetry_protocol: 'hl7',
        telemetry_connection_mode: 'tcpserver'
      }, resolve, reject);
    });

    expect(service.recordTelemetryEvent).toHaveBeenCalledWith({
      eventType: 'test.processed',
      category: 'test',
      instrumentId: 'ANALYZER-1',
      machineType: 'roche-cobas-5800',
      protocol: 'hl7',
      connectionMode: 'tcpserver',
      testType: 'HIVVL',
      outcome: 'failed'
    });
    expect(service.execSqlite.mock.calls[0][0]).not.toContain('telemetry_machine_type');
  });

  it('uses analyzer completion time for the usage event when available', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, _success, failure) => failure(new Error('offline')));
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 1 });

    await new Promise<void>((resolve, reject) => {
      service.recordTestResults({
        ...sampleResult,
        analysed_date_time: '2026-07-21 14:30:00',
        authorised_date_time: '2026-07-21 14:35:00'
      }, resolve, reject);
    });

    expect(service.recordTelemetryEvent).toHaveBeenCalledWith(
      expect.objectContaining({ occurredAt: '2026-07-21 14:30:00' })
    );
  });

  it('retries a pending row with the same idempotency identity', async () => {
    const service = createService();
    const pendingRecord = {
      ...sampleResult,
      id: 42,
      instrument_id: 'ANALYZER-1',
      ingestion_id: 'stable-ingestion-id',
      mysql_inserted: 0
    };
    const remotelyStoredIds = new Set<string>();
    service.logCriticalDatabaseIssue = vi.fn();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    service.execQuery = vi.fn((_query, values, success) => {
      remotelyStoredIds.add(values[0][0].find(value => value === 'stable-ingestion-id'));
      success({ affectedRows: 1 });
    });
    service.execSqlite = vi.fn((query: string) => {
      if (query.startsWith('SELECT')) return Promise.resolve([pendingRecord]);
      return Promise.reject(new Error('status update interrupted'));
    });

    const resync = () => new Promise<void>((resolve, reject) => {
      service.resyncTestResultsToMySQL(() => resolve(), reject);
    });
    await resync();
    await resync();

    expect(service.execQuery).toHaveBeenCalledTimes(2);
    expect(service.execQuery.mock.calls[0][0]).toContain('ON DUPLICATE KEY UPDATE');
    expect(remotelyStoredIds).toEqual(new Set(['stable-ingestion-id']));
  });

  describe('copying results to a strict MySQL', () => {
    const toMySQL = (service: any) => {
      const columns = (query: string) => query.match(/\((.*?)\)/)[1].split(',').map(column => column.replaceAll('`', ''));
      const received: any[] = [];
      service.logCriticalDatabaseIssue = vi.fn();
      service.resyncIntelisStatusesInBackground = vi.fn();
      service.markOrdersAsResynced = vi.fn().mockResolvedValue(undefined);
      service.checkMysqlConnection = vi.fn((_params: unknown, success: () => void) => success());
      service.execQuery = vi.fn((query: string, values: any[], success: () => void, failure: (error: Error) => void) => {
        const rows = (Array.isArray(values[0]) ? values[0] : [values])
          .map((row: any[]) => Object.fromEntries(columns(query).map((column, index) => [column, row[index]])));
        const long = rows.some((row: any) => row.machine_used?.length > 40 || row.test_location?.length > 40 || row.results?.length > 255);
        if (long) return failure(new Error("Data too long for column 'x' at row 1"));
        received.push(...rows);
        return success();
      });
      return received;
    };
    const longName = 'National Reference Laboratory for Infectious Diseases';

    it('cuts a long laboratory or instrument name to the space that MySQL has', async () => {
      const service = createService();
      const received = toMySQL(service);
      const record = { ...sampleResult, id: 1, machine_used: longName, test_location: longName, instrument_id: longName };

      service.replicateOrderToMySQL(record);
      await new Promise<void>(resolve => service.processResyncRecords([record], () => resolve(), () => resolve()));

      const cut = { machine_used: longName.slice(0, 40), test_location: longName.slice(0, 40), instrument_id: longName };
      expect(received).toEqual([expect.objectContaining(cut), expect.objectContaining(cut)]);
      expect(record.test_location).toBe(longName);
    });

    it('sends the other results when MySQL refuses one of them', async () => {
      const service = createService();
      const received = toMySQL(service);
      const records = [1, 2, 3].map(id => ({ ...sampleResult, id, order_id: `S-${id}`, results: id === 2 ? 'x'.repeat(300) : '820' }));

      await new Promise<void>(resolve => service.processResyncRecords(records, () => resolve(), () => resolve()));

      expect(received.map(row => row.order_id)).toEqual(['S-1', 'S-3']);
    });
  });

  it('marks only the chosen result to be sent again, not the others of its sample', () => {
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const mysql = new DatabaseSync(':memory:');
    mysql.exec(`CREATE TABLE orders (id INTEGER PRIMARY KEY, order_id TEXT, ingestion_id TEXT, lims_sync_status INTEGER, lims_sync_date_time TEXT);
      INSERT INTO orders VALUES (1, 'S-1', 'first', 1, NULL), (2, 'S-1', 'repeat', 1, NULL), (3, 'S-OLD', NULL, 1, NULL)`);
    const service = createService();
    service.execQuery = vi.fn((query: string, values: any[], success: (answer: any) => void) => success(mysql.prepare(query).run(...values)));

    service.reSyncRecord({ order_id: 'S-1', ingestion_id: 'repeat' });
    service.reSyncRecord({ order_id: 'S-OLD', ingestion_id: 'only-here' });

    service.execQuery = vi.fn((_query: string, _values: any[], success: (answer: any) => void) => success({ affectedRows: 0 }));
    const failed = vi.fn();
    service.reSyncRecord({ order_id: 'S-2', ingestion_id: 'not-copied-yet' }).subscribe({ error: failed });
    expect(failed).toHaveBeenCalledOnce();
    expect(mysql.prepare('SELECT id FROM orders WHERE lims_sync_status = 0').all().map((row: any) => row.id)).toEqual([2, 3]);
  });

  describe('resyncing results to MySQL when nothing is sent', () => {
    const resync = (service: any) => new Promise<any[]>(resolve => {
      service.resyncTestResultsToMySQL(
        (...args: any[]) => resolve(['success', ...args]),
        (...args: any[]) => resolve(['error', ...args])
      );
    });

    it('reports a SQLite read that fails, with what it was doing', async () => {
      const service = createService();
      const failure = new Error('database is locked');
      service.execSqlite = vi.fn().mockRejectedValue(failure);
      service.ensureOrderIngestionIds = vi.fn();

      expect(await resync(service)).toEqual(['error', 'Error fetching records from SQLite:', failure]);
      expect(service.ensureOrderIngestionIds).not.toHaveBeenCalled();
    });

    it('reports success when no result is waiting', async () => {
      const service = createService();
      service.execSqlite = vi.fn().mockResolvedValue([]);
      service.ensureOrderIngestionIds = vi.fn();

      expect(await resync(service)).toEqual(['success', 'No records to resync.']);
      expect(service.ensureOrderIngestionIds).not.toHaveBeenCalled();
    });

    it('reports a failure to give pending results their identity, and sends nothing', async () => {
      const service = createService();
      const failure = new Error('Could not assign ingestion identity to local order 7');
      service.execSqlite = vi.fn().mockResolvedValue([{ id: 7 }]);
      service.ensureOrderIngestionIds = vi.fn().mockRejectedValue(failure);
      service.processResyncRecords = vi.fn();

      expect(await resync(service)).toEqual(['error', failure]);
      expect(service.processResyncRecords).not.toHaveBeenCalled();
    });
  });

  it('reads only the API result contract from pending SQLite rows', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValue([{
      id: 19,
      order_id: 'SAMPLE-019',
      test_id: 'SAMPLE-019',
      test_type: 'UV2',
      notes: 'Rif Resistance NOT DETECTED',
      results: 1250,
      test_unit: 'cp/mL',
      machine_used: null,
      instrument_id: 'ANALYZER-1',
      tested_by: null,
      authorised_date_time: null,
      result_accepted_date_time: null,
      raw_text: null,
      facility_id: 999
    }]);

    const page = await service.fetchPendingIntelisResults(500);
    const rows = page.rows;

    expect(service.execSqlite.mock.calls[0][1]).toEqual([1, '[]', 500, 501, 500]);
    expect(page.hasMore).toBe(false);
    expect(rows).toEqual([{
      id: 19,
      order_id: 'SAMPLE-019',
      test_id: 'SAMPLE-019',
      test_type: 'UV2',
      results: '1250',
      notes: 'Rif Resistance NOT DETECTED',
      test_unit: 'cp/mL',
      machine_used: 'ANALYZER-1',
      instrument_id: 'ANALYZER-1',
      tested_by: null,
      analysed_date_time: null,
      authorised_date_time: null,
      result_accepted_date_time: null,
      raw_text: null
    }]);
    expect(rows[0]).not.toHaveProperty('facility_id');
  });

  it('defers an identifier group that crosses the server item boundary', async () => {
    const service = createService();
    const row = (id: number, orderId: string) => ({
      id,
      order_id: orderId,
      test_id: orderId,
      results: '1250',
      test_unit: 'cp/mL',
      machine_used: 'ANALYZER-1'
    });
    service.execSqlite = vi.fn().mockResolvedValue([
      row(1, 'SAMPLE-1'),
      row(2, 'SAMPLE-2'),
      row(3, 'SAMPLE-2')
    ]);

    const page = await service.fetchPendingIntelisResults(2);

    expect(page.rows.map(result => result.id)).toEqual([1]);
    expect(page.hasMore).toBe(true);
    expect(page.oversizedResultCount).toBe(0);
  });

  it('writes the server-provided status and queues its MySQL projection', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValue({ changes: 2 });

    await service.applyIntelisResultAcknowledgements([
      { id: 7, outcome: 'accepted', limsSyncStatus: 1, reason: 'updated' },
      { id: 8, outcome: 'rejected', limsSyncStatus: 2, reason: 'no_matching_sample' }
    ]);

    const [query, values] = service.execSqlite.mock.calls[0];
    expect(query).toContain('lims_sync_status = CASE id');
    expect(query).toContain('mysql_status_synced = 0');
    expect(values).toEqual([7, 1, 8, 2, 7, 'updated', 8, 'no_matching_sample', 7, 8]);
  });

  it('projects acknowledged statuses to MySQL by stable ingestion identity', async () => {
    const service = createService();
    service.mysqlPool = {};
    const pendingStatus = {
      id: 7,
      ingestion_id: 'stable-ingestion-id',
      lims_sync_status: 1,
      lims_sync_date_time: '2026-07-20 16:30:00'
    };
    service.execSqlite = vi.fn((query: string) => {
      if (query.includes('WHERE mysql_status_synced = 0')) return Promise.resolve([pendingStatus]);
      return Promise.resolve({ changes: 1 });
    });
    service.execQuery = vi.fn((_query, _values, success) => success({ affectedRows: 1 }));

    await new Promise<void>((resolve, reject) => {
      service.resyncIntelisStatusesToMySQL(() => resolve(), reject);
    });

    expect(service.execQuery.mock.calls[0][0]).toContain('CASE ingestion_id');
    expect(service.execQuery.mock.calls[0][1]).toContain('stable-ingestion-id');
    expect(service.execSqlite).toHaveBeenLastCalledWith(
      expect.stringContaining('SET mysql_status_synced = 1'),
      [7, 1, '2026-07-20 16:30:00']
    );
  });
});

describe('DatabaseService results for the InteLIS API', () => {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

  /** A real database, so the queries themselves are tested. */
  const createQueue = () => {
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const database = new DatabaseSync(':memory:');
    database.exec(`CREATE TABLE orders (id INTEGER PRIMARY KEY, order_id TEXT, test_id TEXT, test_type TEXT, results TEXT,
      notes TEXT, test_unit TEXT, machine_used TEXT, instrument_id TEXT, tested_by TEXT, analysed_date_time, authorised_date_time,
      result_accepted_date_time, raw_text TEXT, result_status INTEGER DEFAULT 1,
      result_status_as_sent TEXT, control_type TEXT, ingestion_id TEXT, lims_sync_status INTEGER DEFAULT 0,
      lims_sync_reason TEXT, lims_sync_date_time, added_on, mysql_status_synced INTEGER)`);
    const service = Object.create(DatabaseService.prototype) as any;
    service.execSqlite = vi.fn(async (query: string, values: any[]) => /^\s*(SELECT|WITH)/.test(query)
      ? database.prepare(query).all(...values)
      : database.prepare(query).run(...values));
    const add = (order_id: string, columns: Record<string, any> = {}) => {
      const row: Record<string, any> = { order_id, test_id: order_id, results: '1250', added_on: ago(0), ...columns };
      database.prepare(`INSERT INTO orders (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`)
        .run(...Object.values(row));
    };
    const waiting = async () => (await service.fetchPendingIntelisResults(500)).rows.map((row: any) => row.order_id);
    return { service, database, add, waiting };
  };

  it('holds back only what the instrument calls preliminary or incomplete', async () => {
    const { add, waiting } = createQueue();
    add('FINAL', { result_status_as_sent: 'F' });
    add('PRELIMINARY', { result_status: 0, result_status_as_sent: 'P' });
    add('INCOMPLETE', { result_status: 0, result_status_as_sent: 'I' });
    add('CORRECTED', { result_status: 0, result_status_as_sent: 'C' });
    add('FAILED', { result_status: 0, result_status_as_sent: 'X', results: 'ERREUR' });
    add('NO-STATUS', { result_status: 0, result_status_as_sent: null });
    add('HL7-PRELIMINARY', { result_status: 1, result_status_as_sent: 'P' });

    expect(await waiting()).toEqual(['FINAL', 'CORRECTED', 'FAILED', 'NO-STATUS', 'HL7-PRELIMINARY']);
  });

  it('sends a refused result again only if InteLIS has not taken a later one of the same test', async () => {
    const refused = { test_type: 'HIV', lims_sync_status: 2, lims_sync_reason: 'no_matching_sample', lims_sync_date_time: ago(2) };
    const taken = { test_type: 'HIV', lims_sync_status: 1, results: '900' };
    const isSentAgain = async (own: Record<string, any>, other: Record<string, any>, otherArrives: 'before' | 'after', sample = 'SAMPLE') => {
      const { add, waiting } = createQueue();
      if (otherArrives === 'before') add(sample, { ...taken, ...other });
      add('SAMPLE', { ...refused, ...own });
      if (otherArrives === 'after') add(sample, { ...taken, ...other });
      return (await waiting()).length === 1;
    };
    const older = { result_accepted_date_time: '2026-07-14 10:00:00' };
    const newer = { result_accepted_date_time: '2026-07-15 10:00:00' };

    // The test time decides, also when the older run arrives last
    expect(await isSentAgain(older, newer, 'after')).toBe(false);
    expect(await isSentAgain(older, newer, 'before')).toBe(false);
    expect(await isSentAgain(newer, older, 'after')).toBe(true);
    // Without two different times, the one that arrived last is the later one
    expect(await isSentAgain({}, {}, 'after')).toBe(false);
    expect(await isSentAgain(newer, newer, 'before')).toBe(true);
    expect(await isSentAgain(newer, {}, 'after')).toBe(false);
    expect(await isSentAgain(newer, {}, 'before')).toBe(true);
    expect(await isSentAgain({}, older, 'after')).toBe(false);
    expect(await isSentAgain({}, newer, 'before')).toBe(true);
    // Another test or another sample does not count
    expect(await isSentAgain(older, { ...newer, test_type: 'HBV' }, 'after')).toBe(true);
    expect(await isSentAgain(older, newer, 'after', 'OTHER')).toBe(true);
  });

  it('sends a result again every hour for two weeks while InteLIS does not know its sample', async () => {
    const { add, waiting } = createQueue();
    const refused = { lims_sync_status: 2, lims_sync_reason: 'no_matching_sample', added_on: ago(50) };
    add('DUE', { ...refused, lims_sync_date_time: ago(1.1) });
    add('JUST-SENT', { ...refused, lims_sync_date_time: ago(0.5) });
    add('TOO-OLD', { ...refused, lims_sync_date_time: ago(1.1), added_on: ago(24 * 15) });
    add('LOCKED', { ...refused, lims_sync_date_time: ago(1.1), lims_sync_reason: 'sample_locked' });
    add('LOG-COPY', { ...refused, lims_sync_date_time: ago(1.1), lims_sync_reason: 'duplicate_unit_discarded' });
    add('BY-MYSQL', { ...refused, lims_sync_date_time: ago(1.1), lims_sync_reason: null });

    expect(await waiting()).toEqual(['DUE']);
  });

  it('stores the answer for an older result when InteLIS already took the later one', async () => {
    const { service, database, add } = createQueue();
    add('SAMPLE', { lims_sync_status: 2, lims_sync_reason: 'no_matching_sample' });
    add('SAMPLE', { lims_sync_status: 1, lims_sync_reason: 'updated' });

    await service.applyIntelisResultAcknowledgements([
      { id: 1, outcome: '', limsSyncStatus: 2, reason: 'duplicate_unit_discarded' }
    ]);

    expect(database.prepare('SELECT lims_sync_reason FROM orders WHERE id = 1').get().lims_sync_reason)
      .toBe('duplicate_unit_discarded');
  });

  it('keeps a refused result refused when InteLIS answers to try later', async () => {
    const { service, add, waiting } = createQueue();
    add('SAMPLE', { lims_sync_status: 2, lims_sync_reason: 'no_matching_sample', lims_sync_date_time: ago(2) });
    await service.applyIntelisResultAcknowledgements([{ id: 1, outcome: '', limsSyncStatus: 0, reason: 'update_failed' }]);
    expect(await waiting()).toEqual(['SAMPLE']);

    add('SAMPLE', { lims_sync_status: 1, lims_sync_reason: 'updated' });
    expect(await waiting()).toEqual([]);
  });

  it('sends the test name, the notes and the test time as they are stored', async () => {
    const { service, add } = createQueue();
    const fields = { test_type: 'UV2', notes: 'Rif Resistance NOT DETECTED', analysed_date_time: '2026-07-15 10:00:00' };
    add('SAMPLE', fields);

    expect((await service.fetchPendingIntelisResults(500)).rows[0]).toMatchObject(fields);
  });

  it('marks a result as synced when its sample was registered later', async () => {
    const { service, database, add, waiting } = createQueue();
    add('LATE');
    const answer = (limsSyncStatus: number, reason: string) =>
      service.applyIntelisResultAcknowledgements([{ id: 1, outcome: '', limsSyncStatus, reason }]);
    const stored = () => ({ ...database.prepare('SELECT lims_sync_status, lims_sync_reason FROM orders').get() });

    await answer(2, 'no_matching_sample');
    expect(stored()).toEqual({ lims_sync_status: 2, lims_sync_reason: 'no_matching_sample' });
    expect(await waiting()).toEqual([]);

    database.prepare('UPDATE orders SET lims_sync_date_time = ?').run(ago(2));
    expect(await waiting()).toEqual(['LATE']);
    await answer(1, 'updated');
    expect(stored()).toEqual({ lims_sync_status: 1, lims_sync_reason: 'updated' });

    // A late answer does not change a result that is settled
    await answer(2, 'no_matching_sample');
    expect(stored()).toEqual({ lims_sync_status: 1, lims_sync_reason: 'updated' });
  });
});

describe('DatabaseService status written by the LIS in MySQL', () => {
  const NEW_1 = '11111111-1111-4111-8111-111111111111';
  const NEW_2 = '22222222-2222-4222-8222-222222222222';

  interface LocalRow { value: string; id: string; copied?: number; status?: number }
  interface MysqlRow { value: string; id: string | null; sample?: string; status?: number }

  /** Two real databases, so the queries themselves are tested. A MySQL row has status 1 unless a test sets another. */
  const createPull = (localRows: LocalRow[], mysqlRows: MysqlRow[]) => {
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const createOrders = () => {
      const database = new DatabaseSync(':memory:');
      database.exec(`CREATE TABLE orders (id INTEGER PRIMARY KEY, order_id TEXT, results TEXT, ingestion_id TEXT,
        mysql_inserted INTEGER, lims_sync_status INTEGER DEFAULT 0, lims_sync_date_time datetime)`);
      return database;
    };
    const local = createOrders();
    for (const row of localRows) {
      local.prepare('INSERT INTO orders (order_id, results, ingestion_id, mysql_inserted, lims_sync_status) VALUES (?, ?, ?, ?, ?)')
        .run('SAMPLE-001', row.value, row.id, row.copied ?? 1, row.status ?? 0);
    }
    const mysql = createOrders();
    for (const row of mysqlRows) {
      mysql.prepare("INSERT INTO orders (order_id, results, ingestion_id, lims_sync_status, lims_sync_date_time) VALUES (?, ?, ?, ?, '2026-07-14 12:00:00')")
        .run(row.sample ?? 'SAMPLE-001', row.value, row.id, row.status ?? 1);
    }

    const service = Object.create(DatabaseService.prototype) as any;
    service.limsStatusWrites = 0;
    service.newestLimsStatuses = new Set();
    service.execSqlite = vi.fn(async (query: string, values: any[]) => /^\s*SELECT/.test(query)
      ? local.prepare(query).all(...values)
      : local.prepare(query).run(...values));
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    // MySQL 8 refuses to compare with a date of zeros
    service.execQuery = vi.fn((query, values, success, failure) => values[0].startsWith('0000')
      ? failure(new Error(`Incorrect DATETIME value: '${values[0]}'`))
      : success(mysql.prepare(query).all(...values)));

    return {
      service,
      mysql,
      pull: () => new Promise<any>((resolve, reject) => service.syncLimsStatusToSQLite(resolve, reject)),
      statuses: () => local.prepare('SELECT lims_sync_status AS status FROM orders ORDER BY id').all().map((row: any) => row.status),
      updates: () => service.execSqlite.mock.calls.filter(([query]) => query.startsWith('UPDATE')).length
    };
  };
  const pullStatuses = async (localRows: LocalRow[], mysqlRows: MysqlRow[]) => {
    const { pull, statuses } = createPull(localRows, mysqlRows);
    await pull();
    return statuses();
  };

  it('copies the first status, before any has been copied, and reports the change once', async () => {
    const { pull, statuses, updates } = createPull([{ value: '1250', id: NEW_1 }], [{ value: '1250', id: NEW_1 }]);

    expect((await pull()).updatedCount).toBe(1);
    expect(statuses()).toEqual([1]);

    expect((await pull()).updatedCount).toBe(0);
    expect(updates()).toBe(1);
  });

  // The LIS only takes results that are not marked as sent. A repeat that got
  // the status of the earlier run would never reach it.
  it('leaves a repeat of the same sample waiting when the LIS took the earlier run', async () => {
    for (const value of ['1200', 'TND']) {
      expect(await pullStatuses(
        [{ value: 'TND', id: NEW_1 }, { value, id: NEW_2, copied: 0 }],
        [{ value: 'TND', id: NEW_1 }]
      )).toEqual([1, 0]);
      expect(await pullStatuses(
        [{ value: 'TND', id: NEW_1 }, { value, id: NEW_2 }],
        [{ value: 'TND', id: NEW_1 }]
      )).toEqual([1, 0]);
    }
  });

  it('copies the status as the LIS wrote it', async () => {
    for (const [before, status] of [[0, 2], [1, 2], [1, 0]]) {
      expect(await pullStatuses(
        [{ value: 'TND', id: NEW_1, status: before }],
        [{ value: 'TND', id: NEW_1, status }]
      )).toEqual([status]);
    }
  });

  // Nothing in such a row says which run of the sample it belongs to
  it('marks nothing for a MySQL row from before results had an ID', async () => {
    const { pull, statuses, updates } = createPull([{ value: 'TND', id: NEW_1 }], [{ value: 'TND', id: null }]);
    await pull();

    expect(statuses()).toEqual([0]);
    expect(updates()).toBe(0);
  });

  // On a new computer MySQL can hold years of results that are not in the local
  // database. Each pull reads them again until one of its own has a status.
  it('counts only results that changed, and does not apply the same statuses twice at once', async () => {
    const { pull, updates } = createPull([{ value: '1250', id: NEW_1 }], [{ value: '820', id: NEW_2, sample: 'SAMPLE-002' }]);

    const results = await Promise.all([pull(), pull()]);
    expect(results.map(result => result.updatedCount)).toEqual([0, 0]);
    expect(updates()).toBe(1);

    // The same answers are not applied again
    await pull();
    expect(updates()).toBe(1);
  });

  it('copies a status that the LIS wrote in the same second as the last one copied', async () => {
    const { mysql, pull, statuses, updates } = createPull(
      [{ value: 'TND', id: NEW_1 }, { value: '820', id: NEW_2 }], [{ value: 'TND', id: NEW_1 }]);
    await pull();
    expect(statuses()).toEqual([1, 0]);

    mysql.prepare("INSERT INTO orders (order_id, ingestion_id, lims_sync_status, lims_sync_date_time) VALUES ('SAMPLE-002', ?, 1, '2026-07-14 12:00:00')").run(NEW_2);
    expect((await pull()).updatedCount).toBe(1);
    expect(statuses()).toEqual([1, 1]);
    // One write for each of the two answers
    expect(updates()).toBe(2);
  });

  // InteLIS can answer directly, and MySQL gets that answer later
  it('keeps a newer answer when it reads the last second again after a restart', async () => {
    const { service, pull, statuses } = createPull([{ value: 'TND', id: NEW_1 }], [{ value: 'TND', id: NEW_1, status: 0 }]);
    await pull();
    await service.execSqlite('UPDATE orders SET lims_sync_status = 1', []);
    service.newestLimsStatuses = new Set();

    await pull();
    expect(statuses()).toEqual([1]);
  });

  it('does not start to apply statuses while an earlier pull still does', async () => {
    const { service, pull, updates } = createPull([{ value: 'TND', id: NEW_1 }], [{ value: 'TND', id: NEW_1 }]);
    const run = service.execSqlite.getMockImplementation();
    let finishUpdate: () => void;
    const held = new Promise<void>(resolve => finishUpdate = resolve);
    service.execSqlite.mockImplementation(async (query: string, values: any[]) => {
      if (query.startsWith('UPDATE')) await held;
      return run(query, values);
    });

    const first = pull();
    await vi.waitFor(() => expect(updates()).toBe(1));
    const second = pull();
    await vi.waitFor(() => expect(service.execQuery).toHaveBeenCalledTimes(2));
    finishUpdate();

    expect((await second).updatedCount).toBe(0);
    expect((await first).updatedCount).toBe(1);
    expect(updates()).toBe(1);
  });

  it('ignores an answer from MySQL that was asked for before newer statuses were applied', async () => {
    const { service, pull, statuses } = createPull([{ value: 'TND', id: NEW_1 }], []);
    const answers: ((rows: any[]) => void)[] = [];
    service.execQuery = vi.fn((_query, _values, success) => answers.push(success));
    const answer = (status: number) => [{
      order_id: 'SAMPLE-001', ingestion_id: NEW_1, lims_sync_status: status, lims_sync_date_time: '2026-07-14 12:00:00'
    }];

    const pulls = [pull(), pull()];
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1](answer(2));
    await pulls[1];
    answers[0](answer(1));
    await pulls[0];

    expect(statuses()).toEqual([2]);
  });
});

describe('DatabaseService raw data that MySQL missed', () => {
  const daysAgo = (days: number) => formatInTimeZone(new Date(Date.now() - days * 86_400_000), undefined);
  const createService = () => {
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const database = new DatabaseSync(':memory:');
    database.exec(`CREATE TABLE raw_data (id INTEGER PRIMARY KEY, data TEXT, machine TEXT, added_on TEXT, instrument_id TEXT,
      transmission_id TEXT, sha256 TEXT, mysql_inserted INTEGER DEFAULT 0)`);
    const service = Object.create(DatabaseService.prototype) as any;
    service.rawDataMissed = true;
    service.execSqlite = vi.fn(async (query: string, values: any[]) => database.prepare(query).all(...values));
    // Keeps what MySQL received, by column
    const received: any[] = [];
    service.execQueryPromise = vi.fn(async (query: string, values: any[]) => {
      if (values.includes('refused')) throw new Error('refused');
      const columns = query.match(/\((.*?)\)/)[1].split(',').map(column => column.replaceAll('`', ''));
      received.push(Object.fromEntries(columns.map((column, index) => [column, values[index]])));
    });
    const add = (id: number, transmission: string | null, copied = 0, days = 1) => database
      .prepare('INSERT INTO raw_data (id, data, machine, added_on, transmission_id, mysql_inserted) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, `H|\\^&|É|${id}\r\u0003`, 'ASTM-1', daysAgo(days), transmission, copied);
    const waiting = () => database.prepare('SELECT id FROM raw_data WHERE mysql_inserted = 0 ORDER BY id').all().map((row: any) => row.id);
    return { service, add, waiting, received };
  };

  it('copies each one as it was received, and leaves rows that MySQL can already have', async () => {
    const { service, add, waiting, received } = createService();
    add(1, 'behind-the-newest');
    add(2499, 'from-an-old-version', 0, 31);
    add(2500, 'copied', 1);
    add(2501, null);
    add(2502, 'missed-1');
    add(2503, 'missed-2');

    await service.copyMissedRawDataToMySQL();

    expect(received).toMatchObject([
      { transmission_id: 'missed-1', data: 'H|\\^&|É|2502\r\u0003', machine: 'ASTM-1' },
      { transmission_id: 'missed-2', data: 'H|\\^&|É|2503\r\u0003', machine: 'ASTM-1' }
    ]);
    expect(waiting()).toEqual([1, 2499, 2501]);

    // Nothing new was missed, so the rows are not read again
    service.execSqlite.mockClear();
    await service.copyMissedRawDataToMySQL();
    expect(service.execSqlite).not.toHaveBeenCalled();
  });

  it('copies the others when MySQL refuses one, and tries that one again later', async () => {
    const { service, add, waiting } = createService();
    service.checkMysqlConnection = vi.fn((_params, success) => success());
    add(1, 'refused');
    add(2, 'missed');

    await service.copyMissedRawDataToMySQL();
    expect(waiting()).toEqual([1]);

    await service.copyMissedRawDataToMySQL();
    expect(service.execQueryPromise).toHaveBeenCalledTimes(3);
  });

  it('stops when MySQL is away', async () => {
    const { service, add, waiting } = createService();
    service.checkMysqlConnection = vi.fn((_params, _success, failed) => failed(new Error('away')));
    add(1, 'refused');
    add(2, 'missed');

    await service.copyMissedRawDataToMySQL();
    expect(waiting()).toEqual([1, 2]);
  });

  it('notices raw data that MySQL misses in a short failure', async () => {
    const { service, add, waiting } = createService();
    await service.copyMissedRawDataToMySQL();
    service.checkMysqlConnection = vi.fn((_params, _success, failed) => failed(new Error('away')));
    add(1, 'missed');
    service.replicateRawDataToMySQL({ id: 1 });

    await service.copyMissedRawDataToMySQL();
    expect(waiting()).toEqual([]);
  });
});

describe('DatabaseService result webhook queue', () => {
  const createService = () => Object.create(DatabaseService.prototype) as any;

  it('reads pending rows as the published contract, with an ingestion ID on each', async () => {
    const service = createService();
    service.execSqlite = vi.fn(async (query: string) => {
      if (query.includes('WHERE result_webhook_status')) {
        return [
          { id: 3, ingestion_id: null, order_id: 'SAMPLE-003', results: '<40', result_status: 1, lims_sync_status: 0 },
          { id: 4, ingestion_id: 'ingest-4', order_id: 'SAMPLE-004', results: 'Invalid', result_status: 1 }
        ];
      }
      if (query.startsWith('UPDATE orders SET ingestion_id')) return { changes: 1 };
      return [{ ingestion_id: 'generated-3' }];
    });

    const page = await service.fetchPendingResultWebhookResults(1);

    const [query, values] = service.execSqlite.mock.calls[0];
    expect(query).toContain('WHERE result_webhook_status = ?');
    expect(query).not.toContain('lims_sync_status');
    expect(values).toEqual([0, '[]', 2]);
    expect(page.hasMore).toBe(true);
    expect(page.results).toHaveLength(1);
    expect(page.results[0]).toMatchObject({ id: 3, ingestion_id: 'generated-3', results: '<40' });
    expect(page.results[0]).not.toHaveProperty('lims_sync_status');
  });

  it('moves only still-pending rows to delivered', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValue({ changes: 2 });

    await service.markResultWebhookDelivered([7, 8]);

    const [query, values] = service.execSqlite.mock.calls[0];
    expect(query).toContain('SET result_webhook_status = ?');
    expect(query).toContain('WHERE result_webhook_status = ? AND id IN (?,?)');
    expect(query).not.toContain('lims_sync_status');
    expect(values).toEqual([1, 0, 7, 8]);
  });
});

describe('DatabaseService daily report', () => {
  afterEach(() => vi.useRealTimers());

  it('reports once a day that the tool runs, and counts the results that are stuck', async () => {
    vi.useFakeTimers({ now: new Date('2026-07-15T23:30:00Z'), toFake: ['Date'] });
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const database = new DatabaseSync(':memory:');
    database.exec(`CREATE TABLE telemetry_events (event_type TEXT, occurred_at);
      CREATE TABLE orders (instrument_id TEXT, lims_sync_status INTEGER, lims_sync_reason TEXT, added_on,
        result_status INTEGER DEFAULT 1, result_status_as_sent TEXT, control_type TEXT);
      INSERT INTO orders (instrument_id, lims_sync_status, lims_sync_reason, added_on) VALUES
        ('A', 0, NULL, '2026-07-15 09:00:00'), ('A', 0, NULL, '2026-07-10 09:00:00'), ('B', 0, NULL, '2026-07-10 09:00:00'),
        ('A', 0, NULL, '2026-06-01 09:00:00'), ('A', 0, NULL, '2026-07-16 00:10:00'), ('A', 1, 'updated', '2026-07-15 09:00:00'),
        ('A', 2, 'no_matching_sample', '2026-07-15 09:00:00'), ('A', 2, NULL, '2026-07-15 09:00:00'),
        ('B', 2, 'Sample S-001 is closed', '2026-07-15 09:00:00'),
        ('A', 2, 'no_matching_sample', '2026-07-14 09:00:00');
      INSERT INTO orders VALUES ('A', 0, NULL, '2026-07-15 09:00:00', 0, 'P', NULL),
        ('A', 0, NULL, '2026-07-15 09:00:00', 1, 'F', 'negative'), ('A', 2, NULL, '2026-07-15 09:00:00', 1, 'F', 'negative');`);
    const service = Object.create(DatabaseService.prototype) as any;
    // Two hours ahead of UTC, so the laboratory already has 16 July
    service.commonSettings = { timeZone: 'Africa/Kigali' };
    service.execSqlite = vi.fn(async (query: string, values: any[]) => database.prepare(query).all(...values));
    const events: any[] = [];
    service.recordTelemetryEvent = vi.fn(async (event: any) => {
      events.push([event.eventType, event.instrumentId, event.failureCode, event.count]);
      database.prepare('INSERT INTO telemetry_events VALUES (?, ?)')
        .run(event.eventType, new Date().toISOString().slice(0, 19).replace('T', ' '));
      return true;
    });

    service.recordTelemetryEvent.mockResolvedValueOnce(false);
    expect(await service.recordDailyHealth()).toBe(false);
    expect(events).toEqual([]);

    expect(await service.recordDailyHealth()).toBe(true);
    expect(events[0][0]).toBe('application.running');
    expect(events.slice(1).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([
      ['result.not_synced', 'A', 'no_matching_sample', 1],
      ['result.not_synced', 'A', 'reason_not_given', 1],
      ['result.not_synced', 'B', 'other_reason', 1],
      ['result.waiting', 'A', null, 2],
      ['result.waiting', 'B', null, 1]
    ]);

    // Midnight in UTC is not a new day in the laboratory
    vi.setSystemTime(new Date('2026-07-16T12:00:00Z'));
    expect(await service.recordDailyHealth()).toBe(false);
    vi.setSystemTime(new Date('2026-07-16T22:30:00Z'));
    expect(await service.recordDailyHealth()).toBe(true);
  });
});

describe('DatabaseService telemetry durability', () => {
  const createService = () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.commonSettings = { labID: 'LAB-001' };
    service.store = { get: vi.fn().mockReturnValue('4.2.0') };
    service.mysqlPool = null;
    return service;
  };

  it('stores a PII-free event in SQLite when MySQL is unavailable', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 7 });

    const stored = await service.recordTelemetryEvent({
      eventType: 'test.processed',
      category: 'test',
      instrumentId: 'ANALYZER-1',
      testType: 'HIVVL',
      outcome: 'success',
      occurredAt: '2026-07-21 14:30:00',
      orderId: 'MUST-NOT-BE-STORED',
      result: 'MUST-NOT-BE-STORED'
    } as any);

    expect(stored).toBe(true);
    const [query, values] = service.execSqlite.mock.calls[0];
    expect(query).toContain('INSERT INTO `telemetry_events`');
    expect(query).toContain('`event_id`');
    expect(query).toContain('`mysql_inserted`');
    expect(values).toContain('LAB-001');
    expect(values).toContain('ANALYZER-1');
    expect(values).toContain('2026-07-21 14:30:00');
    expect(values.some(value => typeof value === 'string' && value.startsWith('interface-'))).toBe(true);
    expect(values).not.toContain('MUST-NOT-BE-STORED');
  });

  it('replicates by stable event ID and marks the local row only after success', async () => {
    const service = createService();
    service.mysqlPool = {};
    service.execSqlite = vi.fn().mockResolvedValue({ lastID: 9 });
    service.execQuery = vi.fn((_query, _values, success) => success({ affectedRows: 1 }));

    await service.recordTelemetryEvent({
      eventType: 'instrument.connected',
      category: 'instrument',
      instrumentId: 'ANALYZER-1'
    });

    expect(service.execQuery).toHaveBeenCalledOnce();
    expect(service.execQuery.mock.calls[0][0]).toContain('ON DUPLICATE KEY UPDATE event_id');
    expect(service.execSqlite.mock.calls[1]).toEqual([
      'UPDATE telemetry_events SET mysql_inserted = 1 WHERE id IN (?)',
      [9]
    ]);
  });

  it('retries queued telemetry without changing its event identity', async () => {
    const service = createService();
    service.mysqlPool = {};
    const pending = {
      id: 11,
      event_id: '11111111-2222-4333-8444-555555555555',
      event_type: 'application.started',
      event_category: 'usage',
      occurred_at: '2026-07-20 10:00:00',
      outcome: 'started',
      event_count: 1,
      mysql_inserted: 0
    };
    service.execSqlite = vi.fn((query: string) => {
      if (query.includes('FROM telemetry_events')) return Promise.resolve([pending]);
      if (query.includes('FROM usage_statistics_daily')) return Promise.resolve([]);
      return Promise.resolve({ changes: 1 });
    });
    service.execQuery = vi.fn((_query, values, success) => success({ affectedRows: 1 }));

    await new Promise<void>((resolve, reject) => {
      service.resyncTelemetryToMySQL(() => resolve(), reject);
    });

    expect(service.execQuery.mock.calls[0][1][0][0]).toContain(pending.event_id);
    expect(service.execSqlite).toHaveBeenCalledWith(
      'UPDATE telemetry_events SET mysql_inserted = 1 WHERE id IN (?)',
      [11]
    );
  });

  it('does not fail application work when telemetry cannot be stored', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockRejectedValue(new Error('disk unavailable'));

    await expect(service.recordTelemetryEvent({
      eventType: 'application.started',
      category: 'usage'
    })).resolves.toBe(false);
  });

  it('copies absolute daily summaries to MySQL and marks the exact revision', async () => {
    const service = createService();
    service.mysqlPool = {};
    const summary = {
      id: 12,
      aggregate_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      activity_date: '2026-07-21',
      source_installation_id: 'interface-source-1',
      lab_id: 'LAB-001',
      instrument_id: 'ANALYZER-1',
      machine_type: 'cobas',
      test_type: 'HIVVL',
      total_tests: 25,
      successful_tests: 23,
      failed_tests: 2,
      first_test_at: '2026-07-21 08:00:00',
      last_test_at: '2026-07-21 17:00:00',
      revision: 25,
      updated_at: '2026-07-21 17:00:00'
    };
    service.execSqlite = vi.fn((query: string) => {
      if (query.includes('SELECT * FROM usage_statistics_daily')) return Promise.resolve([summary]);
      return Promise.resolve({ changes: 1 });
    });
    service.execQuery = vi.fn((_query, _values, success) => success({ affectedRows: 1 }));

    await new Promise<void>((resolve, reject) => {
      service.resyncUsageStatisticsDailyToMySQL(() => resolve(), reject);
    });

    expect(service.execQuery.mock.calls[0][0]).toContain('ON DUPLICATE KEY UPDATE');
    expect(service.execQuery.mock.calls[0][0]).toContain('VALUES(`revision`) >= `revision`');
    expect(service.execQuery.mock.calls[0][1][0][0]).toContain(summary.aggregate_id);
    expect(service.execSqlite).toHaveBeenLastCalledWith(
      'UPDATE usage_statistics_daily SET mysql_synced_revision = ? WHERE id = ? AND revision = ?',
      [25, 12, 25]
    );
  });

  it('exposes only allowed activity fields and acknowledges stable event IDs', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValueOnce([{
      event_id: 'event-1',
      event_type: 'test.processed',
      event_category: 'test',
      occurred_at: '2026-07-21 14:30:00',
      event_count: 1,
      lab_id: 'MUST-NOT-LEAVE',
      source_installation_id: 'MUST-NOT-LEAVE'
    }]).mockResolvedValueOnce({ changes: 1 });

    const events = await service.fetchPendingIntelisActivity(100);
    expect(events[0]).not.toHaveProperty('lab_id');
    expect(events[0]).not.toHaveProperty('source_installation_id');
    await service.acknowledgeIntelisActivity(events);

    expect(service.execSqlite).toHaveBeenLastCalledWith(
      expect.stringContaining('event_id IN (?)'),
      ['event-1']
    );
  });

  it('acknowledges only the exact daily revision sent', async () => {
    const service = createService();
    service.execSqlite = vi.fn().mockResolvedValue({ changes: 1 });

    await service.acknowledgeIntelisUsageStatistics([{
      aggregate_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      revision: 17,
      outcome: 'updated'
    }]);

    expect(service.execSqlite).toHaveBeenCalledWith(
      expect.stringContaining('WHERE aggregate_id = ? AND revision = ?'),
      [17, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 17]
    );
  });
});

describe('DatabaseService log display', () => {
  it('returns stored logs as structured plain text', async () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.execSqlite = vi.fn().mockResolvedValue([{
      id: 7,
      instrument_id: 'ANALYZER-1',
      added_on: '2026-07-15T12:15:11.830Z',
      log_type: 'error',
      log: 'Connection timed out'
    }]);

    const entries = await firstValueFrom(
      service.fetchRecentLogs('ANALYZER-1') as ReturnType<DatabaseService['fetchRecentLogs']>
    );
    const [entry] = entries;

    expect(entry).toMatchObject({
      type: 'error',
      message: 'Connection timed out',
      instrumentId: 'ANALYZER-1',
      category: 'operational'
    });
    expect(entry.timestamp).toEqual(new Date('2026-07-15T12:15:11.830Z'));
  });

  it('restores recent categorized system warnings and errors', async () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.execSqlite = vi.fn().mockResolvedValue([{
      id: 8,
      instrument_id: 'ANALYZER-1',
      added_on: '2026-07-15T12:16:00.000Z',
      log_type: 'error',
      log: 'MySQL write failed',
      category: 'database'
    }]);

    const entries = await firstValueFrom(
      service.fetchRecentSystemLogs() as ReturnType<DatabaseService['fetchRecentSystemLogs']>
    );

    expect(service.execSqlite.mock.calls[0][0]).toContain("category IN ('system', 'database')");
    // Migration detail stays in the log files. It must not return to the screen after a restart.
    expect(service.execSqlite.mock.calls[0][0]).not.toContain("'migration'");
    expect(entries[0]).toMatchObject({
      type: 'error',
      message: 'MySQL write failed',
      category: 'database'
    });
  });

  it('prunes local logs at most once per day', async () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.lastLocalLogPruneAt = 0;
    service.execSqlite = vi.fn().mockResolvedValue({ changes: 0 });

    await service.pruneLocalAppLogsIfDue();
    await service.pruneLocalAppLogsIfDue();

    expect(service.execSqlite).toHaveBeenCalledTimes(2);
    expect(service.execSqlite.mock.calls[0][0]).toContain('LIMIT 1 OFFSET 29');
    expect(service.execSqlite.mock.calls[1][0]).toContain('LIMIT 1 OFFSET 6');
    expect(service.execSqlite.mock.calls[1][1]).toEqual([50000]);
  });

  it('previews cleanup using the seven most recent active log dates', async () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.mysqlPool = null;
    service.execSqlite = vi.fn().mockResolvedValue([{
      total_rows: 120,
      active_days: 10,
      deletable_rows: 30,
      cutoff_date: '2026-06-01',
      oldest_date: '2026-01-10',
      newest_date: '2026-07-20'
    }]);

    const preview = await service.previewApplicationLogCleanup();

    expect(service.execSqlite.mock.calls[0][0]).toContain('LIMIT 1 OFFSET 6');
    expect(service.execSqlite.mock.calls[0][0]).toContain("datetime(added_on / 1000, 'unixepoch')");
    expect(preview).toMatchObject({
      retainedActiveDays: 7,
      local: {
        available: true,
        totalRows: 120,
        deletableRows: 30,
        activeDays: 10,
        cutoffDate: '2026-06-01'
      },
      mysql: { available: false }
    });
  });

  it('cleans only dates older than the protected seven active dates', async () => {
    const service = Object.create(DatabaseService.prototype) as any;
    service.mysqlPool = {};
    service.execSqlite = vi.fn().mockResolvedValue({ changes: 30 });
    service.execQueryPromise = vi.fn().mockResolvedValue({ affectedRows: 25 });

    const result = await service.cleanupOldApplicationLogs();

    expect(service.execSqlite.mock.calls[0][0]).toContain('LIMIT 1 OFFSET 6');
    expect(service.execQueryPromise.mock.calls[0][0]).toContain('LIMIT 1 OFFSET 6');
    expect(result).toEqual({
      localDeletedRows: 30,
      mysqlDeletedRows: 25,
      mysqlAvailable: true
    });
  });
});

describe('DatabaseService recent results', () => {
  const createService = () => {
    const { DatabaseSync } = nodeRequire('node:sqlite');
    const database = new DatabaseSync(':memory:');
    const columns = (DatabaseService as any).SQLITE_ORDER_COLUMNS.map((column: string) => `${column} TEXT`).join(', ');
    database.exec(`CREATE TABLE orders (id INTEGER PRIMARY KEY, ${columns})`);
    const insert = database.prepare("INSERT INTO orders (order_id, results, raw_text, machine_used, test_unit) VALUES (?, ?, ?, ?, 'copies/mL')");
    insert.run('SAMPLE-001', '1250', 'R|1|^^^HIV1RNA|1250', 'ASTM-1');
    insert.run('SAMPLE-002', '820', 'R|1|^^^HBVDNA|820', 'ASTM-2');

    const service = Object.create(DatabaseService.prototype) as any;
    service.execSqlite = vi.fn(async (query: string, values: any[]) => database.prepare(query).all(...(values ?? [])));
    return service;
  };

  // A row can keep tens of kilobytes of raw text. A thousand such rows, loaded
  // again after every result, filled the memory of small computers.
  it('leaves out the raw text, which the table does not show', async () => {
    const rows = await firstValueFrom<any[]>(createService().fetchRecentResults(''));

    expect(rows).toMatchObject([{ id: 2, order_id: 'SAMPLE-002', results: '820' }, { id: 1, order_id: 'SAMPLE-001', results: '1250' }]);
    expect(rows.some(row => 'raw_text' in row)).toBe(false);
  });

  it('still finds a result by its raw text', async () => {
    const rows = await firstValueFrom<any[]>(createService().fetchRecentResults('HIV1RNA'));

    expect(rows.map(row => row.order_id)).toEqual(['SAMPLE-001']);
  });

  it('shows the results of one instrument, also with a search', async () => {
    const service = createService();
    const samples = async (search: string, instrument: string) =>
      (await firstValueFrom<any[]>(service.fetchRecentResults(search, instrument))).map(row => row.order_id);

    expect(await samples('', 'ASTM-2')).toEqual(['SAMPLE-002']);
    expect(await samples('HIV1RNA', 'ASTM-1')).toEqual(['SAMPLE-001']);
    // The search has many alternatives. None of them may let another instrument in
    expect(await samples('HIV1RNA', 'ASTM-2')).toEqual([]);
    expect(await service.listResultInstruments()).toEqual(['ASTM-1', 'ASTM-2']);
  });

  it('shows only the results that are synced, that wait, or that could not sync', async () => {
    const service = createService();
    const add = `INSERT INTO orders (order_id, machine_used, lims_sync_status) VALUES (?, 'HL7-9', ?)`;
    await service.execSqlite(add, ['TAKEN', '1']);
    await service.execSqlite(add, ['REFUSED', '2']);
    const samples = async (sync: string) =>
      (await firstValueFrom<any[]>(service.fetchRecentResults('', '', sync))).map(row => row.order_id);

    expect(await samples('synced')).toEqual(['TAKEN']);
    expect(await samples('notSynced')).toEqual(['REFUSED']);
    // The two results of the setup have no status yet
    expect(await samples('waiting')).toEqual(['SAMPLE-002', 'SAMPLE-001']);

    // Only results from more than one day ago
    const addOn = `INSERT INTO orders (order_id, machine_used, lims_sync_status, added_on) VALUES (?, 'HL7-9', ?, ?)`;
    const hoursAgo = (hours: number) => formatInTimeZone(new Date(Date.now() - hours * 3_600_000), undefined);
    await service.execSqlite('DELETE FROM orders', []);
    await service.execSqlite(addOn, ['OLD', '0', hoursAgo(25)]);
    await service.execSqlite(addOn, ['OLD-TAKEN', '1', hoursAgo(25)]);
    await service.execSqlite(addOn, ['OLD-REFUSED', '2', hoursAgo(25)]);
    await service.execSqlite(addOn, ['NEW', '0', hoursAgo(23)]);
    expect(await samples('overdue')).toEqual(['OLD']);
  });

  it('shows controls apart from tests, and says that a search also matches one', async () => {
    const service = createService();
    const add = `INSERT INTO orders (order_id, machine_used, control_type, lims_sync_status, lims_sync_date_time, added_on) VALUES (?, ?, 'negative', '1', '2026-01-02 10:00:00', '2026-01-02 09:00:00')`;
    await service.execSqlite(add, ['SAMPLE-001-QC', 'ASTM-1']);
    await service.execSqlite(add, ['QC', 'ONLY-CONTROLS']);
    const samples = async (kind?: string) =>
      (await firstValueFrom<any[]>(service.fetchRecentResults('', '', '', kind))).map(row => row.order_id);

    expect(await samples()).toEqual(['SAMPLE-002', 'SAMPLE-001']);
    expect(await samples('controls')).toEqual(['QC', 'SAMPLE-001-QC']);
    expect(await samples('all')).toEqual(['QC', 'SAMPLE-001-QC', 'SAMPLE-002', 'SAMPLE-001']);

    expect(await service.countControlsWithSampleId('SAMPLE-001', '', '')).toBe(1);
    expect(await service.countControlsWithSampleId('SAMPLE-001', 'ASTM-2', '')).toBe(0);
    expect(await service.countControlsWithSampleId('SAMPLE-001', '', 'notSynced')).toBe(0);

    await service.execSqlite(`INSERT INTO orders (order_id, machine_used, control_type, added_on) VALUES ('OLD-QC', 'ONLY-CONTROLS', 'negative', '2026-01-01 09:00:00'), ('NEW-QC', 'ONLY-CONTROLS', 'negative', '2026-01-03 00:00:00')`, []);
    // The Dashboard counts them on their own, and their time is not the time of a result
    expect((await service.readResultActivity('2026-01-02', '2026-01-03', false, '2026-01-01')).controls).toBe(2);
    const counts = await service.countResultsByInstrument();
    expect(counts.find((item: any) => item.name === 'ASTM-1')).toMatchObject({ received: 1, lastSynced: null, newestId: 1 });
    expect(counts.find((item: any) => item.name === 'ONLY-CONTROLS')).toMatchObject({ received: 0, lastReceived: null, newestId: 0 });
  });

  it('stores a message with more results than one statement of SQLite can take', async () => {
    const service = createService();
    service.replicateOrderToMySQL = vi.fn();
    service.resultRecordedSubject = { next: vi.fn() };
    service.recordProcessedTest = vi.fn();
    await service.execSqlite('DELETE FROM orders', []);
    const results = Array.from({ length: 2001 }, (_, index) => ({
      order_id: `S-${index}`, test_id: 'VL', test_type: 'HIVVL', results: '0820.50', test_unit: 'cp/mL', machine_used: 'HL7-9',
      instrument_id: 'HL7-9', tested_by: 'TECH01', raw_text: 'OBX|"DÉTECTÉ"\r\u000b\\', results_as_sent: '820', notes: null, test_location: null,
      result_status: 1, result_status_as_sent: 'F', analysed_date_time: null, specimen_date_time: null, authorised_date_time: null
    }));

    const save = () => new Promise((resolve, reject) => service.recordTestResultsTogether(results, resolve, reject));
    await save();

    const rows = await service.execSqlite('SELECT * FROM orders ORDER BY id', []);
    expect(rows.map((row: any) => row.order_id)).toEqual(results.map(result => result.order_id));
    // Each value keeps its characters. This test table stores numbers as text
    expect(rows[2000]).toMatchObject({ ...results[2000], result_status: '1', lims_sync_status: '0', mysql_inserted: '0' });
    expect(service.replicateOrderToMySQL).toHaveBeenCalledTimes(results.length);

    // All or none: the last row is refused, so no other row stays
    await service.execSqlite('DELETE FROM orders', []);
    await service.execSqlite(`CREATE TRIGGER refuse BEFORE INSERT ON orders WHEN NEW.order_id = 'S-2000' BEGIN SELECT RAISE(ABORT, 'refused'); END`, []);
    await expect(save()).rejects.toThrow('refused');
    expect(await service.execSqlite('SELECT id FROM orders', [])).toEqual([]);
  });

  it('counts failed runs as the instrument sent them, for any instrument name', async () => {
    const service = createService();
    const add = `INSERT INTO orders (order_id, machine_used, results, results_as_sent, added_on) VALUES (?, ?, ?, ?, '2026-01-02 09:00:00')`;
    await service.execSqlite(add, ['A', 'constructor', 'Failed', 'Failed']);
    // A result rule made this word. The run did not fail
    await service.execSqlite(add, ['B', 'HL7-9', 'Invalid', '820']);

    const { noResult } = await service.readResultActivity('2026-01-02', '2026-01-03', false, '2026-01-01');

    expect(Object.entries(noResult)).toEqual([['constructor', 1]]);
    expect(noResult['toString']).toBeUndefined();
  });

  it('counts the results of each instrument by what the LIS did with them', async () => {
    const service = createService();
    const add = `INSERT INTO orders (order_id, machine_used, lims_sync_status, lims_sync_date_time, added_on) VALUES (?, 'HL7-9', ?, ?, ?)`;
    await service.execSqlite(add, ['A', '1', '2026-01-02 10:00:00', '2026-01-02 09:00:00']);
    await service.execSqlite(add, ['B', '1', '2026-01-03 10:00:00', '2026-01-03 09:00:00']);
    await service.execSqlite(add, ['C', '2', '2026-01-04 10:00:00', '2026-01-04 09:00:00']);
    await service.execSqlite(add, ['D', '0', null, '2026-01-05 09:00:00']);
    await service.execSqlite(add, ['E', '0', null, '2026-01-01 09:00:00']);

    const counts = await service.countResultsByInstrument();

    expect(counts.map(item => item.name)).toEqual(['ASTM-1', 'ASTM-2', 'HL7-9']);
    // The newest row is last, although its time is earlier
    expect(counts[2]).toEqual({
      name: 'HL7-9', received: 5, synced: 2, waiting: 2, notSynced: 1,
      lastReceived: '2026-01-01 09:00:00', lastSynced: '2026-01-03 10:00:00', newestId: 7
    });
  });

  it('reads what arrived in a period, the failed runs and the results that wait too long', async () => {
    const service = createService();
    const add = `INSERT INTO orders (order_id, machine_used, test_type, results, result_status_as_sent, lims_sync_status, added_on, results_as_sent) VALUES (?, 'HL7-9', ?, ?, ?, ?, ?, ?)`;
    await service.execSqlite(add, ['A', 'HIVVL', '120', 'F', '1', '2026-01-02 09:00:00', '120']);
    await service.execSqlite(add, ['B', 'HIVVL', 'Target Not Detected', 'F', '0', '2026-01-02 23:59:59', null]);
    await service.execSqlite(add, ['C', 'HBVDNA', 'Failed', 'F', '2', '2026-01-03 00:00:00', 'Failed']);
    // A result rule replaced the word
    await service.execSqlite(add, ['E', 'HBVDNA', '999', 'F', '2', '2026-01-03 01:00:00', 'ERROR']);
    // The LIS could not take this one, so it does not wait
    await service.execSqlite(add, ['F', 'HIVVL', '80', 'F', '2', '2026-01-01 08:00:00', null]);
    // Saved with a time after the period
    await service.execSqlite(add, ['G', 'HIVVL', 'Failed', 'F', '1', '2026-01-04 00:00:00', null]);
    await service.execSqlite(add, ['D', 'HIVVL', '75', 'F', '0', '2026-01-01 23:59:59', null]);

    const activity = await service.readResultActivity('2026-01-02', '2026-01-04', false, '2026-01-02 12:00:00');

    expect(activity).toEqual({
      groups: [
        { name: 'HL7-9', date: '2026-01-02', test: 'HIVVL', status: 'waiting', count: 1 },
        { name: 'HL7-9', date: '2026-01-02', test: 'HIVVL', status: 'synced', count: 1 },
        { name: 'HL7-9', date: '2026-01-03', test: 'HBVDNA', status: 'notSynced', count: 2 }
      ],
      noResult: { 'HL7-9': 2 },
      waiting: { count: 1, oldest: '2026-01-01 23:59:59' },
      controls: 0
    });

    const monthly = (await service.readResultActivity('2026-01', '2026-02', true, '2026-01-01')).groups;
    expect([...new Set(monthly.map((group: any) => group.date))]).toEqual(['2026-01']);
    expect(monthly.reduce((total: number, group: any) => total + group.count, 0)).toBe(7);
    // Two days become one group
    expect(monthly.filter((group: any) => group.test === 'HIVVL' && group.status === 'waiting').map((group: any) => group.count)).toEqual([2]);
  });

  it('reads the newest result with its unit for the console', async () => {
    const service = createService();
    service.checkMysqlConnection = vi.fn((_params, _success, failed) => failed());

    expect(await firstValueFrom(service.fetchLastSyncTimes())).toMatchObject({
      latestResult: { order_id: 'SAMPLE-002', results: '820', test_unit: 'copies/mL' }
    });
  });

  it('reads the raw text of one result', async () => {
    const service = createService();

    expect(await service.findResultRawText(1)).toBe('R|1|^^^HIV1RNA|1250');
    expect(await service.findResultRawText(3)).toBeNull();
  });
});
