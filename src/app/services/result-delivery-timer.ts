import { Observable, Subscription } from 'rxjs';
import { BACKGROUND_INTERVAL_MS } from '../constants/domain.constants';

export type DeliveryStep = 'idle' | 'next' | 'pending' | 'deferred' | 'retry';

/** One outstanding request per destination, even when instruments keep writing. */
export class ResultDeliveryTimer {
  private subscription?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;
  private due = 0;
  private running = false;
  private arrived = false;
  private settingsChanged = false;
  private retryDelay: number = BACKGROUND_INTERVAL_MS.RESULT_API_RETRY_INITIAL;
  private backingOff = false;

  constructor(private readonly deliver: () => Promise<DeliveryStep>) {}

  start(results: Observable<void>): void {
    if (this.subscription) return;
    this.subscription = results.subscribe(() => {
      if (this.running) this.arrived = true;
      else if (!this.backingOff) this.schedule(1000);
    });
    this.schedule(1000);
  }

  stop(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  wake(): void {
    // Settings may have fixed the failure. Only this explicit action can
    // shorten a retry delay, including when a request is still in flight.
    this.backingOff = false;
    this.retryDelay = BACKGROUND_INTERVAL_MS.RESULT_API_RETRY_INITIAL;
    if (this.running) this.settingsChanged = true;
    else this.schedule(1000);
  }

  private schedule(delay: number): void {
    const due = Date.now() + delay;
    if (!this.subscription || (this.timer && this.due <= due)) return;
    clearTimeout(this.timer);
    this.due = due;
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run(): Promise<void> {
    this.timer = undefined;
    this.running = true;
    this.arrived = false;
    this.settingsChanged = false;
    const step = await this.deliver();
    this.running = false;
    this.backingOff = step === 'retry' && !this.settingsChanged;
    // A row-level refusal slows retries of that row, but the next arrival
    // can still wake a responsive receiver. Outages block both.
    if (this.backingOff || (step === 'deferred' && !this.settingsChanged && !this.arrived)) {
      this.schedule(this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, BACKGROUND_INTERVAL_MS.RESULT_API_RETRY_MAX);
      return;
    }

    // Moving to the next page does not mean the receiver accepted this one.
    if (step !== 'next') this.retryDelay = BACKGROUND_INTERVAL_MS.RESULT_API_RETRY_INITIAL;
    if (this.settingsChanged || this.arrived || step === 'next') {
      this.schedule(1000);
      return;
    }
    // A healthy destination with a few unsendable rows can still take new work.
    this.schedule(step === 'pending' ? this.retryDelay : BACKGROUND_INTERVAL_MS.RESULT_API_IDLE);
  }
}
