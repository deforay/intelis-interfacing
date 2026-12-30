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
