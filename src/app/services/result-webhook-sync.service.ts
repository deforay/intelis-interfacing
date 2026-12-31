import { Injectable, OnDestroy } from '@angular/core';
import {
  planResultWebhookBatches,
  RESULT_WEBHOOK_CONTENT_REJECTION_STATUSES,
  RESULT_WEBHOOK_MAX_ITEMS,
  ResultWebhookResult
} from '../../../shared/result-webhook';
import { DeliveryStep, ResultDeliveryTimer } from './result-delivery-timer';
import { DatabaseService } from './database.service';
import { LoggingService } from './logging.service';
import { ResultWebhookService } from './result-webhook.service';

/**
 * Forwards stored results to the configured webhook. Independent of InteLIS
 * delivery and of MySQL: it reads and writes only result_webhook_status, so
 * turning it on changes nothing about how results reach an LIS today.
 */
@Injectable({ providedIn: 'root' })
export class ResultWebhookSyncService implements OnDestroy {
  private static readonly MAX_REFUSALS_BEFORE_ANY_DELIVERY = 3;
  /** Results that the receiver refused. The next retry starts after them, so they do not block later ones. */
  private readonly refused = new Set<number>();
  private splitThroughId = 0;
  private readonly timer = new ResultDeliveryTimer(() => this.deliver());
  private continuation: DeliveryStep = 'retry';
  private lastFailureCode: string | null = null;

  constructor(
    private readonly database: DatabaseService,
    private readonly webhook: ResultWebhookService,
    private readonly logging: LoggingService
  ) {}

  start(): void {
    this.timer.start(this.database.resultRecorded$);
  }

  wake(): void {
    this.timer.wake();
  }

  ngOnDestroy(): void {
    this.timer.stop();
  }

  private async deliver(): Promise<DeliveryStep> {
    this.continuation = 'retry';
    try {
      const complete = await this.synchronize();
      return complete ? 'idle' : this.continuation;
    } catch (error) {
      this.logFailure('local_sync_error', `Result forwarding could not read or update its local queue: ${error?.message ?? error}`);
      return 'retry';
    }
  }

  private async synchronize(): Promise<boolean> {
    const state = await this.webhook.load();
    if (!state.ok || !state.data?.enabled) return true;

    const page = await this.database.fetchPendingResultWebhookResults(RESULT_WEBHOOK_MAX_ITEMS, [...this.refused]);
    const complete = await this.deliverPage(page);
    if (this.refused.size > 0 && !page.hasMore) {
      // When every other result had its turn, the next run tries the refused
      // ones again. A result that arrived during this run does not count.
      const [next] = (await this.database.fetchPendingResultWebhookResults(1, [...this.refused])).results;
      if (!next || next.id > (page.results.at(-1)?.id ?? 0)) this.refused.clear();
    }
    return complete;
  }

  private async deliverPage(page: { results: ResultWebhookResult[]; hasMore: boolean }): Promise<boolean> {
    if (page.results.length === 0) {
      this.splitThroughId = 0;
      return true;
    }

    // Repeating a batch the receiver already rejected can spend the only
    // request allowed in each retry window. Resume those rows individually.
    const batches = page.results.filter(row => row.id <= this.splitThroughId).map(row => [row]);
    batches.push(...planResultWebhookBatches(page.results.filter(row => row.id > this.splitThroughId)));

    let everythingDelivered = true;
    let progressed = false;
    let refusedAlone = 0;
    for (const batch of batches) {
      const response = await this.webhook.submit(batch);
      if (response.ok) {
        await this.database.markResultWebhookDelivered(batch.map(result => result.id));
        progressed = true;
        continue;
      }

      // Nothing in a refused batch is marked: every row stays pending.
      this.logFailure(response.error?.code || 'result_forwarding_failed', response.error?.message);
      if (!RESULT_WEBHOOK_CONTENT_REJECTION_STATUSES.includes(response.error?.httpStatus)) {
        // A later request may have exhausted the receiver's capacity. Give
        // it the first turn next time. If it fails even then, previously
        // refused rows get another chance unless we are still rate limited.
        const status = response.error?.httpStatus;
        if (batch === batches[0] && status !== 429) {
          if (batch.length === 1 && status) this.refused.add(batch[0].id);
          else this.refused.clear();
        }
        this.continuation = 'retry';
        return false;
      }
      this.continuation = 'deferred';
      if (batch.length === 1) {
        this.refused.add(batch[0].id);
        everythingDelivered = false;
        refusedAlone++;
        if (!progressed && refusedAlone >= ResultWebhookSyncService.MAX_REFUSALS_BEFORE_ANY_DELIVERY) return false;
        continue;
      }
      if (!(await this.deliverIndividually(batch))) return false;
      everythingDelivered = false;
      progressed = true;
    }

    this.splitThroughId = 0;
    if (everythingDelivered) {
      if (this.lastFailureCode) console.log('Result forwarding recovered');
      this.lastFailureCode = null;
    }
    // Continue straight on while results are moving. A page that moves nothing
    // falls back to the retry delay, so a stuck result cannot cause a busy loop.
    if (page.hasMore && progressed) {
      this.continuation = 'next';
      return false;
    }
    if (progressed) this.continuation = 'pending';
    return everythingDelivered && this.refused.size === 0;
  }

  /**
   * The receiver refused a batch for its content. Sending the results one at a
   * time lets the ones it accepts through, while the one it will not take stays
   * pending and visible instead of holding back every later result.
   *
   * Resolves false when the refusals look like the receiver rather than the
   * results, so a misconfigured receiver is not sent every row one by one.
   */
  private async deliverIndividually(batch: ResultWebhookResult[]): Promise<boolean> {
    let delivered = 0;
    let consecutiveRefusals = 0;
    for (const result of batch) {
      const response = await this.webhook.submit([result]);
      if (response.ok) {
        await this.database.markResultWebhookDelivered([result.id]);
        delivered++;
        consecutiveRefusals = 0;
        continue;
      }
      const status = response.error?.httpStatus;
      if (!RESULT_WEBHOOK_CONTENT_REJECTION_STATUSES.includes(status)) {
        this.continuation = 'retry';
        if (!status || status === 429 || status === 503) {
          this.splitThroughId = batch.at(-1).id;
          return false;
        }
      }
      // After splitting, any individual HTTP refusal can be row-specific.
      // Give the rest a turn even when the first three rows all fail.
      this.refused.add(result.id);
      consecutiveRefusals++;
      if (delivered === 0 && consecutiveRefusals >= ResultWebhookSyncService.MAX_REFUSALS_BEFORE_ANY_DELIVERY) {
        return false;
      }
    }
    return delivered > 0;
  }

  private logFailure(code: string, message?: string): void {
    if (this.lastFailureCode === code) return;
    this.lastFailureCode = code;
    this.logging.logSystemError(
      `Result forwarding needs attention (${code}): ${message || 'The request will be retried automatically.'}`,
      undefined,
      true
    );
  }
}
