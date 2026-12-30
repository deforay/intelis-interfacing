import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundSyncService } from './background-sync.service';

describe('BackgroundSyncService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (mysqlHost: string) => {
    const mysql = { answers: true };
    const utilities = {
      checkMysqlConnection: vi.fn((_params, connected, failed) => mysql.answers ? connected() : failed()),
      resyncTestResultsToMySQL: vi.fn(),
      syncLimsStatusToSQLite: vi.fn(success => success({ updatedCount: 1 })),
      resyncTelemetryToMySQL: vi.fn(),
      copyMissedRawDataToMySQL: vi.fn().mockResolvedValue(undefined),
      resyncIntelisStatusesToMySQL: vi.fn(),
      sqlite3WalCheckpoint: vi.fn()
    };
    const service = new BackgroundSyncService({ get: () => ({ mysqlHost }) } as any, utilities as any);
    const states: string[] = [];
    service.mysql$.subscribe(state => states.push(state));
    return { service, utilities, mysql, states };
  };

  it('does nothing with MySQL when it is not set up', () => {
    const { service, utilities, states } = setup('');
    service.start();
    vi.advanceTimersByTime(3600_000);

    expect(states).toEqual(['off']);
    expect(utilities.checkMysqlConnection).not.toHaveBeenCalled();
    expect(utilities.resyncTestResultsToMySQL).not.toHaveBeenCalled();
    expect(utilities.sqlite3WalCheckpoint).toHaveBeenCalled();
    service.ngOnDestroy();
  });

  // Results saved while MySQL was away must not wait for the operator
  it('copies the waiting results as soon as MySQL is back', () => {
    const { service, utilities, mysql, states } = setup('127.0.0.1');
    mysql.answers = false;
    service.start();
    vi.advanceTimersByTime(20_000);
    expect(utilities.resyncTestResultsToMySQL).not.toHaveBeenCalled();

    mysql.answers = true;
    vi.advanceTimersByTime(20_000);
    expect(states).toEqual(['off', 'disconnected', 'connected']);
    expect(utilities.resyncTestResultsToMySQL).toHaveBeenCalledOnce();
    service.ngOnDestroy();
  });

  it('copies missed raw data only while MySQL is connected', () => {
    const { service, utilities, mysql } = setup('127.0.0.1');
    mysql.answers = false;
    service.start();
    vi.advanceTimersByTime(600_000);
    expect(utilities.copyMissedRawDataToMySQL).not.toHaveBeenCalled();

    mysql.answers = true;
    vi.advanceTimersByTime(600_000);
    expect(utilities.copyMissedRawDataToMySQL).toHaveBeenCalled();
    service.ngOnDestroy();
  });

  it('tells the open page about answers of the LIS, and starts once only', () => {
    const { service, utilities } = setup('127.0.0.1');
    const changed = vi.fn();
    service.resultsChanged$.subscribe(changed);
    service.start();
    service.start();
    const before = utilities.syncLimsStatusToSQLite.mock.calls.length;
    changed.mockClear();
    vi.advanceTimersByTime(30_000);

    expect(utilities.syncLimsStatusToSQLite.mock.calls.length).toBe(before + 1);
    expect(changed).toHaveBeenCalledOnce();
    service.ngOnDestroy();
  });
});
