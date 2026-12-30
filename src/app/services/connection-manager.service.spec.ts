import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionManagerService } from './connection-manager.service';

describe('ConnectionManagerService.waitForSaves', () => {
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    vi.useFakeTimers();
    const service = Object.create(ConnectionManagerService.prototype) as any;
    const state = { unsaved: true, done: false };
    service.instrumentInterfaceService = { hasUnsavedData: () => state.unsaved };
    return { service, state };
  };

  // Settings loads the page again after this, and a result still in memory would be lost
  it('waits until everything received is stored', async () => {
    const { service, state } = setup();
    void service.waitForSaves().then(() => { state.done = true; });

    await vi.advanceTimersByTimeAsync(5000);
    expect(state.done).toBe(false);

    state.unsaved = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(state.done).toBe(true);
  });

  it('does not wait forever for a save that never ends', async () => {
    const { service, state } = setup();
    void service.waitForSaves(1000).then(() => { state.done = true; });

    await vi.advanceTimersByTimeAsync(1200);
    expect(state.done).toBe(true);
  });
});
