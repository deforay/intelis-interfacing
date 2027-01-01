import { describe, expect, it } from 'vitest';
import { controlTypeOf } from '../../../shared/control-type';

describe('controlTypeOf', () => {
  const inv = (name: string, kind = 'CO') => `SPM|1|X&ROCHE\rSAC|||X\rINV|${name}^^99ROC|OK^^HL70383|${kind}^^HL70384\rOBR||`;

  it('reads a control of the cobas 4800 from its INV segment, also without a sample ID', () => {
    const typeOf = (raw_text: string, order_id = '') => controlTypeOf({ order_id, raw_text }, 'roche-cobas-4800');
    expect(['HPosCtrl', 'LPosCtrl', 'NEGCONTROL', 'POSCONTROL', 'Unknown'].map(name => typeOf(inv(name))))
      .toEqual(['high_positive', 'low_positive', 'negative', 'positive', 'other']);
    // Every patient sample has INV segments for its plates
    expect(typeOf('SPM|1|VL1\rINV|""|OK^^HL70383|OT^^HL70384|MwpId^^99ROC', 'VL1')).toBeNull();
  });

  it('does not mark a patient sample when the text has the control of another sample', () => {
    const listed = `MSH|^~\\&|\r${inv('NEGCONTROL')}\rSPM|2|VL1&ROCHE\rOBR||\rOBX|1|ST|A||100`;
    expect(controlTypeOf({ order_id: 'VL1', raw_text: listed }, 'roche-cobas-4800')).toBeNull();
  });

  it('does not use the INV segment of another instrument, which names the controls on patient results', () => {
    expect(controlTypeOf({ order_id: 'VL1', raw_text: inv('NEGCONTROL') }, 'abbott-alinity-m')).toBeNull();
  });

  it('knows only the exact names of the m2000', () => {
    const typeOf = (order_id: string, machineType = 'abbott-m2000') => controlTypeOf({ order_id }, machineType);
    expect(['HIV_NEG', 'HIV_LOPOS', 'HIV_HIPOS'].map(name => typeOf(name))).toEqual(['negative', 'low_positive', 'high_positive']);
    expect(['HIV_NEG_12', 'HIVNEG', 'constructor', ''].map(name => typeOf(name))).toEqual([null, null, null, null]);
    expect(typeOf('HIV_NEG', 'cepheid-genexpert')).toBeNull();
  });

  it('knows the full names from Settings, with other spaces and capital letters', () => {
    const typeOf = (order_id: string, names: string | undefined) => controlTypeOf({ order_id }, 'roche-cobas-taqman', names);
    expect(['QC 1', 'QC  20', 'hiv low pos'].map(name => typeOf(name, 'qc 1, QC 20,HIV Low Pos'))).toEqual(['other', 'other', 'low_positive']);
    expect(typeOf('QC 12', 'QC 1')).toBeNull();
    // An empty item between two commas is not the name of a sample without an ID
    expect(typeOf('', 'QC 1,,')).toBeNull();
    expect(typeOf('QC 1', undefined)).toBeNull();
    expect(typeOf('344', 344 as any)).toBe('other');
    expect(typeOf('HIG POS', 'HIG POS')).toBe('high_positive');
  });
});
