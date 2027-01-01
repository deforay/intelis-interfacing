import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { IntelisResultSyncService } from './intelis-result-sync.service';

describe('IntelisResultSyncService', () => {
  const connectionState = {
    configured: true,
    connection: {
      capabilities: { operations: { resultsWrite: true } },
      limits: { results: { maxItems: 500, maxBodyBytes: 2_097_152 } }
    }
  };
  const pendingRow = {
    id: 7,
    order_id: 'SAMPLE-007',
    test_id: 'SAMPLE-007',
    test_type: 'HIV',
    results: '1250',
    test_unit: 'cp/mL',
    machine_used: 'ANALYZER-1'
  };

  function createService(submission: any) {
    const database = {
      resultRecorded$: { subscribe: vi.fn().mockReturnValue({ unsubscribe: vi.fn() }) },
      fetchPendingIntelisResults: vi.fn().mockResolvedValue({
        rows: [pendingRow],
        hasMore: false,
        oversizedResultCount: 0
      }),
      applyIntelisResultAcknowledgements: vi.fn().mockResolvedValue(undefined),
      recordTelemetryEvent: vi.fn().mockResolvedValue(true),
      resyncTestResultsToMySQL: vi.fn(),
      resyncIntelisStatusesToMySQL: vi.fn()
    };
    const connection = {
      load: vi.fn().mockResolvedValue({ ok: true, data: connectionState }),
      refresh: vi.fn().mockResolvedValue({ ok: true, data: connectionState }),
      submitResults: vi.fn().mockResolvedValue(submission)
    };
    const logging = { logSystemError: vi.fn() };
    const service = new IntelisResultSyncService(database as any, connection as any, logging as any);
    return { service, database, connection, logging };
  }

  it('stores each explicit server acknowledgement after a successful batch', async () => {
    const acknowledgement = {
      id: 7,
      outcome: 'accepted',
      limsSyncStatus: 1,
      reason: 'updated'
    };
    const { service, database, connection } = createService({
      ok: true,
      data: { status: 'success', imported: 1, results: [acknowledgement] }
    });

    await (service as any).synchronize();

    expect(connection.submitResults).toHaveBeenCalledWith([pendingRow]);
    expect(database.applyIntelisResultAcknowledgements).toHaveBeenCalledWith([acknowledgement]);
    expect(database.resyncTestResultsToMySQL).toHaveBeenCalledOnce();
  });

  it('leaves local rows pending when submission fails', async () => {
    const { service, database, logging } = createService({
      ok: false,
      error: { code: 'request_timeout', message: 'Timed out' }
    });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(false);
    expect(database.applyIntelisResultAcknowledgements).not.toHaveBeenCalled();
    expect(logging.logSystemError).toHaveBeenCalledOnce();
  });

  it('requests a retry when the server leaves a row pending', async () => {
    const acknowledgement = {
      id: 7,
      outcome: 'retry',
      limsSyncStatus: 0,
      reason: 'update_failed'
    };
    const { service, database } = createService({
      ok: true,
      data: { status: 'success', imported: 0, results: [acknowledgement] }
    });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(false);
    expect(database.applyIntelisResultAcknowledgements).toHaveBeenCalledWith([acknowledgement]);
  });

  it('sends later results although the server puts off a full page of earlier ones', async () => {
    const { service, database, connection } = createService({ ok: true });
    let waiting = Array.from({ length: 501 }, (_, index) => ({ ...pendingRow, id: index + 1, order_id: `S-${index}`, test_id: `S-${index}` }));
    database.fetchPendingIntelisResults.mockImplementation(async (most: number, skip: number[] = []) => {
      const open = waiting.filter(row => !skip.includes(row.id));
      return { rows: open.slice(0, most), hasMore: open.length > most, oversizedResultCount: 0 };
    });
    database.applyIntelisResultAcknowledgements.mockImplementation(async (answers: any[]) => {
      waiting = waiting.filter(row => !answers.some(answer => answer.id === row.id && answer.limsSyncStatus !== 0));
    });
    let busy = true;
    connection.submitResults.mockImplementation(async (rows: any[]) => ({ ok: true, data: { results: rows.map(row =>
      ({ id: row.id, limsSyncStatus: busy && row.id <= 500 ? 0 : 1 })) } }));

    await (service as any).synchronize();
    expect(await (service as any).synchronize()).toBe(false);
    expect(waiting).toHaveLength(500);
    expect(waiting.some(row => row.id === 501)).toBe(false);

    // A new result does not keep the earlier ones waiting
    busy = false;
    waiting.push({ ...pendingRow, id: 502, order_id: 'S-NEW', test_id: 'S-NEW' });
    await (service as any).synchronize();
    expect(waiting.map(row => row.id)).toEqual([502]);
    expect(await (service as any).synchronize()).toBe(true);
    expect(waiting).toEqual([]);
  });

  it('retains the growing retry delay across pages when the server defers every result', async () => {
    vi.useFakeTimers();
    const { service, database, connection } = createService({ ok: true });
    const arrivals = new Subject<void>();
    Object.assign(database, { resultRecorded$: arrivals });
    const waiting = Array.from({ length: 501 }, (_, i) => ({ ...pendingRow, id: i + 1, order_id: String(i) }));
    database.fetchPendingIntelisResults.mockImplementation(async (limit: number, skip: number[]) => {
      const open = waiting.filter(row => !skip.includes(row.id));
      return { rows: open.slice(0, limit), hasMore: open.length > limit, oversizedResultCount: 0 };
    });
    connection.submitResults.mockImplementation(async (rows: any[]) => ({
      ok: true, data: { results: rows.map(row => ({ id: row.id, limsSyncStatus: 0 })) }
    }));
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(500);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(1500);
      expect(connection.submitResults).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(31000);
      expect(connection.submitResults).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(59999);
      expect(connection.submitResults).toHaveBeenCalledTimes(4);
      await vi.advanceTimersByTimeAsync(1);
      expect(connection.submitResults).toHaveBeenCalledTimes(5);
      await vi.advanceTimersByTimeAsync(1000);
      expect(connection.submitResults).toHaveBeenCalledTimes(6);
      waiting.push({ ...pendingRow, id: 502, order_id: 'new' });
      arrivals.next();
      await vi.advanceTimersByTimeAsync(2000);
      expect(connection.submitResults.mock.calls.at(-1)[0].map((row: any) => row.id)).toContain(502);
    } finally {
      service.ngOnDestroy();
      vi.useRealTimers();
    }
  });

  it('does nothing when the server does not advertise resultsWrite', async () => {
    const { service, database, connection } = createService({ ok: true });
    connection.load.mockResolvedValue({
      ok: true,
      data: {
        configured: true,
        connection: { capabilities: { operations: { resultsWrite: false } }, limits: {} }
      }
    });
    connection.refresh.mockResolvedValue({
      ok: true,
      data: {
        configured: true,
        connection: { capabilities: { operations: { resultsWrite: false } }, limits: {} }
      }
    });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(true);
    expect(database.fetchPendingIntelisResults).not.toHaveBeenCalled();
    expect(connection.submitResults).not.toHaveBeenCalled();
  });
});
