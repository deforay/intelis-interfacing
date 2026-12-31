import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { IntelisResultSyncService } from './intelis-result-sync.service';
import { ResultWebhookSyncService } from './result-webhook-sync.service';

describe.each([
  ['InteLIS', IntelisResultSyncService],
  ['webhook', ResultWebhookSyncService]
] as const)('%s delivery timer', (_, Service) => {
  let service: IntelisResultSyncService | ResultWebhookSyncService;
  let results: Subject<void>;
  let synchronize: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    results = new Subject<void>();
    service = new Service({ resultRecorded$: results } as any, {} as any, {} as any);
    synchronize = vi.fn().mockResolvedValue(true);
    (service as any).synchronize = synchronize;
    service.start();
  });

  afterEach(() => {
    service.ngOnDestroy();
    vi.useRealTimers();
  });

  it('runs even when the instrument never pauses for a second', async () => {
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(500);
      results.next();
    }
    expect(synchronize).toHaveBeenCalled();
  });

  it('keeps growing the retry delay despite arrivals during and between failed attempts', async () => {
    synchronize.mockImplementation(async () => {
      results.next();
      return false;
    });
    await vi.advanceTimersByTimeAsync(1000);
    for (const delay of [30000, 60000]) {
      const attempts = synchronize.mock.calls.length;
      results.next();
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(synchronize).toHaveBeenCalledTimes(attempts);
      await vi.advanceTimersByTimeAsync(1);
      expect(synchronize).toHaveBeenCalledTimes(attempts + 1);
    }
  });

  if (Service === ResultWebhookSyncService) {
    it('wakes after a settings change even under continuous intake during backoff', async () => {
      synchronize.mockResolvedValue(false);
      await vi.advanceTimersByTimeAsync(1000);
      (service as ResultWebhookSyncService).wake();
      await vi.advanceTimersByTimeAsync(500);
      results.next();
      await vi.advanceTimersByTimeAsync(500);
      expect(synchronize).toHaveBeenCalledTimes(2);
    });
  }
});
