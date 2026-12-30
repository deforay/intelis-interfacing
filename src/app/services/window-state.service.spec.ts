import { Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { WindowStateService } from './window-state.service';

describe('WindowStateService', () => {
  const create = () => {
    let report: (event: unknown, shown: boolean) => void;
    const service = new WindowStateService(
      { ipcRenderer: { on: (_channel: string, listener: typeof report) => { report = listener; } } } as any,
      { run: (work: () => void) => work() } as any
    );
    return { service, report: (shown: boolean) => report(null, shown) };
  };

  it('holds back changes while the window is minimized, and gives the latest one when it returns', () => {
    const { service, report } = create();
    const changes = new Subject<number>();
    const seen: number[] = [];
    changes.pipe(service.whenShown()).subscribe(value => seen.push(value));

    changes.next(1);
    report(false);
    changes.next(2);
    changes.next(3);
    expect(seen).toEqual([1]);
    report(true);
    expect(seen).toEqual([1, 3]);
    report(false);
    report(true);
    changes.next(4);
    expect(seen).toEqual([1, 3, 4]);
  });

  it('shows the page again when the window gets the focus without a report', () => {
    const { service, report } = create();
    report(false);
    window.dispatchEvent(new Event('focus'));
    expect(service.shown).toBe(true);
  });
});
