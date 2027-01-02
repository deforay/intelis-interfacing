import { Injectable, OnDestroy } from '@angular/core';
import {
  acceptsControls,
  getIntelisResultDeliveryLimits,
  planIntelisResultBatches,
  withoutControlFields
} from '../../../shared/intelis-connection';
import { DeliveryStep, ResultDeliveryTimer } from './result-delivery-timer';
import { DatabaseService } from './database.service';
import { IntelisConnectionService } from './intelis-connection.service';
import { LoggingService } from './logging.service';

@Injectable({ providedIn: 'root' })
export class IntelisResultSyncService implements OnDestroy {
  /** Results that the server asked to send later. The next ones go first, so these do not block them. */
  private readonly sendLater = new Set<number>();
  private readonly timer = new ResultDeliveryTimer(() => this.deliver());
  private continuation: DeliveryStep = 'retry';
  private lastFailureCode: string | null = null;
  private oversizedReported = false;
  private profileRefreshedThisSession = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly connection: IntelisConnectionService,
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
      this.logFailure('local_sync_error', `Result delivery could not read or update its local queue: ${error?.message ?? error}`);
      return 'retry';
    }
  }

  private async synchronize(): Promise<boolean> {
    let stateResult = await this.connection.load();
    if (!stateResult.ok || !stateResult.data?.configured) return true;

    let limits = getIntelisResultDeliveryLimits(stateResult.data.connection);
    if (!this.profileRefreshedThisSession || !limits) {
      // Refresh once per application session so cached limits cannot outlive a
      // server change, and older installations gain new capabilities without
      // being paired again.
      stateResult = await this.connection.refresh();
      if (!stateResult.ok) {
        this.logFailure(stateResult.error?.code || 'connection_refresh_failed', stateResult.error?.message);
        return false;
      }
      this.profileRefreshedThisSession = true;
      limits = getIntelisResultDeliveryLimits(stateResult.data?.connection);
      if (!limits) return true;
    }

    const knowsControls = acceptsControls(stateResult.data?.connection);
    let pendingPage = await this.database.fetchPendingIntelisResults(limits.maxItems, [...this.sendLater], knowsControls);
    if (pendingPage.rows.length === 0 && this.sendLater.size > 0) {
      // Every other result had its turn, so these are sent again
      this.sendLater.clear();
      pendingPage = await this.database.fetchPendingIntelisResults(limits.maxItems, [], knowsControls);
    }
    const pendingRows = pendingPage.rows;
    if (pendingPage.oversizedResultCount > 0) {
      this.logFailure(
        'local_result_group_too_large',
        `${pendingPage.oversizedResultCount} pending results belong to groups exceeding the server item limit.`
      );
    }
    if (pendingRows.length === 0) {
      if (pendingPage.oversizedResultCount) this.continuation = 'pending';
      else {
        this.lastFailureCode = null;
        this.oversizedReported = false;
      }
      return !pendingPage.oversizedResultCount;
    }

    // The batches are planned from the rows as InteLIS gets them
    const plan = planIntelisResultBatches(knowsControls ? pendingRows : withoutControlFields(pendingRows), limits);
    plan.oversizedResultIds.forEach(id => this.sendLater.add(id));
    if (plan.oversizedResultIds.length > 0) {
      this.logFailure(
        'local_result_group_too_large',
        `${plan.oversizedResultIds.length} pending result(s) exceed the server limits and require review.`
      );
    }

    let progressed = false;
    for (const batch of plan.batches) {
      const response = await this.connection.submitResults(batch);
      if (!response.ok || !response.data) {
        this.logFailure(response.error?.code || 'result_submission_failed', response.error?.message);
        return false;
      }

      // Status values are authoritative server acknowledgements. Never infer a
      // local status from HTTP success or from the textual outcome.
      await this.database.applyIntelisResultAcknowledgements(response.data.results);
      if (response.data.results.some(result => result.limsSyncStatus !== 0)) progressed = true;
      response.data.results.filter(result => result.limsSyncStatus === 0).forEach(result => this.sendLater.add(result.id));
      await this.database.recordTelemetryEvent({
        eventType: 'result.delivery_completed',
        category: 'test',
        outcome: 'success',
        count: response.data.results.length
      });
    }

    this.lastFailureCode = null;
    if (!pendingPage.hasMore && !pendingPage.oversizedResultCount && !this.sendLater.size) this.oversizedReported = false;
    this.database.resyncTestResultsToMySQL(() => {}, () => {});
    this.database.resyncIntelisStatusesToMySQL(() => {}, () => {});
    if (pendingPage.hasMore) {
      this.continuation = 'next';
      return false;
    }
    this.continuation = progressed || !plan.batches.length ? 'pending' : 'deferred';
    const allSent = this.sendLater.size === 0 && !pendingPage.oversizedResultCount;
    // At the end of the queue the next run starts from the beginning again
    this.sendLater.clear();
    return allSent;
  }

  private logFailure(code: string, message?: string): void {
    // A control can remain oversized throughout a separate outage.
    if (code === 'local_result_group_too_large') {
      if (this.oversizedReported) return;
      this.oversizedReported = true;
    } else {
      if (this.lastFailureCode === code) return;
      this.lastFailureCode = code;
    }
    this.logging.logSystemError(
      `Result delivery needs attention (${code}): ${message || 'The request will be retried automatically.'}`,
      undefined,
      true
    );
    void this.database.recordTelemetryEvent({
      eventType: 'result.delivery_failed',
      category: 'failure',
      outcome: 'failed',
      failureCode: code
    });
  }
}
