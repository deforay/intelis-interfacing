import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ElectronStoreService } from './electron-store.service';

describe('ElectronStoreService', () => {
  let file: Record<string, any>;
  let reads: number;
  let settingsChanged: () => void;
  const originalRequire = (window as any).require;

  /** Like electron-store: every read parses the settings file again. */
  class FakeStore {
    get store() {
      reads++;
      return structuredClone(file);
    }
    get(key: string) {
      return this.store[key];
    }
    set(key: string, value: any) {
      file[key] = structuredClone(value);
    }
  }

  beforeEach(() => {
    file = { commonConfig: { dateFormat: 'dd/MM/yyyy' }, encryptionKey: 'key' };
    reads = 0;
    (window as any).require = (name: string) => name === 'electron-store'
      ? FakeStore
      : { ipcRenderer: { on: (channel: string, listener: () => void) => {
        if (channel === 'settings-changed') settingsChanged = listener;
      } } };
  });

  afterEach(() => {
    (window as any).require = originalRequire;
  });

  // The page stands still during each read, and a slow disk makes that long
  it('reads the settings file once for many questions', () => {
    const service = new ElectronStoreService();
    const readsAtStart = reads;

    for (let i = 0; i < 100; i++) {
      expect(service.get('commonConfig').dateFormat).toBe('dd/MM/yyyy');
      service.get('instrumentsConfig');
      service.getAll();
    }

    expect(reads - readsAtStart).toBeLessThanOrEqual(1);
  });

  it('returns a value it has set', () => {
    const service = new ElectronStoreService();
    service.get('commonConfig');
    service.set('commonConfig', { dateFormat: 'yyyy-MM-dd' });

    expect(service.get('commonConfig').dateFormat).toBe('yyyy-MM-dd');
  });

  it('reads the file again after the main process changed it', () => {
    const service = new ElectronStoreService();
    service.get('commonConfig');
    file['commonConfig'] = { dateFormat: 'yyyy-MM-dd' };
    settingsChanged();

    expect(service.get('commonConfig').dateFormat).toBe('yyyy-MM-dd');
  });

  it('does not change a setting when a caller changes the object it got', () => {
    const service = new ElectronStoreService();
    service.get('commonConfig').dateFormat = 'changed';
    service.getAll().commonConfig.dateFormat = 'changed';

    expect(service.get('commonConfig').dateFormat).toBe('dd/MM/yyyy');
  });

  it('keeps the encryption key out of the settings it hands out together', () => {
    expect(new ElectronStoreService().getAll()).not.toHaveProperty('encryptionKey');
  });
});
