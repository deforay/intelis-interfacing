import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { SelectionModel } from '@angular/cdk/collections';
import { ActivatedRoute } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginator } from '@angular/material/paginator';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSort } from '@angular/material/sort';
import { MatTableDataSource } from '@angular/material/table';
import { catchError, EMPTY, forkJoin, from, map, merge, of, Subject, Subscription, switchMap } from 'rxjs';
import { debounceTime, throttleTime } from 'rxjs/operators';
import { CONTROL_TYPE_LABELS, ControlType } from '../../../../shared/control-type';
import { resultStatusDisplay, ResultStatusDisplay } from '../../../../shared/result-status';
import { ElectronService } from '../../core/services';
import { LIMS_SYNC_STATUS } from '../../constants/domain.constants';
import { BackgroundSyncService } from '../../services/background-sync.service';
import { ResultKind, SyncFilter } from '../../services/database.service';
import { InstrumentInterfaceService } from '../../services/instrument-interface.service';
import { UtilitiesService } from '../../services/utilities.service';
import { WindowStateService } from '../../services/window-state.service';
import { TransmissionDialogComponent } from '../transmission-dialog/transmission-dialog.component';

/** The newest stored results, and whether the LIS has them. */
@Component({
  standalone: false,
  selector: 'app-results',
  templateUrl: './results.component.html',
  styleUrls: ['./results.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResultsComponent implements OnInit, AfterViewInit, OnDestroy {
  private static readonly COLUMNS = [
    'select', 'machine_used', 'order_id', 'results', 'notes', 'analysed_date_time', 'added_on',
    'result_status_as_sent', 'lims_sync_status', 'original'
  ];
  /**
   * Notes only when a listed result has one, so an empty column does not push
   * the sync status off the screen.
   */
  visibleColumns = ResultsComponent.COLUMNS.filter(column => column !== 'notes');

  searchText = '';
  /** The instrument whose results are shown, or '' for all. */
  instrument = '';
  instrumentNames: string[] = [];
  sync: SyncFilter = '';
  syncFilters: { value: SyncFilter; label: string }[] = [
    { value: '', label: 'All results' },
    { value: 'synced', label: 'Synced to LIS' },
    { value: 'waiting', label: 'Not Yet Synced' },
    { value: 'overdue', label: 'Not Yet Synced for One Day' },
    { value: 'notSynced', label: 'Could Not Sync' }
  ];
  /** Each visit starts with the tests, so a choice from before hides no patient result. */
  kind: ResultKind = 'tests';
  readonly kinds: { value: ResultKind; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'tests', label: 'Tests' },
    { value: 'controls', label: 'Controls' }
  ];
  /** Controls with the searched sample ID, when the list shows only tests. */
  hiddenControls = 0;
  loaded = false;

  readonly dataSource = new MatTableDataSource<any>();
  // Compared by ID: each reload brings new objects for the same results
  readonly selection = new SelectionModel<any>(true, [], true, (a, b) => a.id === b.id);
  @ViewChild(MatPaginator, { static: true }) paginator: MatPaginator;
  @ViewChild(MatSort, { static: true }) sort: MatSort;

  private readonly reload = new Subject<void>();
  private readonly typed = new Subject<void>();
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly utilitiesService: UtilitiesService,
    private readonly backgroundSync: BackgroundSyncService,
    private readonly instrumentInterface: InstrumentInterfaceService,
    private readonly dialog: MatDialog,
    private readonly snackBar: MatSnackBar,
    private readonly cdRef: ChangeDetectorRef,
    private readonly windowState: WindowStateService,
    private readonly route: ActivatedRoute,
    private readonly electronService: ElectronService
  ) { }

  ngOnInit(): void {
    // The Dashboard links to the results that need attention: ?sync=notSynced, and to the controls: ?show=controls
    const linked = this.route.snapshot.queryParamMap;
    // Few labs have such results, so the list offers this choice only then
    if (linked.get('sync') === 'dateResult') this.syncFilters = [...this.syncFilters, { value: 'dateResult', label: 'Date, Not a Test Result' }];
    this.sync = this.syncFilters.find(item => item.value === linked.get('sync'))?.value ?? '';
    this.kind = this.kinds.find(item => item.value === linked.get('show'))?.value ?? 'tests';

    // Received On sorts by row ID, the order results arrived. The stored time
    // has no zone, so it can run backwards across a time zone change.
    const sortValue = this.dataSource.sortingDataAccessor;
    this.dataSource.sortingDataAccessor = (row, column) =>
      column === 'added_on' && row?.id != null ? Number(row.id) : sortValue(row, column);

    this.subscriptions.add(this.reload.pipe(switchMap(() => {
      // One letter matches nearly everything, so it does not search yet
      const typed = this.searchText.trim();
      const search = typed.length > 1 ? typed : '';
      return forkJoin({
        rows: this.utilitiesService.fetchRecentResults(search, this.instrument, this.sync, this.kind),
        hiddenControls: search && this.kind === 'tests'
          ? from(this.utilitiesService.countControlsWithSampleId(search, this.instrument, this.sync)) : of(0)
      }).pipe(
        catchError(error => {
          console.error('Could not read the results:', error);
          return EMPTY;
        })
      );
    })).subscribe(({ rows, hiddenControls }) => {
      this.hiddenControls = hiddenControls;
      this.show(rows);
    }));
    this.subscriptions.add(this.typed.pipe(debounceTime(300)).subscribe(() => this.load()));
    this.subscriptions.add(merge(this.instrumentInterface.resultSaved$, this.backgroundSync.resultsChanged$)
      // Reads 1,000 results again, so not for each one while many arrive
      .pipe(throttleTime(2000, undefined, { leading: true, trailing: true }), this.windowState.whenShown())
      .subscribe(() => {
        this.reload.next();
        // The list then leaves out a new instrument, so show() cannot see it
        if (this.instrument) this.listInstruments();
      }));

    this.reload.next();
    this.backgroundSync.syncResults();
    this.listInstruments();
  }

  ngAfterViewInit(): void {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  search(text: string): void {
    this.searchText = text;
    this.typed.next();
  }

  async doNotWarnAgain(): Promise<void> {
    try {
      const { count, newest } = await this.utilitiesService.countDateResults();
      const answer = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
        type: 'question', buttons: ['Cancel', 'Do Not Warn Again'], defaultId: 0, cancelId: 0, title: 'Results That Are Dates',
        message: `Stop the warning for ${count === 1 ? '1 result' : `${count.toLocaleString()} results`}?`,
        detail: 'This counts all results that are dates, also those that a search or choice hides now. The results stay saved.'
      });
      if (answer?.response !== 1) return;
      this.utilitiesService.markDateResultsChecked(newest);
      this.syncFilters = this.syncFilters.filter(item => item.value !== 'dateResult');
      this.sync = '';
      this.load();
    } catch (error) {
      console.error('Could not save that the results are checked:', error);
      this.snackBar.open('The choice was not saved. Press Do Not Warn Again once more.', undefined,
        { duration: 5000, horizontalPosition: 'end', verticalPosition: 'bottom' });
    }
    this.cdRef.detectChanges();
  }

  choose(kind: ResultKind): void {
    this.kind = kind;
    this.load();
  }

  /** Shows the results of a new search or instrument. A hidden result is not left selected. */
  load(): void {
    this.selection.clear();
    this.paginator.firstPage();
    this.reload.next();
  }

  refresh(): void {
    this.backgroundSync.syncResults();
    this.reload.next();
  }

  get allSelected(): boolean {
    return this.dataSource.data.length > 0 && this.selection.selected.length === this.dataSource.data.length;
  }

  toggleAll(): void {
    if (this.allSelected) {
      this.selection.clear();
    } else {
      this.selection.select(...this.dataSource.data);
    }
  }

  controlLabel(row: any): string {
    return CONTROL_TYPE_LABELS[row.control_type as ControlType] ?? CONTROL_TYPE_LABELS.other;
  }

  /** The Result Status column: what the analyzer said about the result. */
  resultStatus(row: any): ResultStatusDisplay {
    return resultStatusDisplay(row);
  }

  /**
   * The Synced to LIS column: what the LIS did with a captured result. The words
   * avoid "failed" and "rejected". In a laboratory those describe a test or a
   * sample, and this column is about neither.
   */
  limsStatus(row: any, answeredOn: string): { label: string; title: string; icon: string; state: 'received' | 'waiting' | 'could-not-sync' } {
    const on = answeredOn ? ` on ${answeredOn}` : '';
    switch (Number(row?.lims_sync_status)) {
      case LIMS_SYNC_STATUS.SYNCED:
        return { label: 'Yes', title: `The LIS received this result${on}.`, icon: 'ph-check', state: 'received' };
      case LIMS_SYNC_STATUS.PENDING:
        return { label: 'Not yet', title: 'The LIS has not taken this result yet.', icon: 'ph-clock', state: 'waiting' };
      default:
        return {
          label: 'Could not sync',
          title: `This result could not sync to the LIS${on}. The test result is unchanged. To send it again, select the row and press Re-sync Selected.`,
          icon: 'ph-warning',
          state: 'could-not-sync'
        };
    }
  }

  /** Opens the records a result was read from and the transmission they came in. */
  showOriginal(row: any, event?: Event): void {
    event?.stopPropagation();
    this.dialog.open(TransmissionDialogComponent, { data: row, width: '900px', maxWidth: '95vw' });
  }

  /**
   * Marks the selected results to be sent to the LIS again, then says how many
   * were marked. Synced to LIS shows Not yet until the LIS takes them.
   */
  reSyncSelected(): void {
    const rows = [...this.selection.selected];
    if (rows.length === 0) return;

    forkJoin(rows.map(row => this.utilitiesService.reSyncRecord(row).pipe(
      map(() => true),
      catchError(error => {
        console.error('Error during re-sync:', error);
        return of(false);
      })
    ))).subscribe(outcomes => {
      const marked = outcomes.filter(Boolean).length;
      const notMarked = outcomes.length - marked;
      const results = `${marked} ${marked === 1 ? 'result' : 'results'} will sync to the LIS again.`;
      this.selection.clear();
      // The mark is in MySQL. This reads it back, and the list then shows Not yet.
      this.refresh();
      this.snackBar.open(
        notMarked === 0 ? results : `${results} ${notMarked} could not be marked. Select them and press Re-sync Selected again.`,
        undefined,
        { duration: 5000, horizontalPosition: 'end', verticalPosition: 'bottom' }
      );
      this.cdRef.detectChanges();
    });
  }

  private listInstruments(): void {
    this.utilitiesService.listResultInstruments().then(names => {
      this.instrumentNames = names;
      if (!this.subscriptions.closed) this.cdRef.detectChanges();
    }).catch(error => console.error('Could not list the instruments with results:', error));
  }

  private show(rows: any[]): void {
    const hasNotes = rows.some(row => typeof row.notes === 'string' && row.notes.trim() !== '');
    this.visibleColumns = ResultsComponent.COLUMNS.filter(column => hasNotes || column !== 'notes');
    // A result that left the list can no longer be seen, so it is not selected either
    const listed = new Set(rows.map(row => row.id));
    this.selection.deselect(...this.selection.selected.filter(row => !listed.has(row.id)));
    this.dataSource.data = rows;
    // The first result of an instrument arrived while the page was open
    if (this.loaded && rows.some(row => row.machine_used && !this.instrumentNames.includes(row.machine_used))) {
      this.listInstruments();
    }
    this.loaded = true;
    this.cdRef.detectChanges();
  }
}
