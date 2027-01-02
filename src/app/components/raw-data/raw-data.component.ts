import { Component, OnInit, OnDestroy, ChangeDetectorRef, ViewChild, ChangeDetectionStrategy, ElementRef } from '@angular/core';
import { UtilitiesService } from '../../services/utilities.service';
import { ElectronService } from '../../core/services';
import { RawDataProcessorService, ReprocessingStatus } from '../../services/raw-data-processor.service';
import { DatabaseService } from '../../services/database.service';
import { RawDataFilter, RawDataStore } from '../../interfaces/raw-machine-data.interface';
import { ActivatedRoute } from '@angular/router';
import { PageEvent } from '@angular/material/paginator';
import { MatTableDataSource } from '@angular/material/table';
import { SelectionModel } from '@angular/cdk/collections';
import { Subscription, throttleTime } from 'rxjs';
import { NgModel } from '@angular/forms';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { DISPLAY_DATE_FORMATS, DisplayDateAdapter } from '../../services/display-date-adapter';
import { DEFAULT_DATE_DISPLAY_FORMAT, formatDisplayDate, isDateDisplayFormat } from '../../../../shared/date-display';
import { ElectronStoreService } from '../../services/electron-store.service';

@Component({
  standalone: false,
  selector: 'app-raw-data',
  templateUrl: './raw-data.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./raw-data.component.scss'],
  // The date fields take and show days in the Display Date Format.
  providers: [
    { provide: DateAdapter, useClass: DisplayDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: DISPLAY_DATE_FORMATS }
  ]
})
export class RawDataComponent implements OnInit, OnDestroy {
  public displayedColumns: string[] = [
    'select',
    'instrument',
    'added_on',
    'data',
    'actions'
  ];

  private reprocessingSubscription: Subscription;

  public isReprocessing = false;
  /** Stop was pressed, and the current transmission is not finished yet. */
  public stopping = false;
  public reprocessingStatus: ReprocessingStatus = {
    inProgress: false,
    processedCount: 0,
    totalCount: 0,
    currentItem: '',
    success: 0,
    empty: 0,
    failed: 0,
    errors: [],
    saved: 0,
    unchanged: 0,
    cancelled: false,
    stoppedBy: null
  };

  /** The filter being edited; `applied` is the one the list shows. */
  public filter: RawDataFilter = { instrumentId: '', from: '', to: '', search: '' };
  public applied: RawDataFilter = {};
  /** The days picked in the date fields; `filter` holds them as YYYY-MM-DD. */
  public fromDate: Date | null = null;
  public toDate: Date | null = null;
  public instrumentNames: string[] = [];
  public store: RawDataStore = 'sqlite';
  public total = 0;
  public pageSize = 50;
  public pageIndex = 0;
  public loading = false;
  public loaded = false;
  /** What went wrong, shown above the list. */
  public problem = '';
  private loads = 0;
  private closed = false;

  private processingStartTime: number;

  // Compared by ID: each load brings new objects for the same transmissions
  readonly selection = new SelectionModel<any>(true, [], true, (a, b) => a.id === b.id);

  dataSource = new MatTableDataSource<any>();

  constructor(
    private readonly utilitiesService: UtilitiesService,
    private readonly electronService: ElectronService,
    private readonly rawDataProcessor: RawDataProcessorService,
    private readonly databaseService: DatabaseService,
    private readonly cdRef: ChangeDetectorRef,
    private readonly electronStoreService: ElectronStoreService,
    private readonly route: ActivatedRoute
  ) { }

  /** The Display Date Format, shown as the date fields' placeholder. */
  get dateFormat(): string {
    const format = this.electronStoreService.get('commonConfig')?.dateFormat;
    return isDateDisplayFormat(format) ? format : DEFAULT_DATE_DISPLAY_FORMAT;
  }

  /** A picked day as the YYYY-MM-DD the filter compares, or '' for none. */
  static storedDay(date: Date | null): string {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const two = (n: number) => String(n).padStart(2, '0');
    return `${String(date.getFullYear()).padStart(4, '0')}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  }

  setFrom(date: Date | null): void {
    this.fromDate = date;
    this.filter.from = RawDataComponent.storedDay(date);
  }

  setTo(date: Date | null): void {
    this.toDate = date;
    this.filter.to = RawDataComponent.storedDay(date);
  }

  /** A YYYY-MM-DD day in the Display Date Format. */
  private displayDay(day: string): string {
    const [year, month, date] = day.split('-').map(Number);
    return formatDisplayDate(new Date(year, month - 1, date), this.dateFormat);
  }

  ngOnInit() {
    void this.openList();

    // A run reports twice for each transmission, which is far more than anyone can read
    this.reprocessingSubscription = this.rawDataProcessor.getReprocessingStatus()
      .pipe(throttleTime(250, undefined, { leading: true, trailing: true }))
      .subscribe(status => {
        this.reprocessingStatus = status;
        this.isReprocessing = status.inProgress;
        this.stopping = this.stopping && status.inProgress;
        this.cdRef.detectChanges();
      });
  }

  /** The Results page links to the raw data of the results that are a date: ?show=dateResults */
  private async openList(): Promise<void> {
    if (this.route.snapshot.queryParamMap.get('show') === 'dateResults') {
      try {
        this.applied = { transmissionIds: await this.databaseService.transmissionsOfDateResults() };
      } catch (error) {
        console.error('Could not find the raw data of the results:', error);
        // Never all raw data in its place, because it can be reprocessed here
        this.applied = { transmissionIds: [] };
        this.problem = 'The raw data of these results could not be found. Open the Results page and try again.';
        this.loaded = true;
        if (!this.closed) this.cdRef.detectChanges();
        return;
      }
    }
    if (!this.closed) await this.loadPage();
  }

  /** True when no instrument has sent anything yet. */
  get nothingStored(): boolean {
    return this.loaded && this.total === 0 && !this.isFiltered && !this.problem;
  }

  get runTitle(): string {
    if (this.isReprocessing) return 'Reprocessing';
    return this.reprocessingStatus.cancelled || this.reprocessingStatus.stoppedBy ? 'Reprocessing Stopped' : 'Reprocessing Complete';
  }

  /** True when the filter picks out a subset rather than everything. */
  get isFiltered(): boolean {
    return !!(this.applied.instrumentId || this.applied.from || this.applied.to || this.applied.search || this.applied.transmissionIds);
  }

  @ViewChild('fromModel') fromModel: NgModel;
  @ViewChild('toModel') toModel: NgModel;
  @ViewChild('fromInput') fromInput: ElementRef<HTMLInputElement>;
  @ViewChild('toInput') toInput: ElementRef<HTMLInputElement>;

  /**
   * A typed day that is not a real day in the Display Date Format. The date
   * field reports it as a parse error; its value is then empty.
   */
  get invalidDay(): boolean {
    return !!(this.fromModel?.errors?.['matDatepickerParse'] || this.toModel?.errors?.['matDatepickerParse']);
  }

  get invalidRange(): boolean {
    return !!(this.filter.from && this.filter.to && this.filter.from > this.filter.to);
  }

  applyFilter(): void {
    if (this.invalidRange || this.invalidDay) {
      return;
    }
    this.applied = {
      instrumentId: this.filter.instrumentId || undefined,
      from: this.filter.from || undefined,
      to: this.filter.to || undefined,
      search: (this.filter.search ?? '').trim() || undefined,
      transmissionIds: this.applied.transmissionIds
    };
    this.pageIndex = 0;
    this.selection.clear();
    void this.loadPage();
  }

  clearFilter(): void {
    // Empty the date fields' text and reset them, which drops a day they
    // could not read, then show everything. Clearing is never refused.
    for (const input of [this.fromInput, this.toInput]) {
      if (input) input.nativeElement.value = '';
    }
    this.fromModel?.reset(null);
    this.toModel?.reset(null);
    this.filter = { instrumentId: '', from: '', to: '', search: '' };
    this.fromDate = null;
    this.toDate = null;
    this.applied = {};
    this.pageIndex = 0;
    this.selection.clear();
    void this.loadPage();
  }

  onPage(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.selection.clear();
    void this.loadPage();
  }

  async loadPage(): Promise<void> {
    const load = ++this.loads;
    this.loading = true;
    this.problem = '';
    this.cdRef.detectChanges();
    try {
      const page = await this.databaseService.listRawData(this.applied, this.pageSize, this.pageIndex * this.pageSize);
      const names = await this.databaseService.listRawDataInstruments(page.store);
      // The operator went on to another page while this one was read
      if (load !== this.loads) return;
      // The same ID is another transmission in the other database
      if (page.store !== this.store) this.selection.clear();
      this.store = page.store;
      this.total = page.total;
      this.dataSource.data = page.rows.map(row => ({ ...row, expanded: false }));
      this.instrumentNames = names;
    } catch (error) {
      if (load !== this.loads) return;
      console.error('Error fetching raw data:', error);
      this.problem = 'Raw data could not be read.';
      this.utilitiesService.logger('error', 'Failed to fetch raw data ' + (error?.message ?? error), null);
      this.dataSource.data = [];
      this.total = 0;
    } finally {
      if (load === this.loads && !this.closed) {
        this.loading = false;
        this.loaded = true;
        this.cdRef.detectChanges();
      }
    }
  }

  /** Whether the number of selected elements matches the number of rows on the page. */
  isAllSelected() {
    const numSelected = this.selection.selected.length;
    const numRows = this.dataSource.data.length;
    return numSelected === numRows && numRows > 0;
  }

  /** Selects all rows on the page if they are not all selected; otherwise clears the selection. */
  masterToggle() {
    if (this.isAllSelected()) {
      this.selection.clear();
    } else {
      this.dataSource.data.forEach(row => this.selection.select(row));
    }
  }

  reprocessSingleRow(row: any): void {
    this.selection.clear();
    this.selection.select(row);
    void this.reprocessSelected();
  }

  async reprocessSelected(): Promise<void> {
    const selected = [...this.selection.selected].sort((a, b) => Number(a.id) - Number(b.id));
    if (this.isReprocessing || selected.length === 0) {
      return;
    }
    if (selected.length > 5 && !await this.confirmed(selected.length, 'the transmissions that you selected')) {
      return;
    }
    await this.run(`${selected.length} selected raw data entries`, () => this.rawDataProcessor.reprocessRawData(selected));
    this.selection.clear();
  }

  /**
   * Reprocesses every transmission the current filter matches, not only the
   * page shown. Those that arrived since the list was read are included: their
   * results are saved already, so nothing is saved twice.
   */
  async reprocessAllMatching(): Promise<void> {
    if (this.isReprocessing || this.total === 0) {
      return;
    }
    const scope = this.describeFilter(this.applied);
    const filter = { ...this.applied };
    const store = this.store;
    if (!await this.confirmed(this.total, scope)) {
      return;
    }
    // The text can be a sample ID, which does not belong in a log
    const logged = this.describeFilter({ ...filter, search: filter.search && '…' });
    await this.run(`${this.total} raw data entries (${logged})`, () => this.rawDataProcessor.reprocessMatching(store, filter));
  }

  /**
   * Asks in a window of the main process. WHY: the instrument connections run
   * in this page, and confirm() or alert() stops all of them until somebody
   * answers it.
   */
  private async confirmed(count: number, scope: string): Promise<boolean> {
    const answer = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type: 'question',
      buttons: ['Cancel', 'Reprocess'],
      defaultId: 0,
      cancelId: 0,
      title: 'Reprocess Raw Data',
      message: count === 1 ? 'Reprocess 1 transmission?' : `Reprocess ${count.toLocaleString()} transmissions?`,
      detail: `This reads again: ${scope}.\n\n` +
        'If a result is the same as the saved one, nothing happens. ' +
        'If it is different, the tool saves it as a new result and sends it to the LIS. The old result stays.\n\n' +
        'You can stop at any time.'
    });
    return answer?.response === 1 && !this.isReprocessing;
  }

  closeOutcome(): void {
    this.rawDataProcessor.clearOutcome();
  }

  cancelReprocessing(): void {
    this.stopping = true;
    this.rawDataProcessor.cancel();
  }

  private describeFilter(filter: RawDataFilter): string {
    const parts: string[] = [];
    parts.push(filter.instrumentId || 'all instruments');
    if (filter.from || filter.to) {
      parts.push(`${filter.from ? this.displayDay(filter.from) : 'the start'} to ${filter.to ? this.displayDay(filter.to) : 'today'}`);
    }
    if (filter.search) {
      parts.push(`containing "${filter.search}"`);
    }
    if (filter.transmissionIds) parts.push('only the raw data of results that are dates');
    return parts.join(', ');
  }

  private async run(description: string, work: () => Promise<ReprocessingStatus>): Promise<void> {
    this.processingStartTime = Date.now();
    let failure = '';
    this.isReprocessing = true;
    this.utilitiesService.logger('info', `Starting reprocessing of ${description}`, null);
    try {
      const result = await work();
      this.logOutcome(result, this.formatProcessingTime(Date.now() - this.processingStartTime));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      this.utilitiesService.logger('error', `Error during reprocessing: ${errorMessage}`, null);
      failure = `Reprocessing did not start: ${errorMessage}`;
    }
    this.isReprocessing = false;
    if (this.closed) return;
    await this.loadPage();
    if (failure) {
      this.problem = failure;
      this.cdRef.detectChanges();
    }
  }

  private logOutcome(status: ReprocessingStatus, processingTime: string): void {
    if (status.stoppedBy) {
      this.utilitiesService.logger('error',
        `Reprocessing stopped after ${status.processedCount} of ${status.totalCount} transmissions: ${status.stoppedBy}`, null);
    }
    if (status.failed > 0 || status.stoppedBy) {
      if (status.failed > 0) {
        this.utilitiesService.logger('warn', `Reprocessing completed with ${status.failed} failures.`, null);
      }
      status.errors.forEach((error, index) => {
        this.utilitiesService.logger('error', `Error ${index + 1}: ${error}`, null);
      });
    } else {
      this.utilitiesService.logger('success',
        `Reprocessed ${status.processedCount} transmissions in ${processingTime}: ${status.saved} new results, ` +
        `${status.unchanged} already stored, ${status.empty} transmissions with no results`,
        null);
    }
  }

  formatProcessingTime(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    if (minutes === 0) {
      return `${seconds} seconds`;
    }

    return `${minutes} min ${remainingSeconds} sec`;
  }

  ngOnDestroy() {
    this.closed = true;
    this.reprocessingSubscription?.unsubscribe();
  }
}
