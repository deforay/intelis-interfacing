import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
// The component is compiled as part of this module
import '../../app.module';
import { ResultsComponent } from './results.component';

describe('ResultsComponent.reSyncSelected', () => {
  // The list said Could not sync until someone pressed Refresh
  it('reads the new state from MySQL after the results are marked', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const page = Object.create(ResultsComponent.prototype) as any;
    const calls: string[] = [];
    page.selection = { selected: [{ id: 1 }, { id: 2 }], clear: vi.fn() };
    page.utilitiesService = {
      reSyncRecord: (row: any) => {
        calls.push(`mark ${row.id}`);
        return row.id === 1 ? of({}) : throwError(() => new Error('not in MySQL'));
      }
    };
    page.reload = { next: vi.fn() };
    page.backgroundSync = { syncResults: () => calls.push('read') };
    page.snackBar = { open: vi.fn() };
    page.cdRef = { detectChanges: vi.fn() };

    page.reSyncSelected();

    expect(calls).toEqual(['mark 1', 'mark 2', 'read']);
    expect(page.snackBar.open.mock.calls[0][0]).toContain('1 could not be marked');
  });
});

describe('ResultsComponent.doNotWarnAgain', () => {
  it('stops the warning only after a person agrees', async () => {
    for (const response of [0, 1]) {
      const page = Object.create(ResultsComponent.prototype) as any;
      page.sync = 'dateResult';
      page.syncFilters = [{ value: '' }, { value: 'dateResult' }];
      page.utilitiesService = { countDateResults: async () => ({ count: 3, newest: 8 }), markDateResultsChecked: vi.fn() };
      page.electronService = { ipcRenderer: { invoke: vi.fn().mockResolvedValue({ response }) } };
      page.load = vi.fn();
      page.cdRef = { detectChanges: vi.fn() };

      await page.doNotWarnAgain();

      expect(page.electronService.ipcRenderer.invoke.mock.calls[0][1].message).toContain('3 results');
      // Only the results that the question counted, not one saved while it was open
      expect(page.utilitiesService.markDateResultsChecked.mock.calls).toEqual(response ? [[8]] : []);
      expect(page.sync).toBe(response ? '' : 'dateResult');
    }
  });
});
