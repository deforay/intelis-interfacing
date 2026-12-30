/**
 * The settings of the instrument with this name. Two names can differ only in
 * capital letters or spaces, so the exact name comes first. A name that is
 * only similar is another instrument: `GX-1` is not `GX-10`.
 */
export function instrumentNamed(name: unknown, instruments: unknown): any {
  if (!Array.isArray(instruments) || !name) {
    return undefined;
  }
  const plain = (value: unknown) => String(value ?? '').trim().toLowerCase();
  return instruments.find(instrument => instrument?.analyzerMachineName === name)
    ?? instruments.find(instrument => plain(instrument?.analyzerMachineName) === plain(name));
}
