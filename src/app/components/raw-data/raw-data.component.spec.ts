import { describe, expect, it, vi } from 'vitest';
// The component is compiled as part of this module
import '../../app.module';
import { RawDataComponent } from './raw-data.component';

describe('RawDataComponent.openList', () => {
  it('never shows all raw data when it cannot find the raw data of the results that are dates', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = Object.create(RawDataComponent.prototype) as any;
    page.applied = {};
    page.route = { snapshot: { queryParamMap: new Map([['show', 'dateResults']]) } };
    page.databaseService = { transmissionsOfDateResults: vi.fn().mockRejectedValue(new Error('no answer')), listRawData: vi.fn() };
    page.cdRef = { detectChanges: vi.fn() };

    await page.openList();

    expect(page.databaseService.listRawData).not.toHaveBeenCalled();
    expect(page.applied.transmissionIds).toEqual([]);
    expect(page.problem).toContain('could not be found');
  });
});
