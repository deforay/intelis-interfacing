import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, from } from 'rxjs';
import { map } from 'rxjs/operators';
import { ElectronStoreService } from './electron-store.service';
import { ElectronService } from '../core/services';
import { LisApiConfig, LisInstrumentsResult } from '../interfaces/lis-api-config.interface';

@Injectable({
  providedIn: 'root'
})
export class LisApiService {
  private readonly instrumentNames$ = new BehaviorSubject<string[]>([]);

  constructor(
    private readonly electronStoreService: ElectronStoreService,
    private readonly electronService: ElectronService
  ) {
    this.loadAndFetch();
  }

  getInstrumentNames(): Observable<string[]> {
    return this.instrumentNames$.asObservable();
  }

  getCurrentInstrumentNames(): string[] {
    return this.instrumentNames$.getValue();
  }

  /** Asks with the settings on the screen. A blank password means the saved one. */
  testAndFetch(config?: LisApiConfig): Observable<string[]> {
    return from(this.electronService.ipcRenderer.invoke('lis-instruments-fetch', config) as Promise<LisInstrumentsResult>).pipe(
      map(result => {
        if (result.ok === false) {
          throw new Error(result.message);
        }
        this.instrumentNames$.next(result.names);
        return result.names;
      })
    );
  }

  private loadAndFetch(): void {
    const config = this.electronStoreService.get('lisApiConfig') as LisApiConfig;
    if (!config?.url || !config.fetchInstruments?.enabled) {
      return;
    }
    this.testAndFetch().subscribe({
      error: (err) => console.warn('LIS API auto-fetch failed:', err.message)
    });
  }
}
