import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ElectronStoreService {
  private readonly store: any;
  private readonly electronStoreSubject: BehaviorSubject<any>;
  /** The settings as last read. Null when the file must be read again. */
  private settings: Record<string, any> | null = null;

  constructor() {
    if (window.require) {
      try {
        const storeClass = window.require('electron-store');
        this.store = new storeClass();
        // The main process writes the same file
        window.require('electron').ipcRenderer.on('settings-changed', () => {
          this.settings = null;
        });
        this.electronStoreSubject = new BehaviorSubject<any>(this.getAll());
      } catch (e) {
        console.warn('electron-store was not loaded:', e);
        this.electronStoreSubject = new BehaviorSubject<any>(null);
      }
    } else {
      console.warn('electron-store was not loaded');
      this.electronStoreSubject = new BehaviorSubject<any>(null);
    }
  }

  /**
   * electron-store reads and parses the whole file for every value, and the
   * page stands still meanwhile. One new result asked for six values.
   */
  private read(): Record<string, any> {
    this.settings ??= this.store.store as Record<string, any>;
    return this.settings;
  }

  // A copy, because callers change the objects they get before saving them
  get = (key: string): any => structuredClone(this.read()[key]);

  set = (key: string, value: any): void => {
    this.store.set(key, value);
    this.settings = null;
    this.electronStoreSubject.next(this.getAll());
  };

  // getAll(): any {
  //   return this.store.store;
  // }

  getAll(): any {
    const storeCopy = structuredClone(this.read());

    if (storeCopy.encryptionKey) {
      delete storeCopy.encryptionKey;
    }
    // Connection identity and credentials are managed exclusively in Electron
    // main and must not flow through renderer settings snapshots or exports.
    delete storeCopy.intelisConnection;
    delete storeCopy.sourceInstallationId;
    delete storeCopy.resultWebhook;

    return storeCopy;
  }

  electronStoreObservable(): Observable<any> {
    return this.electronStoreSubject.asObservable();
  }

  /**
   * Writes a settings file. The main process reads the store, scrubs or
   * encrypts, and writes: the passphrase is the only sensitive value that
   * crosses IPC, and the credentials themselves never come back here.
   *
   * Without `includeCredentials` the file is scrubbed, exactly as before.
   */
  exportSettings(options?: { includeCredentials?: boolean; passphrase?: string }): Promise<any> {
    return (window as any).require('electron').ipcRenderer.invoke('export-settings', {
      includeCredentials: options?.includeCredentials === true,
      passphrase: options?.passphrase ?? ''
    });
  }

  showNotification(title: string, message: string): void {
    new Notification(title, { body: message });
  }

}
