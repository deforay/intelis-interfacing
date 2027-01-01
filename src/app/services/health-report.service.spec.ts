import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthReportService } from './health-report.service';

const GB = 1024 ** 3;

describe('HealthReportService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (free: number | null, isNewDay = true) => {
    const database = {
      recordDailyHealth: vi.fn().mockResolvedValue(isNewDay),
      recordTelemetryEvent: vi.fn().mockResolvedValue(true)
    };
    const mysql$ = new BehaviorSubject('off');
    const invoke = vi.fn().mockResolvedValue(free);
    const service = new HealthReportService(database as any, { mysql$ } as any, { ipcRenderer: { invoke } } as any);
    const sent = () => database.recordTelemetryEvent.mock.calls.map(([event]) => [event.eventType, event.failureCode]);
    return { service, database, mysql$, sent };
  };

  it('warns about a full disk together with the daily report only', async () => {
    for (const [free, isNewDay, expected] of [
      [6 * GB, true, []],
      [4 * GB, true, [['computer.disk_low', 'below_5_gb']]],
      [0.5 * GB, true, [['computer.disk_low', 'below_1_gb']]],
      [0.5 * GB, false, []],
      [null, true, []]
    ] as const) {
      const { service, sent } = setup(free, isNewDay);
      service.start();
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(sent()).toEqual(expected);
      service.ngOnDestroy();
    }
  });

  it('checks every hour, and starts once only', async () => {
    const { service, database } = setup(null);
    service.start();
    service.start();
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    expect(database.recordDailyHealth).toHaveBeenCalledTimes(3);

    service.ngOnDestroy();
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    expect(database.recordDailyHealth).toHaveBeenCalledTimes(3);
  });

  it('reports MySQL once when it is away for more than five minutes', async () => {
    const { service, mysql$, sent } = setup(null, false);
    service.start();
    mysql$.next('disconnected');
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    mysql$.next('connected');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sent()).toEqual([]);

    mysql$.next('disconnected');
    await vi.advanceTimersByTimeAsync(299_000);
    expect(sent()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3600_000);
    expect(sent()).toEqual([['mysql.unavailable', undefined]]);
    service.ngOnDestroy();
  });
});
