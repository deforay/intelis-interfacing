import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

export interface LogEntry {
  id?: number;
  type: 'info' | 'success' | 'warn' | 'error' | 'verbose';
  message: string;
  instrumentId?: string;
  timestamp: Date;
  category?: 'operational' | 'system' | 'database' | 'migration';
  displayInConsole?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class LogDisplayService {
  private readonly logSubject = new Subject<LogEntry>();

  log$ = this.logSubject.asObservable();

  log(logEntry: LogEntry) {
    if (logEntry.displayInConsole === false) {
      return;
    }

    this.logSubject.next(logEntry);
  }
}
