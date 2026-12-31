import { Pipe, PipeTransform } from '@angular/core';

/**
 * A transmission as text that can be read: each record on its own line, and
 * the characters that frame it written as names. The stored data keeps them.
 */
@Pipe({ name: 'transmissionText', standalone: false })
export class TransmissionTextPipe implements PipeTransform {
  private static readonly NAMES: [number, string][] = [
    [0x02, '<STX>'], [0x03, '<ETX>'], [0x04, '<EOT>'], [0x05, '<ENQ>'], [0x06, '<ACK>'],
    [0x0b, '<VT>'], [0x15, '<NAK>'], [0x17, '<ETB>'], [0x1c, '<FS>']
  ];

  transform(data: string | null | undefined): string {
    return TransmissionTextPipe.NAMES
      .reduce((text, [code, name]) => text.replaceAll(String.fromCodePoint(code), name), String(data ?? ''))
      .replaceAll(/\r\n|\r|<CR>/g, '\n');
  }
}
