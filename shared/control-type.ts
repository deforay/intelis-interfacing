// Controls: samples with a known value that an instrument tests to check
// itself. They arrive like the results of patients. A patient result marked as
// a control would not reach the patient, so nothing is guessed from a name
// that only looks like a control.

export type ControlType = 'negative' | 'low_positive' | 'high_positive' | 'positive' | 'other';

export const CONTROL_TYPE_LABELS: Readonly<Record<ControlType, string>> = {
  negative: 'Negative control',
  low_positive: 'Low positive control',
  high_positive: 'High positive control',
  positive: 'Positive control',
  other: 'Control'
};

const M2000_CONTROLS: Readonly<Record<string, ControlType>> = {
  HIV_NEG: 'negative',
  HIV_LOPOS: 'low_positive',
  HIV_HIPOS: 'high_positive'
};

/** The same name, also with other capital letters or more spaces: TaqMan sends `QC 1` and `QC  20`. */
const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The kind of control that a name says, such as `LPosCtrl` or `NEGCONTROL`. */
function typeFromName(name: string): ControlType {
  const text = name.toLowerCase().replace(/[^a-z]/g, '');
  if (text.includes('neg')) return 'negative';
  if (text.startsWith('lpos') || /low?pos/.test(text)) return 'low_positive';
  if (text.startsWith('hpos') || /hi(?:gh?)?pos/.test(text)) return 'high_positive';
  if (text.includes('pos')) return 'positive';
  return 'other';
}

/**
 * @param result.raw_text the records of this result, or of the whole message when it lists its samples apart
 * @param controlNames the names from Settings, with a comma between them
 * @returns null for the result of a sample
 */
export function controlTypeOf(
  result: { order_id?: string | null; raw_text?: string | null },
  machineType: string | undefined,
  controlNames?: string | null
): ControlType | null {
  const name = (result.order_id ?? '').trim();

  if (machineType === 'roche-cobas-4800') {
    // The INV segment of a control has its name, and CO as the kind of substance.
    // Only a segment after the sample belongs to it. A text with more than
    // one sample does not say whose segment it is.
    const samples = (result.raw_text ?? '').split(/^SPM\|/m).slice(1);
    const control = (samples[0] ?? '').split(/[\r\n]+/).map(segment => segment.split('|'))
      .find(([type, , , kind]) => type === 'INV' && kind?.split('^')[0] === 'CO');
    if (samples.length === 1 && control) return typeFromName(control[1].split('^')[0]);
  }
  if (machineType === 'abbott-m2000' && Object.hasOwn(M2000_CONTROLS, name)) return M2000_CONTROLS[name];

  // A settings file that was changed by hand can have a number here
  const isNamed = name !== '' && `${controlNames ?? ''}`.split(',').some(item => plain(item) === plain(name));
  return isNamed ? typeFromName(name) : null;
}
