import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ElectronStoreService } from './electron-store.service';

describe('ElectronStoreService', () => {
  let file: Record<string, any>;
  let reads: number;
  let settingsChanged: () => void;
  const originalRequire = (window as any).require;

  /** Like the main process: every question reads the settings file again. */
  function answer(channel: string, key?: string, value?: any) {
    if (channel === 'settings-read') {
      reads++;
      return file ? { ok: true, settings: structuredClone(file) } : { ok: false };
    }
    if (key === 'refused') return { ok: false, message: 'The setting refused was not saved.' };
    file[key] = structuredClone(value);
    return { ok: true };
  }

  beforeEach(() => {
    file = { commonConfig: { dateFormat: 'dd/MM/yyyy' } };
    reads = 0;
    (window as any).require = () => ({ ipcRenderer: {
      sendSync: answer,
      on: (channel: string, listener: () => void) => {
        if (channel === 'settings-changed') settingsChanged = listener;
      }
    } });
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

  it('goes on with the last settings while the file cannot be read', () => {
    const service = new ElectronStoreService();
    file = null;
    settingsChanged();
    expect(service.get('commonConfig').dateFormat).toBe('dd/MM/yyyy');

    file = { commonConfig: { dateFormat: 'yyyy-MM-dd' } };
    expect(service.get('commonConfig').dateFormat).toBe('yyyy-MM-dd');
  });

  it('fails when the main process did not save the setting', () => {
    const service = new ElectronStoreService();

    expect(() => service.set('refused', 'x')).toThrow('was not saved');
  });
});
