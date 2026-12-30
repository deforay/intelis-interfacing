/**
 * The text of a received message. Bytes are first read one by one, one
 * character each, because the framing is made of single bytes. That is correct
 * for ISO 8859-1 and splits every accented letter of UTF-8 in two.
 *
 * Bytes that are valid UTF-8 are read as UTF-8. Accented ISO 8859-1 text is
 * almost never valid UTF-8, so the bytes decide, and not the character set
 * that the message names: instruments often name the wrong one.
 */
export function receivedText(oneCharacterPerByte: string): string {
  if (!/[\x80-\xff]/.test(oneCharacterPerByte)) {
    return oneCharacterPerByte;
  }
  try {
    const bytes = Uint8Array.from(oneCharacterPerByte, character => character.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return oneCharacterPerByte;
  }
}
