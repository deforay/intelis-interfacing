import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ElectronStoreService {
  private readonly ipcRenderer: any;
  private readonly electronStoreSubject: BehaviorSubject<any>;
  /** The settings as last read. Null when they must be asked for again. */
  private settings: Record<string, any> | null = null;
  /** Used when the file cannot be read for a moment, so that results still come in. */
  private lastSettings: Record<string, any> | null = null;

  constructor() {
    if (window.require) {
      try {
        this.ipcRenderer = window.require('electron').ipcRenderer;
        this.ipcRenderer.on('settings-changed', () => {
          this.settings = null;
        });
        this.electronStoreSubject = new BehaviorSubject<any>(this.getAll());
      } catch (e) {
        console.warn('The settings were not loaded:', e);
        this.electronStoreSubject = new BehaviorSubject<any>(null);
      }
    } else {
      console.warn('The settings were not loaded');
      this.electronStoreSubject = new BehaviorSubject<any>(null);
    }
  }

  /**
   * The main process reads the whole file for every answer, and the page stands
   * still meanwhile. One new result asked for six values.
   *
   * Passwords and keys are not in the answer. `savedSecrets` tells which are saved.
   */
  private read(): Record<string, any> {
    if (this.settings) {
      return this.settings;
    }
    const answer = this.ipcRenderer.sendSync('settings-read');
    if (answer?.ok) {
      this.settings = answer.settings;
      this.lastSettings = answer.settings;
    } else if (!this.lastSettings) {
      throw new Error('The settings could not be read.');
    }
    return this.lastSettings;
  }

  // A copy, because callers change the objects they get before saving them
  get = (key: string): any => structuredClone(this.read()[key]);

  set = (key: string, value: any): void => {
    const answer = this.ipcRenderer.sendSync('settings-save', key, value);
    if (!answer?.ok) {
      throw new Error(answer?.message ?? 'The setting was not saved.');
    }
    this.settings = null;
    this.electronStoreSubject.next(this.getAll());
  };

  getAll(): any {
    return structuredClone(this.read());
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
