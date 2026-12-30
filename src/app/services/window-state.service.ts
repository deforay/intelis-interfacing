import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject, defer, merge, MonoTypeOperatorFunction } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { ElectronService } from '../core/services';

/**
 * Whether the window is on the screen. Drawing a page that nobody sees costs
 * more than saving a result, so pages do not draw while it is minimized.
 * Receiving, saving and connecting never depend on this.
 */
@Injectable({ providedIn: 'root' })
export class WindowStateService {
  private readonly state = new BehaviorSubject(true);
  readonly shown$ = this.state.asObservable();

  constructor(electron: ElectronService, zone: NgZone) {
    electron.ipcRenderer?.on('window-shown', (_event: unknown, shown: boolean) => zone.run(() => this.set(shown)));
    // A window in use is on the screen, also when the system did not report it
    window.addEventListener('focus', () => this.set(true));
  }

  get shown(): boolean {
    return this.state.value;
  }

  /** Holds back the latest value while the window is minimized, and gives it when the window returns. */
  whenShown<T>(): MonoTypeOperatorFunction<T> {
    return source => defer(() => {
      let held: { value: T } | null = null;
      return merge(
        source.pipe(filter(value => {
          held = this.shown ? null : { value };
          return this.shown;
        })),
        this.shown$.pipe(filter(shown => shown && held !== null), map(() => {
          const { value } = held;
          held = null;
          return value;
        }))
      );
    });
  }

  private set(shown: boolean): void {
    if (shown !== this.shown) this.state.next(shown);
  }
}
