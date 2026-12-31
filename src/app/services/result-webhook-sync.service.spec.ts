import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { ResultWebhookSyncService } from './result-webhook-sync.service';

describe('ResultWebhookSyncService', () => {
  const pending = [
    { id: 7, ingestion_id: 'ingest-7', order_id: 'SAMPLE-007', results: '1250' },
    { id: 8, ingestion_id: 'ingest-8', order_id: 'SAMPLE-008', results: '<40' }
  ];

  function createService(options: { enabled?: boolean; submission?: any; hasMore?: boolean } = {}) {
    const database = {
      resultRecorded$: { subscribe: vi.fn().mockReturnValue({ unsubscribe: vi.fn() }) },
      fetchPendingResultWebhookResults: vi.fn().mockResolvedValue({ results: pending, hasMore: options.hasMore ?? false }),
      markResultWebhookDelivered: vi.fn().mockResolvedValue(undefined),
      applyIntelisResultAcknowledgements: vi.fn(),
      resyncTestResultsToMySQL: vi.fn()
    };
    const webhook = {
      load: vi.fn().mockResolvedValue({ ok: true, data: { enabled: options.enabled ?? true } }),
      submit: vi.fn().mockResolvedValue(options.submission ?? { ok: true, data: { httpStatus: 200, delivered: 2 } })
    };
    const logging = { logSystemError: vi.fn() };
    const service = new ResultWebhookSyncService(database as any, webhook as any, logging as any);
    return { service, database, webhook, logging };
  }

  it.each([409, 500])('delivers new rows during continuous intake despite an individual HTTP %i', async httpStatus => {
    const { service, database, webhook } = createService();
    const arrivals = new Subject<void>();
    Object.assign(database, { resultRecorded$: arrivals });
    let waiting = [pending[0]];
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => {
      waiting = waiting.filter(row => !ids.includes(row.id));
    });
    database.fetchPendingResultWebhookResults.mockImplementation(async (_limit: number, skip: number[]) =>
      ({ results: waiting.filter(row => !skip.includes(row.id)), hasMore: false }));
    webhook.submit.mockImplementation(async (batch: any[]) => batch.some(row => row.id === 7)
      ? { ok: false, error: { code: 'http_422', httpStatus: 422 } }
      : { ok: true });
    vi.useFakeTimers();
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(31000);
      expect(webhook.submit).toHaveBeenCalledTimes(2);
      // Once the batch is split, a server error on row 7 must not hide row 8.
      webhook.submit.mockImplementation(async (batch: any[]) => {
        if (batch.length > 1) return { ok: false, error: { code: 'http_413', httpStatus: 413 } };
        return batch[0].id === 7 ? { ok: false, error: { code: `http_${httpStatus}`, httpStatus } } : { ok: true };
      });
      waiting.push(pending[1]);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(500);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(500);
      expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[8]]]);
      expect(waiting).toEqual([pending[0]]);
      webhook.submit.mockResolvedValue({ ok: true });
      await vi.advanceTimersByTimeAsync(30000);
      expect(webhook.submit).toHaveBeenLastCalledWith([pending[0]]);
      expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[8]], [[7]]]);
    } finally {
      service.ngOnDestroy();
      vi.useRealTimers();
    }
  });

  it('backs off on a lost connection even after one split result was accepted', async () => {
    const { service, database, webhook } = createService();
    const arrivals = new Subject<void>();
    Object.assign(database, { resultRecorded$: arrivals });
    const waiting = [...pending, { ...pending[1], id: 9 }];
    database.fetchPendingResultWebhookResults.mockImplementation(async () => ({ results: [...waiting], hasMore: false }));
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => {
      for (const id of ids) waiting.splice(waiting.findIndex(row => row.id === id), 1);
    });
    webhook.submit.mockResolvedValueOnce({ ok: false, error: { code: 'http_413', httpStatus: 413 } })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValue({ ok: false, error: { code: 'connection_failed' } });
    vi.useFakeTimers();
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(1000);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(29999);
      expect(webhook.submit).toHaveBeenCalledTimes(3);
      expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[7]]]);
      webhook.submit.mockResolvedValue({ ok: true });
      await vi.advanceTimersByTimeAsync(1);
      expect(webhook.submit.mock.calls.slice(3).map(([batch]: any[]) => batch.map(row => row.id))).toEqual([[8], [9]]);
      expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[7]], [[8]], [[9]]]);
      expect(waiting).toEqual([]);
    } finally {
      service.ngOnDestroy();
      vi.useRealTimers();
    }
  });

  it('marks results delivered only after the receiver accepts them', async () => {
    const { service, database, webhook } = createService();

    const completed = await (service as any).synchronize();

    expect(completed).toBe(true);
    expect(webhook.submit).toHaveBeenCalledWith(pending);
    expect(database.markResultWebhookDelivered).toHaveBeenCalledWith([7, 8]);
  });

  it('leaves every result pending when the receiver refuses the batch', async () => {
    const { service, database, logging } = createService({
      submission: { ok: false, error: { code: 'http_500', message: 'The receiver answered HTTP 500.', httpStatus: 500 } }
    });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(false);
    expect(database.markResultWebhookDelivered).not.toHaveBeenCalled();
    expect(logging.logSystemError).toHaveBeenCalledOnce();
  });

  it('does not repeat the same failure in the log on every retry', async () => {
    const { service, logging } = createService({
      submission: { ok: false, error: { code: 'connection_failed', message: 'Unable to reach the receiver.' } }
    });

    await (service as any).synchronize();
    await (service as any).synchronize();

    expect(logging.logSystemError).toHaveBeenCalledOnce();
  });

  it('reads nothing and sends nothing while forwarding is off', async () => {
    const { service, database, webhook } = createService({ enabled: false });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(true);
    expect(database.fetchPendingResultWebhookResults).not.toHaveBeenCalled();
    expect(webhook.submit).not.toHaveBeenCalled();
  });

  it('lets accepted results past one the receiver refuses for its content', async () => {
    const { service, database, webhook } = createService();
    webhook.submit.mockImplementation(async (batch: any[]) => {
      if (batch.some(row => row.id === 7)) {
        return { ok: false, error: { code: 'http_422', message: 'Unprocessable', httpStatus: 422 } };
      }
      return { ok: true, data: { httpStatus: 200, delivered: batch.length } };
    });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(false);
    expect(webhook.submit).toHaveBeenCalledTimes(3);
    expect(database.markResultWebhookDelivered).toHaveBeenCalledTimes(1);
    expect(database.markResultWebhookDelivered).toHaveBeenCalledWith([8]);
  });

  it('does not try results one by one when the receiver refuses everything', async () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, ingestion_id: `ingest-${index + 1}`, order_id: `S-${index}` }));
    const { service, database, webhook } = createService({
      submission: { ok: false, error: { code: 'http_400', message: 'Bad request', httpStatus: 400 } }
    });
    database.fetchPendingResultWebhookResults.mockResolvedValue({ results: rows, hasMore: false });

    const completed = await (service as any).synchronize();

    expect(completed).toBe(false);
    // The batch, then three single results, then it stops.
    expect(webhook.submit).toHaveBeenCalledTimes(4);
    expect(database.markResultWebhookDelivered).not.toHaveBeenCalled();
  });

  it.each([429, 503])('resumes a split batch when the receiver limits requests with HTTP %i', async status => {
    const { service, database, webhook } = createService();
    let waiting = [...pending];
    let available = true;
    database.fetchPendingResultWebhookResults.mockImplementation(async (_limit: number, skip: number[]) =>
      ({ results: waiting.filter(row => !skip.includes(row.id)), hasMore: false }));
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => {
      waiting = waiting.filter(row => !ids.includes(row.id));
    });
    webhook.submit.mockImplementation(async (batch: any[]) => {
      if (!available) return { ok: false, error: { httpStatus: status } };
      available = false;
      return batch.length > 1 ? { ok: false, error: { httpStatus: 413 } } : { ok: true };
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      available = true;
      await (service as any).synchronize();
    }
    expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[7]], [[8]]]);
    expect(waiting).toEqual([]);
  });

  it('defers a row that still gets 503 as the first request of a fresh retry', async () => {
    const { service, database, webhook } = createService();
    let waiting = [...pending];
    database.fetchPendingResultWebhookResults.mockImplementation(async (_limit: number, skip: number[]) =>
      ({ results: waiting.filter(row => !skip.includes(row.id)), hasMore: false }));
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => {
      waiting = waiting.filter(row => !ids.includes(row.id));
    });
    webhook.submit.mockImplementation(async (rows: { id: number }[]) => {
      if (rows.length > 1) return { ok: false, error: { httpStatus: 413 } };
      return rows[0].id === 7 ? { ok: false, error: { httpStatus: 503 } } : { ok: true };
    });
    const run = () => (service as any).synchronize();
    await run();
    expect(webhook.submit.mock.calls.map(([rows]) => rows.map(row => row.id))).toEqual([[7, 8], [7]]);
    await run();
    expect(webhook.submit).toHaveBeenLastCalledWith([pending[0]]);
    expect(database.markResultWebhookDelivered).not.toHaveBeenCalled();
    await run();
    expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[8]]]);
    expect(waiting).toEqual([pending[0]]);
  });

  it('revisits a recovered row after a later batch keeps failing', async () => {
    const { service, database, webhook } = createService();
    const rows = [{ id: 1, raw_text: 'x'.repeat(1024 * 1024) }, { id: 2 }, { id: 3 }];
    database.fetchPendingResultWebhookResults.mockImplementation(async (_limit: number, skip: number[]) =>
      ({ results: rows.filter(row => !skip.includes(row.id)), hasMore: false }));
    webhook.submit.mockResolvedValueOnce({ ok: false, error: { httpStatus: 422 } })
      .mockImplementation(async (batch: any[]) => batch[0].id === 1 ? { ok: true } : { ok: false, error: { httpStatus: 500 } });
    await (service as any).synchronize();
    await (service as any).synchronize();
    expect(webhook.submit.mock.calls[2][0].map((row: any) => row.id)).toEqual([2, 3]);
    await (service as any).synchronize();
    expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[1]]]);
  });

  it.each([429, 503])('preserves deferrals and waits to retry the other rows after HTTP %i', async status => {
    const { service, database, webhook } = createService();
    const arrivals = new Subject<void>();
    Object.assign(database, { resultRecorded$: arrivals });
    const rows = [{ id: 1, raw_text: 'x'.repeat(1024 * 1024) }, { id: 2 }, { id: 3 }];
    database.fetchPendingResultWebhookResults.mockImplementation(async (_limit: number, skip: number[]) =>
      ({ results: rows.filter(row => !skip.includes(row.id)), hasMore: false }));
    webhook.submit.mockResolvedValueOnce({ ok: false, error: { httpStatus: 422 } })
      .mockResolvedValueOnce({ ok: false, error: { httpStatus: status } })
      .mockResolvedValue({ ok: true });
    vi.useFakeTimers();
    try {
      service.start();
      await vi.advanceTimersByTimeAsync(1000);
      arrivals.next();
      await vi.advanceTimersByTimeAsync(29999);
      expect(webhook.submit).toHaveBeenCalledTimes(2);
      expect(database.markResultWebhookDelivered).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(webhook.submit.mock.calls[2][0].map((row: any) => row.id)).toEqual([2, 3]);
      expect(database.markResultWebhookDelivered.mock.calls).toEqual([[[2, 3]]]);
    } finally {
      service.ngOnDestroy();
      vi.useRealTimers();
    }
  });

  it('returns to deferred results when the last row is refused on its own', async () => {
    const { service, database, webhook } = createService();
    let waiting = [1, 2, 3, 4].map(id => ({ id }));
    database.fetchPendingResultWebhookResults.mockImplementation(async (_most: number, skip: number[]) =>
      ({ results: waiting.filter(row => !skip.includes(row.id)), hasMore: false }));
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => {
      waiting = waiting.filter(row => !ids.includes(row.id));
    });
    let recovered = false;
    webhook.submit.mockImplementation(async (rows: { id: number }[]) => {
      if (rows.length > 1) return { ok: false, error: { code: 'http_413', httpStatus: 413 } };
      if (rows[0].id === 4) return { ok: false, error: { code: 'http_409', httpStatus: 409 } };
      return recovered ? { ok: true } : { ok: false, error: { code: 'http_422', httpStatus: 422 } };
    });
    await (service as any).synchronize();
    recovered = true;
    await (service as any).synchronize();
    expect(webhook.submit).toHaveBeenLastCalledWith([{ id: 4 }]);
    await (service as any).synchronize();
    expect(waiting).toEqual([{ id: 4 }]);
  });

  it.each([422, 409])('delivers later results although the first ones always get HTTP %i', async status => {
    const { service, database, webhook } = createService();
    let waiting = Array.from({ length: 60 }, (_, index) => ({ id: index + 1 }));
    database.fetchPendingResultWebhookResults.mockImplementation(async (most: number, skip: number[] = []) => {
      const open = waiting.filter(row => !skip.includes(row.id));
      return { results: open.slice(0, most), hasMore: open.length > most };
    });
    database.markResultWebhookDelivered.mockImplementation(async (ids: number[]) => { waiting = waiting.filter(row => !ids.includes(row.id)); });
    webhook.submit.mockImplementation(async (batch: any[]) => {
      if (!batch.some(row => row.id <= 5)) return { ok: true, data: { httpStatus: 200, delivered: batch.length } };
      const httpStatus = batch.length === 1 ? status : 422;
      return { ok: false, error: { code: `http_${httpStatus}`, httpStatus } };
    });

    for (let retry = 0; retry < 4; retry++) await (service as any).synchronize();
    expect(waiting.map(row => row.id)).toEqual([1, 2, 3, 4, 5]);

    // The refused ones stay in the queue, and go once the receiver accepts them
    webhook.submit.mockResolvedValue({ ok: true, data: { httpStatus: 200, delivered: 1 } });
    for (let retry = 0; retry < 2; retry++) await (service as any).synchronize();
    expect(waiting).toEqual([]);
    expect(await (service as any).synchronize()).toBe(true);
  });

  it('stops after three refusals also when each result is too large to share a request', async () => {
    const { service, database, webhook } = createService({
      submission: { ok: false, error: { code: 'http_422', message: 'Unprocessable', httpStatus: 422 } }
    });
    const rows = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, raw_text: 'x'.repeat(600 * 1024) }));
    database.fetchPendingResultWebhookResults.mockResolvedValue({ results: rows, hasMore: false });

    expect(await (service as any).synchronize()).toBe(false);
    expect(webhook.submit).toHaveBeenCalledTimes(3);
  });

  it('tries a refused result again although a new refused one comes in each time', async () => {
    const { service, database, webhook } = createService();
    const waiting: { id: number }[] = [];
    database.fetchPendingResultWebhookResults.mockImplementation(async (_most: number, skip: number[] = []) =>
      ({ results: waiting.filter(row => !skip.includes(row.id)), hasMore: false }));
    webhook.submit.mockResolvedValue({ ok: false, error: { code: 'http_422', message: 'Unprocessable', httpStatus: 422 } });

    // One new result at a time, and then three, which end the run early
    for (const ids of [[1], [2], [3, 4, 5], [6, 7, 8]]) {
      waiting.push(...ids.map(id => ({ id })));
      webhook.submit.mockClear();
      expect(await (service as any).synchronize()).toBe(false);
      if (ids[0] !== 1 && ids[0] !== 6) expect(webhook.submit.mock.calls.flat(2).map((row: any) => row.id)).toContain(1);
    }
    for (let retry = 0; retry < 4; retry++) await (service as any).synchronize();
    const tried = webhook.submit.mock.calls.filter(([batch]: any[]) => batch.length === 1).map(([[row]]: any[]) => row.id);
    expect(new Set(tried)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8]));

    // Also when another one arrives during each run
    let newest = 8;
    let arrives = false;
    webhook.submit.mockClear();
    webhook.submit.mockImplementation(async () => {
      if (arrives) waiting.push({ id: ++newest });
      arrives = false;
      return { ok: false, error: { code: 'http_422', message: 'Unprocessable', httpStatus: 422 } };
    });
    for (let retry = 0; retry < 20; retry++) {
      arrives = true;
      await (service as any).synchronize();
    }
    const triedAgain = webhook.submit.mock.calls.filter(([batch]: any[]) => batch.length === 1 && batch[0].id === 1);
    expect(triedAgain.length).toBeGreaterThan(1);
  });

  it('backs off without splitting when the receiver rejects the credentials', async () => {
    const { service, webhook } = createService({
      submission: { ok: false, error: { code: 'http_401', message: 'Unauthorized', httpStatus: 401 } }
    });

    await (service as any).synchronize();

    expect(webhook.submit).toHaveBeenCalledOnce();
  });

  it('keeps draining past a stuck result without waiting for the retry delay', async () => {
    const { service, webhook } = createService({ hasMore: true });
    webhook.submit.mockImplementation(async (batch: any[]) => batch.some(row => row.id === 7)
      ? { ok: false, error: { code: 'http_413', message: 'Too large', httpStatus: 413 } }
      : { ok: true, data: { httpStatus: 200, delivered: batch.length } });

    await (service as any).synchronize();

    expect((service as any).continuation).toBe('next');
  });

  it('never touches InteLIS or MySQL delivery state', async () => {
    const { service, database } = createService();

    await (service as any).synchronize();

    expect(database.applyIntelisResultAcknowledgements).not.toHaveBeenCalled();
    expect(database.resyncTestResultsToMySQL).not.toHaveBeenCalled();
  });
});
