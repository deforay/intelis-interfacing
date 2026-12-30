import { Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { LogEntry } from './log-display.service';
import { LogBufferService } from './log-buffer.service';
import { LogTextPipe } from '../pipes/log-text.pipe';

describe('LogBufferService', () => {
  const at = (second: number) => new Date(2026, 6, 14, 11, 30, second);
  const line = (message: string, second = 0, type: LogEntry['type'] = 'info', instrumentId: string | undefined = 'HL7-1') =>
    ({ message, type, instrumentId, timestamp: at(second), category: instrumentId ? 'instrument' : 'system' }) as LogEntry;

  const setup = (stored = new Subject<LogEntry[]>()) => {
    const log$ = new Subject<LogEntry>();
    const service = new LogBufferService(
      { log$ } as any,
      { getActiveInstruments: () => of([{ connectionParams: { instrumentId: 'HL7-1' } }]) } as any,
      { fetchRecentSystemLogs: () => of([]), fetchRecentLogs: () => stored } as any
    );
    const messages = (id = 'HL7-1') => service.view(id).shown.map(entry => entry.message);
    return { service, log$, stored, messages };
  };

  it('keeps every line in order, for each instrument, with no page open', () => {
    const { log$, messages } = setup();
    ['one', 'two', 'three'].forEach(text => log$.next(line(text)));
    log$.next(line('other', 0, 'info', 'ASTM-1'));

    expect(messages()).toEqual(['three', 'two', 'one']);
    expect(messages('ASTM-1')).toEqual(['other']);
  });

  it('adds the lines of earlier runs below, without a second copy of this run', () => {
    const { log$, stored, messages } = setup();
    log$.next(line('this run', 10));
    stored.next([line('earlier', 1), line('later', 2), line('this run', 10)]);

    expect(messages()).toEqual(['this run', 'later', 'earlier']);
  });

  it('keeps receiving while a filter is on, and shows everything after it', () => {
    const { service, log$, messages } = setup();
    log$.next(line('Sent ACK'));
    service.setFilter('HL7-1', { level: 'error' });
    log$.next(line('Connection error', 1, 'error'));
    log$.next(line('Receiving', 2));
    expect(messages()).toEqual(['Connection error']);

    service.setFilter('HL7-1', { level: 'all', searchText: 'ack' });
    expect(messages()).toEqual(['Sent ACK']);
    service.setFilter('HL7-1', { searchText: '' });
    expect(messages()).toEqual(['Receiving', 'Connection error', 'Sent ACK']);
  });

  it('holds the newest lines only', () => {
    const { log$, messages } = setup();
    for (let index = 0; index <= LogBufferService.MAX_ENTRIES; index++) log$.next(line(`line ${index}`));

    expect(messages()).toHaveLength(LogBufferService.MAX_ENTRIES);
    expect(messages()[0]).toBe(`line ${LogBufferService.MAX_ENTRIES}`);
  });

  it('drops the oldest lines from a filtered view too', () => {
    const { service, log$, messages } = setup();
    service.setFilter('HL7-1', { level: 'error' });
    log$.next(line('old error', 0, 'error'));
    log$.next(line('later error', 0, 'error'));
    for (let index = 1; index < LogBufferService.MAX_ENTRIES; index++) log$.next(line(`line ${index}`));

    expect(messages()).toEqual(['later error']);
  });

  it('counts system problems until the System Logs are opened', () => {
    const { service, log$ } = setup();
    log$.next(line('MySQL is away', 0, 'error', ''));
    log$.next(line('instrument problem', 0, 'error'));

    expect(service.unseenAlerts).toBe(1);
  });

  it('copies the text as it was received', () => {
    const { service, log$ } = setup();
    log$.next(line('MSH|1\rOBX|1\r'));

    expect(service.text('HL7-1')).toBe('[2026-07-14 11:30:00.000] [info] MSH|1\rOBX|1\r');
  });
});

describe('LogTextPipe', () => {
  it('starts each segment on its own line and leaves out the frame characters', () => {
    expect(new LogTextPipe().transform('\x0bMSH|1\rOBX|1\r\x1c\r')).toBe('MSH|1\nOBX|1');
  });
});
