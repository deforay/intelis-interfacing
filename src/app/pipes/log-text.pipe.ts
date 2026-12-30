import { Pipe, PipeTransform } from '@angular/core';

/**
 * Starts each HL7 segment or ASTM record on its own line. Analyzers end them
 * with a carriage return, which the page does not show as a line break. The
 * characters that mark the start and end of an HL7 message have no shape on
 * the screen, so they are left out. The stored log keeps them.
 */
@Pipe({ name: 'logText', standalone: false })
export class LogTextPipe implements PipeTransform {
  private static readonly START = String.fromCodePoint(0x0b);
  private static readonly END = String.fromCodePoint(0x1c);

  transform(message: string): string {
    return String(message ?? '')
      .replaceAll(LogTextPipe.START, '')
      .replaceAll(LogTextPipe.END, '')
      .replaceAll(/\r\n?/g, '\n')
      .trimEnd();
  }
}
