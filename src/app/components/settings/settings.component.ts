import { RawDataProcessorService, CompactionProgress, CompactionReport } from '../../services/raw-data-processor.service';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, FormGroup, FormArray, Validators, AbstractControl, ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ANALYZER_TYPES, analyzerTypeLabel, protocolLabel } from '../../constants/domain.constants';
import { ElectronService } from '../../core/services';
import { ElectronStoreService } from '../../services/electron-store.service';
import { UtilitiesService } from '../../services/utilities.service';
import { SavedSecrets, sameMysqlLogin, sameServer } from '../../../../shared/page-settings';
import { v4 as uuidv4 } from 'uuid';
import { ConnectionManagerService, connectionTone } from '../../services/connection-manager.service';
import { Subscription } from 'rxjs';
import { DatabaseService, StoreUsage } from '../../services/database.service';
import { LisApiService } from '../../services/lis-api.service';
import { LisApiConfig } from '../../interfaces/lis-api-config.interface';
import { IntelisResultSyncService } from '../../services/intelis-result-sync.service';
import { IntelisConnectionService } from '../../services/intelis-connection.service';
import { ResultWebhookService } from '../../services/result-webhook.service';
import { normalizeResultRules, ResultRule } from '../../../../shared/result-rules';
import { applyRecommendedProtocol, instrumentForSave, protocolMismatchWarning, savedInstrumentFormGroup } from './instrument-form';
import { DATE_DISPLAY_FORMATS, dateDisplayFormatLabel, DEFAULT_DATE_DISPLAY_FORMAT } from '../../../../shared/date-display';
import { isTimeZone, listTimeZones, systemTimeZone, timeZoneOffsetLabel } from '../../../../shared/time-zone';
import { ResultWebhookSyncService } from '../../services/result-webhook-sync.service';
import {
  isPlainHttpToAnotherHost,
  ResultWebhookSaveRequest,
  ResultWebhookState
} from '../../../../shared/result-webhook';
import {
  formatIntelisConnectionCode,
  getIntelisResultDeliveryLimits,
  IntelisConnectionState,
  isValidIntelisConnectionCode
} from '../../../../shared/intelis-connection';
import {
  DEFAULT_SETTINGS_BACKUP_CONFIG,
  MIN_PASSPHRASE_LENGTH,
  SettingsBackupConfig,
  SettingsBackupInterval
} from '../../../../shared/settings-backup';

@Component({
  standalone: false,
  selector: 'app-settings',
  templateUrl: './settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./settings.component.scss']
})
export class SettingsComponent implements OnInit, OnDestroy {
  public settingsForm: FormGroup;
  public appPath: string = "";
  public machineIps: string[] = [];
  public availableInstruments = [];
  private instrumentsSubscription: Subscription;
  private lisSubscription: Subscription;
  private intelisSubscription: Subscription;

  // Sidebar
  public activeSection: string = 'system';
  public readonly analyzerTypes = ANALYZER_TYPES;
  /** True once the form is saved or the operator discards the changes. */
  private mayLeave = false;
  private sectionSubscription: Subscription;
  /** The instruments whose fields are shown. */
  private readonly openInstruments = new Set<AbstractControl>();
  public readonly sections = [
    { id: 'system', label: 'System', icon: 'ph ph-gear' },
    { id: 'database', label: 'Database', icon: 'ph ph-database' },
    { id: 'instruments', label: 'Instruments', icon: 'ph ph-microscope' },
    { id: 'lisapi', label: 'LIS Connection', icon: 'ph ph-plug' },
    { id: 'forwarding', label: 'Result Forwarding', icon: 'ph ph-share-fat' },
    { id: 'backup', label: 'Backup & Restore', icon: 'ph ph-shield-check' },
    { id: 'troubleshoot', label: 'Troubleshooting', icon: 'ph ph-wrench' }
  ];

  // LIS API
  public lisInstrumentNames: string[] = [];
  public lisApiFetchStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle';
  public lisApiFetchError: string = '';
  public intelisConnectionState: IntelisConnectionState = { configured: false };
  public intelisBusy: boolean = false;
  public intelisError: string = '';
  public lisConnectionChoice: 'intelis' | 'other' | null = null;
  public logCleanupBusy: boolean = false;
  public logCleanupMessage: string = '';
  public storageUsage: { sqlite: StoreUsage; mysql: StoreUsage } | null = null;
  public storageBusy = false;
  public storageMessage = '';
  public compactionProgress: CompactionProgress | null = null;

  // Result forwarding. Its own form: it saves on its own button, without the
  // instrument reconnect the main settings save performs.
  public resultWebhookForm: FormGroup;
  public resultWebhookState: ResultWebhookState = {
    configured: false, enabled: false, url: '', authType: 'none', username: '', hasSecret: false
  };
  public resultWebhookPending: number | null = null;
  public resultWebhookBusy: boolean = false;
  public resultWebhookError: string = '';
  public resultWebhookMessage: string = '';

  // Backup & restore
  public backupConfig: SettingsBackupConfig = { ...DEFAULT_SETTINGS_BACKUP_CONFIG };
  public backupDirectory: string = '';
  public lastBackupAt: string = null;
  public backupCount: number = 0;
  public backupBusy: boolean = false;
  public backupMessage: string = '';
  public logsFolderMessage: string = '';
  public lastCheckedAt: string = null;
  public readonly backupIntervals: { value: SettingsBackupInterval; label: string }[] = [
    { value: 'daily', label: 'Check daily' },
    { value: 'weekly', label: 'Check weekly' },
    { value: 'monthly', label: 'Check monthly' }
  ];

  /**
   * Passphrase entry for encrypted export/import. Native dialogs cannot take
   * text input, so this drives a small in-app modal. The passphrase is held
   * only for the length of the operation and cleared afterwards.
   */
  public passphrasePrompt: {
    mode: 'export' | 'import';
    passphrase: string;
    confirmPassphrase: string;
    error: string;
    filePath?: string;
  } = null;

  public readonly minPassphraseLength = MIN_PASSPHRASE_LENGTH;

  get intelisResultsEnabled(): boolean {
    return !!getIntelisResultDeliveryLimits(this.intelisConnectionState.connection);
  }

  scopeLabel(scope: string): string {
    const labels: Record<string, string> = {
      'connection:read': 'Read connection details',
      'results:write': 'Send results',
      'telemetry:write': 'Send usage statistics'
    };
    return labels[scope] || scope.replace(/[:_-]+/g, ' ');
  }

  /** What the menu says beside a section. */
  sectionNote(id: string): string {
    const common = this.settingsForm.get('commonSettings');
    switch (id) {
      case 'system': return common.get('labID').value && common.get('labName').value ? '' : 'Not set up';
      case 'database': return common.get('mysqlHost').value ? '' : 'Not used';
      case 'instruments': return String(this.instrumentsSettings.length);
      case 'lisapi':
        return this.intelisConnectionState.configured || this.settingsForm.get('lisApiSettings.url').value ? '' : 'Not set up';
      case 'forwarding': return this.resultWebhookState.enabled ? '' : 'Off';
      default: return '';
    }
  }

  constructor(
    private readonly formBuilder: FormBuilder,
    private readonly electronService: ElectronService,
    private readonly router: Router,
    private readonly electronStoreService: ElectronStoreService,
    private readonly utilitiesService: UtilitiesService,
    private readonly connectionManagerService: ConnectionManagerService,
    private readonly databaseService: DatabaseService,
    private readonly lisApiService: LisApiService,
    private readonly intelisConnectionService: IntelisConnectionService,
    private readonly intelisResultSync: IntelisResultSyncService,
    private readonly resultWebhookService: ResultWebhookService,
    private readonly resultWebhookSync: ResultWebhookSyncService,
    private readonly rawDataProcessor: RawDataProcessorService,
    private readonly cdRef: ChangeDetectorRef,
    private readonly route: ActivatedRoute,
    private readonly snackBar: MatSnackBar
  ) {

    const commonSettingsStore = this.electronStoreService.get('commonConfig');
    const instrumentSettingsStore = (this.electronStoreService.get('instrumentsConfig') || [])
      .sort((a, b) => (Number.parseInt(a.displayorder, 10) || Number.MAX_SAFE_INTEGER) - (Number.parseInt(b.displayorder, 10) || Number.MAX_SAFE_INTEGER));
    const lisApiConfigStore = this.electronStoreService.get('lisApiConfig');
    this.appPath = this.electronStoreService.get('appPath');
    this.machineIps = this.getMachineIps();

    // Initialize the form with the existing settings
    this.settingsForm = this.formBuilder.group({
      commonSettings: this.formBuilder.group({
        labID: ['', Validators.required],
        labName: ['', Validators.required],
        mysqlHost: [''],
        mysqlPort: ['', [
          Validators.pattern('^[0-9]+$'),
          (control) => {
            const value = control.value;
            if (!value) return null; // Allow empty value since MySQL is optional
            const portNum = Number.parseInt(value, 10);
            return (Number.isNaN(portNum) || portNum < 1 || portNum > 65535) ? { pattern: true } : null;
          }
        ]],
        mysqlDb: [''],
        mysqlUser: [''],
        mysqlPassword: [''],
        interfaceAutoConnect: ['yes', Validators.required],
        dateFormat: [DEFAULT_DATE_DISPLAY_FORMAT],
        timeZone: [systemTimeZone(), [Validators.required, (control: AbstractControl) => isTimeZone(control.value) ? null : { timeZone: true }]]
      }),
      lisApiSettings: this.formBuilder.group({
        url: [''],
        authType: ['none'],
        credentials: this.formBuilder.group({
          token: [''],
          username: [''],
          password: [''],
          apiKey: ['']
        }),
        fetchInstruments: this.formBuilder.group({
          enabled: [false],
          endpoint: ['/api/instruments']
        })
      }),
      intelisConnection: this.formBuilder.group({
        baseUrl: [''],
        connectionCode: [''],
        displayName: ['']
      }),
      instrumentsSettings: this.formBuilder.array(
        instrumentSettingsStore.map(instrument => savedInstrumentFormGroup(this.formBuilder, instrument))
      )
    }, { validators: [this.uniqueInstrumentNameValidator(), this.uniqueIpPortValidator()] });

    this.resultWebhookForm = this.formBuilder.group({
      enabled: [false],
      url: [''],
      authType: ['none'],
      username: [''],
      secret: ['']
    });

    this.settingsForm.patchValue({
      commonSettings: commonSettingsStore
    });

    // The saved passwords are not in these settings. Their fields stay empty.
    if (lisApiConfigStore) {
      this.settingsForm.patchValue({ lisApiSettings: lisApiConfigStore });
      if (lisApiConfigStore.url) {
        this.lisConnectionChoice = 'other';
      }
    }

  }


  ngOnInit(): void {
    const [only, ...others] = this.instrumentsSettings.controls;
    if (only && others.length === 0) this.openInstruments.add(only);

    // A link can open a section, and one instrument in it: ?section=database
    this.sectionSubscription = this.route.queryParamMap.subscribe(params => {
      const section = params.get('section');
      if (this.sections.some(item => item.id === section)) this.setActiveSection(section);
      if (params.has('add') && this.instrumentsSettings.length === 0) this.addInstrument();
      const linked = this.instrumentsSettings.controls.find(item => item.get('analyzerMachineName').value === params.get('instrument'));
      if (linked) {
        this.openInstruments.add(linked);
        setTimeout(() => document.querySelector('.instrument-row[aria-expanded="true"]')?.scrollIntoView({ block: 'start' }));
      }
    });

    // Subscribe to instrument status
    this.instrumentsSubscription = this.connectionManagerService.getActiveInstruments()
      .subscribe(instruments => {
        this.availableInstruments = instruments;
      });

    // Subscribe to LIS instrument names
    this.lisSubscription = this.lisApiService.getInstrumentNames()
      .subscribe(names => {
        this.lisInstrumentNames = names;
      });

    this.intelisSubscription = this.intelisConnectionService.stateChanges()
      .subscribe(state => {
        this.intelisConnectionState = state;
        // An established managed connection is the clearest source of truth when
        // an older installation also retains an unused custom API configuration.
        if (state.configured) this.lisConnectionChoice = 'intelis';
        this.syncIntelisForm(state);
      });
    void this.intelisConnectionService.load().then(result => {
      if (!result.ok) this.intelisError = result.error?.message || 'Unable to load the InteLIS connection.';
    });
    void this.loadBackupStatus();
    void this.loadResultWebhook();
  }

  ngOnDestroy(): void {
    this.sectionSubscription?.unsubscribe();
    if (this.instrumentsSubscription) {
      this.instrumentsSubscription.unsubscribe();
    }
    if (this.lisSubscription) {
      this.lisSubscription.unsubscribe();
    }
    if (this.intelisSubscription) {
      this.intelisSubscription.unsubscribe();
    }
  }

  async connectToIntelis(): Promise<void> {
    const form = this.settingsForm.get('intelisConnection');
    const request = {
      baseUrl: (form.get('baseUrl').value || '').trim(),
      connectionCode: (form.get('connectionCode').value || '').trim(),
      displayName: (form.get('displayName').value || '').trim()
    };

    this.intelisBusy = true;
    this.intelisError = '';
    try {
      const result = await this.intelisConnectionService.connect(request);
      form.get('connectionCode').setValue('');
      if (!result.ok) {
        this.intelisError = result.error?.message || 'Unable to connect to InteLIS.';
        return;
      }
      if (result.data?.connection?.facility) {
        this.applyConnectedFacility(result.data);
      }
      if (result.data?.lastError) {
        this.intelisError = result.data.lastError.message;
      } else {
        this.intelisResultSync.wake();
      }
    } finally {
      this.intelisBusy = false;
    }
  }

  async refreshIntelisConnection(): Promise<void> {
    this.intelisBusy = true;
    this.intelisError = '';
    try {
      const result = await this.intelisConnectionService.refresh();
      if (result.data?.connection?.facility) {
        this.applyConnectedFacility(result.data);
      }
      if (!result.ok) {
        this.intelisError = result.error?.message || 'Unable to refresh the InteLIS connection.';
      } else {
        this.intelisResultSync.wake();
      }
    } finally {
      this.intelisBusy = false;
    }
  }

  async forgetIntelisConnection(): Promise<void> {
    const result = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type: 'warning',
      buttons: ['Cancel', 'Forget Connection'],
      defaultId: 0,
      title: 'Forget InteLIS Connection',
      message: 'Remove the InteLIS connection from this computer?',
      detail: 'To connect this computer again, you need a Reconnect Code from the page of your facility in InteLIS.'
    });
    if (result.response !== 1) return;

    const forgotten = await this.intelisConnectionService.forget();
    if (!forgotten.ok) {
      this.intelisError = forgotten.error?.message || 'Unable to forget the InteLIS connection.';
      return;
    }
    this.intelisError = '';
    this.settingsForm.get('intelisConnection.connectionCode').setValue('');
  }

  get resultWebhookPlainHttp(): boolean {
    return isPlainHttpToAnotherHost((this.resultWebhookForm.get('url').value || '').trim());
  }

  /** A blank secret keeps the saved one only for the same authentication type; the main process enforces this too. */
  get resultWebhookSecretSaved(): boolean {
    return this.resultWebhookState.hasSecret
      && this.resultWebhookState.authType === this.resultWebhookForm.get('authType').value;
  }

  get resultWebhookSecretLabel(): string {
    switch (this.resultWebhookForm.get('authType').value) {
      case 'bearer': return 'Bearer token';
      case 'basic': return 'Password';
      default: return 'API key';
    }
  }

  async loadResultWebhook(): Promise<void> {
    const result = await this.resultWebhookService.load();
    if (!result.ok) {
      this.resultWebhookError = result.error?.message || 'Unable to load result forwarding settings.';
      return;
    }
    this.applyResultWebhookState(result.data);
    await this.refreshResultWebhookPending();
  }

  async testResultWebhook(): Promise<void> {
    this.resultWebhookBusy = true;
    this.resultWebhookError = '';
    this.resultWebhookMessage = '';
    try {
      const result = await this.resultWebhookService.test(this.resultWebhookRequest());
      if (result.ok) {
        this.resultWebhookMessage = `The receiver accepted a test request (HTTP ${result.data?.httpStatus}). No results were sent.`;
      } else {
        this.resultWebhookError = result.error?.message || 'The test request failed.';
      }
    } finally {
      this.resultWebhookBusy = false;
    }
  }

  async saveResultWebhook(): Promise<void> {
    const request = this.resultWebhookRequest();
    this.resultWebhookBusy = true;
    this.resultWebhookError = '';
    this.resultWebhookMessage = '';
    try {
      // The main process decides whether this is the first save, and marks the
      // results already stored, from its own record rather than this form's.
      const result = await this.resultWebhookService.save(request);
      if (!result.ok) {
        this.resultWebhookError = result.error?.message || 'Unable to save result forwarding settings.';
        return;
      }
      this.applyResultWebhookState(result.data);
      this.resultWebhookMessage = result.data.enabled
        ? 'Saved. New results will be forwarded to this receiver.'
        : 'Saved. Forwarding is off; new results are kept and sent once it is turned back on.';
      this.resultWebhookSync.wake();
      await this.refreshResultWebhookPending();
    } catch (error) {
      this.resultWebhookError = `Unable to save result forwarding settings: ${error?.message ?? error}`;
    } finally {
      this.resultWebhookBusy = false;
    }
  }

  private resultWebhookRequest(): ResultWebhookSaveRequest {
    const value = this.resultWebhookForm.value;
    return {
      enabled: value.enabled === true,
      url: (value.url || '').trim(),
      authType: value.authType,
      username: (value.username || '').trim(),
      secret: value.secret || undefined
    };
  }

  private applyResultWebhookState(state: ResultWebhookState): void {
    this.resultWebhookState = state;
    this.resultWebhookForm.reset({
      enabled: state.enabled,
      url: state.url,
      authType: state.authType,
      username: state.username,
      secret: ''
    });
  }

  private async refreshResultWebhookPending(): Promise<void> {
    if (!this.resultWebhookState.activatedAt) {
      // Until the first save, the queue is this installation's whole history,
      // none of which will be sent.
      this.resultWebhookPending = null;
      return;
    }
    try {
      this.resultWebhookPending = await this.databaseService.countPendingResultWebhookResults();
    } catch {
      this.resultWebhookPending = null;
    }
  }

  get intelisMachineCount(): number {
    return (this.intelisConnectionState.connection?.instruments || [])
      .reduce((count, instrument) => count + (instrument.machines?.length || 0), 0);
  }

  get intelisConnectionCodeValid(): boolean {
    return isValidIntelisConnectionCode(
      this.settingsForm.get('intelisConnection.connectionCode')?.value || ''
    );
  }

  formatConnectionCode(event: Event): void {
    const input = event.target as HTMLInputElement;
    const formatted = formatIntelisConnectionCode(input.value);
    input.value = formatted;
    this.settingsForm.get('intelisConnection.connectionCode')?.setValue(formatted, { emitEvent: false });
  }

  private syncIntelisForm(state: IntelisConnectionState): void {
    if (!state.configured) return;
    this.settingsForm.get('intelisConnection').patchValue({
      baseUrl: state.baseUrl || '',
      displayName: state.installation?.displayName || ''
    }, { emitEvent: false });
  }

  private applyConnectedFacility(state: IntelisConnectionState): void {
    const facility = state.connection?.facility;
    if (!facility) return;

    const labID = facility.code || String(facility.id);
    this.settingsForm.get('commonSettings').patchValue({ labID, labName: facility.name });

    // The authenticated InteLIS profile is authoritative. Persist these two
    // neutral lab fields immediately so runtime connections use the correct lab
    // even if the operator leaves Settings without submitting unrelated changes.
    const current = this.electronStoreService.get('commonConfig') || {};
    this.electronStoreService.set('commonConfig', { ...current, labID, labName: facility.name });
  }

  /**
   * Asked before another page opens. A question in the page, not a system
   * dialog: a dialog would hold back the instruments while it is open.
   */
  canLeave(target: string): boolean {
    if (this.mayLeave || !this.settingsForm.dirty) return true;
    this.snackBar.open('Your changes are not saved.', 'Discard Changes', {
      duration: 10000, horizontalPosition: 'center', verticalPosition: 'top'
    }).onAction().subscribe(() => {
      this.mayLeave = true;
      void this.router.navigateByUrl(target);
    });
    return false;
  }

  cancel(): void {
    this.mayLeave = true;
    void this.router.navigate(['/console']);
  }

  setActiveSection(sectionId: string): void {
    this.activeSection = sectionId;
  }

  selectLisConnection(choice: 'intelis' | 'other'): void {
    this.lisConnectionChoice = choice;
  }

  showLisConnectionChoices(): void {
    this.lisConnectionChoice = null;
  }

  testLisApi(): void {
    this.lisApiFetchStatus = 'loading';
    this.lisApiFetchError = '';
    const config = this.settingsForm.get('lisApiSettings').value as LisApiConfig;
    this.lisApiService.testAndFetch(config).subscribe({
      next: (names) => {
        this.lisInstrumentNames = names;
        this.lisApiFetchStatus = 'success';
        this.cdRef.detectChanges();
      },
      error: (err) => {
        this.lisApiFetchError = err.message || 'Failed to fetch instruments';
        this.lisApiFetchStatus = 'error';
        this.cdRef.detectChanges();
      }
    });
  }

  filterInstrumentNames(value: string): string[] {
    if (!this.lisInstrumentNames.length) {
      return [];
    }
    const usedNames = new Set(
      this.instrumentsSettings.value
        .map(instrument => instrument.analyzerMachineName)
        .filter(name => name && name !== value)
    );
    const available = this.lisInstrumentNames.filter(name => !usedNames.has(name));
    if (!value) {
      return available;
    }
    const filterValue = value.toLowerCase();
    return available.filter(name =>
      name.toLowerCase().includes(filterValue)
    );
  }

  uniqueInstrumentNameValidator(): ValidatorFn {
    return (control: AbstractControl): { [key: string]: any } | null => {
      const instrumentsSettings = control.get('instrumentsSettings') as FormArray;
      const duplicateIndexes = this.findDuplicates(
        instrumentsSettings.value.map(instrument => instrument.analyzerMachineName)
      );
      duplicateIndexes.forEach(index => {
        instrumentsSettings.at(index).get('analyzerMachineName').setErrors({ 'duplicateInstrumentName': true });
      });
      return null;
    };
  }

  uniqueIpPortValidator(): ValidatorFn {
    return (control: AbstractControl): { [key: string]: any } | null => {
      const instrumentsSettings = control.get('instrumentsSettings') as FormArray;
      const duplicateIndexes = this.findDuplicates(
        instrumentsSettings.value.map(instrument => `${instrument.analyzerMachineHost}:${instrument.analyzerMachinePort}`)
      );
      duplicateIndexes.forEach(index => {
        instrumentsSettings.at(index).setErrors({ 'duplicateIpPort': true });
      });
      return null;
    };
  }

  findDuplicates(arr: string[]): number[] {
    const duplicates = [];
    const itemCounts = arr.reduce((acc, item, index) => {
      acc[item] = acc[item] ? [...acc[item], index] : [index];
      return acc;
    }, {});
    for (let key in itemCounts) {
      if (itemCounts[key].length > 1) {
        duplicates.push(...itemCounts[key]);
      }
    }
    return duplicates;
  }

  onConnectionModeChange(index: number, event: Event): void {
    const selectElement = event.target as HTMLSelectElement;
    const connectionMode = selectElement.value;
    if (connectionMode === 'tcpserver') {
      this.instrumentsSettings.at(index).get('analyzerMachineHost').setValue(this.machineIps[0]);
    }
  }

  onMachineTypeChange(index: number): void {
    applyRecommendedProtocol(this.instrumentsSettings.at(index) as FormGroup);
  }

  protocolWarning(index: number): string | null {
    const instrument = this.instrumentsSettings.at(index);
    return protocolMismatchWarning(instrument?.get('analyzerMachineType')?.value, instrument?.get('interfaceCommunicationProtocol')?.value);
  }

  // Getter for easy access to the instrumentsSettings FormArray
  get instrumentsSettings(): FormArray {
    return this.settingsForm.get('instrumentsSettings') as FormArray;
  }

  /** Each date format, labelled with today's date written that way. */
  public readonly dateFormatOptions = DATE_DISPLAY_FORMATS.map(format => ({ value: format, label: dateDisplayFormatLabel(format) }));

  /** Every time zone, with its offset from UTC today. */
  public readonly timeZoneOptions = listTimeZones().map(zone => ({ zone, offset: timeZoneOffsetLabel(zone) }));

  /** Time zones whose name or offset contains the typed text. Spaces match underscores. */
  filterTimeZones(value: string): { zone: string; offset: string }[] {
    const typed = String(value ?? '').trim().toLowerCase().replace(/\s+/g, '_');
    if (!typed) {
      return this.timeZoneOptions;
    }
    return this.timeZoneOptions.filter(option =>
      option.zone.toLowerCase().includes(typed) || option.offset.toLowerCase().includes(typed));
  }

  trackByIndex(index: number): number {
    return index;
  }

  resultRulesOf(instrumentIndex: number): ResultRule[] {
    return this.instrumentsSettings.at(instrumentIndex)?.get('resultRules')?.value ?? [];
  }

  private setResultRules(instrumentIndex: number, rules: ResultRule[]): void {
    const control = this.instrumentsSettings.at(instrumentIndex)?.get('resultRules');
    if (!control) return;
    control.setValue(rules);
    control.markAsDirty();
  }

  addResultRule(instrumentIndex: number): void {
    this.setResultRules(instrumentIndex, [
      ...this.resultRulesOf(instrumentIndex),
      { match: 'exact', value: '', replaceWith: '' }
    ]);
  }

  updateResultRule(instrumentIndex: number, ruleIndex: number, field: keyof ResultRule, value: string | boolean): void {
    this.setResultRules(instrumentIndex, this.resultRulesOf(instrumentIndex).map((rule, index) =>
      index === ruleIndex ? { ...rule, [field]: value } : rule
    ));
  }

  duplicateResultRule(instrumentIndex: number, ruleIndex: number): void {
    const rules = [...this.resultRulesOf(instrumentIndex)];
    rules.splice(ruleIndex + 1, 0, { ...rules[ruleIndex] });
    this.setResultRules(instrumentIndex, rules);
  }

  removeResultRule(instrumentIndex: number, ruleIndex: number): void {
    this.setResultRules(instrumentIndex, this.resultRulesOf(instrumentIndex).filter((_, index) => index !== ruleIndex));
  }

  /** Other instruments that have rules to copy. */
  ruleSourcesFor(instrumentIndex: number): { index: number; name: string; count: number }[] {
    return this.instrumentsSettings.controls
      .map((control, index) => ({
        index,
        name: control.get('analyzerMachineName')?.value || `Instrument ${index + 1}`,
        count: normalizeResultRules(control.get('resultRules')?.value).length
      }))
      .filter(source => source.index !== instrumentIndex && source.count > 0);
  }

  usesContains(index: number): boolean {
    return this.resultRulesOf(index).some(rule => rule.match === 'contains');
  }

  /** Appends another instrument's rules, skipping any this instrument already has. */
  copyResultRules(fromIndex: number, toIndex: number): void {
    const existing = this.resultRulesOf(toIndex);
    const key = (rule: ResultRule) => JSON.stringify([rule.match, rule.value, rule.replaceWith, rule.ignoreCase === true]);
    const seen = new Set(existing.map(key));
    const copies = normalizeResultRules(this.resultRulesOf(fromIndex))
      .filter(rule => !seen.has(key(rule)))
      .map(rule => ({ ...rule }));
    this.setResultRules(toIndex, [...existing, ...copies]);
  }



  public async repairDatabase(): Promise<void> {
    try {
      const result = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
        type: 'question',
        buttons: ['Cancel', 'Repair and Restart'],
        defaultId: 1,
        cancelId: 0,
        title: 'Repair Database',
        message: 'Repair the database and restart?',
        detail: 'The tool restarts and repairs the database on this computer and on MySQL. This takes a few seconds. Your results and settings are kept.'
      });

      if (result.response === 1) {
        await this.databaseService.performForceRerunMigrations();
      }
    } catch (error) {
      console.error('Error showing confirmation dialog:', error);
    }
  }

  public async openLogsFolder(): Promise<void> {
    try {
      const result = await this.electronService.ipcRenderer.invoke('open-logs-folder');
      this.logsFolderMessage = result?.status === 'error'
        ? `The logs folder could not be opened: ${result.message}`
        : '';
    } catch (error) {
      this.logsFolderMessage = 'The logs folder could not be opened.';
      console.error('Error opening the logs folder:', error);
    }
    this.cdRef.detectChanges();
  }

  public async reviewApplicationLogCleanup(): Promise<void> {
    if (this.logCleanupBusy) return;
    this.logCleanupBusy = true;
    this.logCleanupMessage = '';

    try {
      const preview = await this.databaseService.previewApplicationLogCleanup();
      const deletableRows = preview.local.deletableRows
        + (preview.mysql.available ? preview.mysql.deletableRows : 0);

      if (deletableRows === 0) {
        const mysqlNote = preview.mysql.available ? '' : ' The MySQL copy could not be checked.';
        this.logCleanupMessage = `There are no old logs to delete.${mysqlNote}`;
        return;
      }

      const mysqlDetail = preview.mysql.available
        ? preview.mysql.deletableRows
        : 0;
      const totalDeletableRows = preview.local.deletableRows + mysqlDetail;
      const unavailableNote = preview.mysql.available
        ? ''
        : '\n\nThe MySQL copy is unavailable and will not be changed.';
      const confirmation = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
        type: 'warning',
        buttons: ['Cancel', 'Delete Old Logs'],
        defaultId: 0,
        cancelId: 0,
        title: 'Confirm Log Cleanup',
        message: `Remove ${totalDeletableRows.toLocaleString()} old log entries?`,
        detail: `The logs of the last seven days of use are kept. Results, raw data and usage statistics are not deleted.${unavailableNote}\n\nYou cannot get the deleted logs back.`
      });
      if (confirmation?.response !== 1) return;

      const result = await this.databaseService.cleanupOldApplicationLogs();
      const mysqlResult = result.mysqlAvailable
        ? ` ${result.mysqlDeletedRows.toLocaleString()} MySQL log entries were also removed.`
        : ' The optional MySQL log copy was unavailable and was not changed.';
      this.logCleanupMessage = `${result.localDeletedRows.toLocaleString()} local log entries removed.${mysqlResult}`;
      await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
        type: 'info',
        buttons: ['OK'],
        defaultId: 0,
        title: 'Log Cleanup Complete',
        message: 'The old logs are deleted.',
        detail: this.logCleanupMessage
      });
    } catch (error) {
      this.logCleanupMessage = 'The tool could not delete all old logs.';
      await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
        type: 'error',
        buttons: ['OK'],
        defaultId: 0,
        title: 'Log Cleanup Failed',
        message: this.logCleanupMessage,
        detail: `No result or raw analyzer data was changed. Error: ${error?.message ?? error}`
      });
    } finally {
      this.logCleanupBusy = false;
      // The message is set after IPC replies, which resolve outside Angular's
      // zone, so it is not drawn until something else happens.
      this.cdRef.detectChanges();
    }
  }


  public async refreshStorageUsage(): Promise<void> {
    try {
      this.storageUsage = await this.databaseService.storageUsage();
    } catch (error) {
      this.storageMessage = `Storage use could not be read: ${error?.message ?? error}`;
    }
  }

  public formatBytes(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined) return '—';
    const units = ['bytes', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
  }

  /**
   * Links stored results to the transmission they came from, keeps on each
   * only its own records, and gives the freed space back to the
   * disk. Transmissions themselves are never changed or removed.
   */
  public async reviewStorageCompaction(): Promise<void> {
    if (this.storageBusy) return;
    this.storageBusy = true;
    this.storageMessage = '';

    try {
      await this.refreshStorageUsage();
      const usage = this.storageUsage;
      if (!usage) return;

      const stores: ('sqlite' | 'mysql')[] = usage.mysql.available ? ['sqlite', 'mysql'] : ['sqlite'];
      const unlinked = stores.reduce((total, store) => total + usage[store].results - usage[store].linkedResults, 0);
      const messages: string[] = [];
      if (unlinked > 0) {
        const reports = await this.compactStores(stores, unlinked);
        if (!reports) return;
        messages.push(...reports.map(report => this.describeCompaction(report)));
        if (reports.some(report => report.cancelled)) {
          this.storageMessage = messages.join(' ');
          return;
        }
      }
      // Space freed by earlier runs, the background one included, counts
      // too, so MySQL is rebuilt whether or not anything was left to link.
      if (stores.includes('mysql')) {
        this.storageMessage = 'Making the MySQL database smaller…';
        this.cdRef.detectChanges();
        await this.databaseService.reclaimMysqlSpace();
      }
      messages.push(await this.offerSqliteRewrite());
      await this.refreshStorageUsage();
      this.storageMessage = messages.filter(Boolean).join(' ');
    } catch (error) {
      this.storageMessage = `Compact Storage stopped: ${error?.message ?? error}. Your results and raw data are safe. You can start it again.`;
    } finally {
      this.compactionProgress = null;
      this.storageBusy = false;
      // Replies from the main process arrive outside Angular's zone, so the
      // card is redrawn here rather than whenever something else happens.
      this.cdRef.detectChanges();
    }
  }

  /** Links and trims every unlinked result, after asking. Null when the operator cancels. */
  private async compactStores(stores: ('sqlite' | 'mysql')[], unlinked: number): Promise<CompactionReport[] | null> {
    const mysqlNote = stores.includes('mysql') ? ' This changes the database on this computer and the MySQL database.' : '';
    const confirmation = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type: 'question',
      buttons: ['Cancel', 'Compact Storage'],
      defaultId: 1,
      cancelId: 0,
      title: 'Compact Storage',
      message: `Remove the extra copies of data from ${unlinked.toLocaleString()} results?`,
      detail:
        'The tool removes a copy only if the same data is also in Raw Data. ' +
        'It does not delete results or raw data. It does not send results to the LIS again.' +
        `${mysqlNote}\n\n` +
        'This can take several minutes. The tool still receives results during this time.'
    });
    if (confirmation?.response !== 1) return null;

    const reports: CompactionReport[] = [];
    // The background compaction waits until this run ends.
    await this.rawDataProcessor.holdingBackgroundCompaction(async () => {
      for (const store of stores) {
        const report = await this.rawDataProcessor.compactStorage(store, progress => {
          this.compactionProgress = progress;
          this.cdRef.detectChanges();
        });
        reports.push(report);
        if (report.cancelled) break;
        this.compactionProgress = null;
      }
    });
    return reports;
  }

  private describeCompaction(report: CompactionReport): string {
    const where = report.store === 'mysql' ? 'MySQL' : 'This computer';
    const skipped = report.skippedTransmissions
      ? ` ${report.skippedTransmissions.toLocaleString()} transmissions were not read because no instrument in Settings has their name.`
      : '';
    const stopped = report.cancelled ? ' Stopped before the end; run it again to continue.' : '';
    return `${where}: ${report.linkedResults.toLocaleString()} results linked, ${report.trimmedResults.toLocaleString()} ` +
      `cut to their own records.${skipped}${stopped}`;
  }

  /**
   * This computer's database is rewritten at a start, before any instrument
   * can connect, never while results may be arriving. Asks whether to
   * restart now or leave it to the next start.
   */
  private async offerSqliteRewrite(): Promise<string> {
    const freeBytes = await this.databaseService.sqliteFreeBytes();
    if (freeBytes < 1024 * 1024) {
      return 'The database on this computer is already small enough.';
    }
    const autoConnect = this.electronStoreService.get('commonConfig')?.interfaceAutoConnect === 'yes';
    const choice = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type: 'warning',
      buttons: ['At Next Start', 'Restart Now'],
      defaultId: 0,
      cancelId: 0,
      title: 'Restart to Finish',
      message: `Restart the tool now to free ${this.formatBytes(freeBytes)} on the disk?`,
      detail:
        'A restart disconnects all instruments. Wait until no instrument sends results. ' +
        (autoConnect
          ? 'The instruments connect again automatically after the restart.'
          : 'After the restart, connect the instruments again.') +
        '\n\nIf you choose At Next Start, the tool does this when it starts the next time.'
    });
    const restartNow = choice?.response === 1;
    await this.electronService.rewriteSqliteAtStart(restartNow);
    return restartNow
      ? 'The tool restarts now…'
      : `${this.formatBytes(freeBytes)} goes back to the disk the next time the tool starts.`;
  }

  /** Progress of the compaction the tool runs by itself after an upgrade. */
  public get backgroundCompaction$() {
    return this.rawDataProcessor.backgroundCompaction$;
  }

  public stopStorageCompaction(): void {
    this.rawDataProcessor.cancel();
  }

  createInstrumentFormGroup(): FormGroup {
    const instrumentId = uuidv4();
    return this.formBuilder.group({
      id: instrumentId,
      analyzerMachineType: ['', Validators.required],
      interfaceCommunicationProtocol: ['', Validators.required],
      analyzerMachineName: ['', Validators.required],
      analyzerMachineHost: ['', Validators.required],
      analyzerMachinePort: ['', [
        Validators.required,
        Validators.pattern('^[0-9]+$'),
        (control) => {
          const value = control.value;
          if (!value) return null;
          const portNum = Number.parseInt(value, 10);
          return (Number.isNaN(portNum) || portNum < 1 || portNum > 65535) ? { pattern: true } : null;
        }
      ]],
      interfaceConnectionMode: ['', Validators.required],
      displayorder: [''],
      controlNames: ['']
    });
  }

  getMachineIps(): string[] {
    const os = (window as any).require('os');
    const networkInterfaces = os.networkInterfaces();
    const ips = [];


    for (let interfaceName in networkInterfaces) {
      const iface = networkInterfaces[interfaceName];
      for (const alias of iface) {
        if (alias.family === 'IPv4' && !alias.internal) {
          ips.push(alias.address);
        }
      }
    }

    // Adding 127.0.0.1 as a default option
    ips.push('127.0.0.1');

    return ips;
  }


  addInstrument(): void {
    const newInstrument = this.formBuilder.group({
      analyzerMachineType: ['', Validators.required],
      interfaceCommunicationProtocol: ['', Validators.required],
      analyzerMachineName: ['', Validators.required],
      analyzerMachineHost: ['', Validators.required],
      analyzerMachinePort: ['', [
        Validators.required,
        Validators.pattern('^[0-9]+$'),
        (control) => {
          const value = control.value;
          if (!value) return null;
          const portNum = Number.parseInt(value, 10);
          return (Number.isNaN(portNum) || portNum < 1 || portNum > 65535) ? { pattern: true } : null;
        }
      ]],
      interfaceConnectionMode: ['', Validators.required],
      displayorder: [''],
      controlNames: [''],
      resultRules: [[]]
    });

    this.instrumentsSettings.push(newInstrument);
    this.openInstruments.add(newInstrument);
    this.instrumentsSettings.markAsDirty();
  }

  /** Takes effect when the settings are saved, so it can be undone here. */
  removeInstrument(index: number): void {
    const removed = this.instrumentsSettings.at(index);
    this.instrumentsSettings.removeAt(index);
    this.instrumentsSettings.markAsDirty();
    this.snackBar.open(`${removed.get('analyzerMachineName').value || 'The new instrument'} is removed when you press Save Settings.`, 'Undo', {
      duration: 10000, horizontalPosition: 'center', verticalPosition: 'top'
    }).onAction().subscribe(() => {
      this.instrumentsSettings.insert(index, removed);
      this.cdRef.detectChanges();
    });
  }

  /** An instrument with a field to correct is always open, so the message is seen. */
  isOpen(instrument: AbstractControl): boolean {
    return instrument.invalid || this.openInstruments.has(instrument);
  }

  toggleInstrument(instrument: AbstractControl): void {
    if (!this.openInstruments.delete(instrument)) this.openInstruments.add(instrument);
  }

  /** The state of the saved connection. An instrument that is not saved yet has none. */
  instrumentTone(instrument: AbstractControl): string {
    const name = instrument.get('analyzerMachineName').value;
    const saved = this.availableInstruments.find(item => item.connectionParams.instrumentId === name);
    return saved ? connectionTone(this.connectionManagerService.connectionState(saved)) : '';
  }

  instrumentSummary(instrument: AbstractControl): string {
    const { analyzerMachineType, interfaceCommunicationProtocol, interfaceConnectionMode, analyzerMachineHost, analyzerMachinePort } = instrument.value;
    const address = analyzerMachineHost && analyzerMachinePort ? `${analyzerMachineHost}:${analyzerMachinePort}` : '';
    const mode = { tcpserver: 'TCP Server', tcpclient: 'TCP Client' }[interfaceConnectionMode as string] ?? '';
    return [analyzerTypeLabel(analyzerMachineType), protocolLabel(interfaceCommunicationProtocol), mode, address].filter(Boolean).join(' · ');
  }

  /**
   * The addresses a server can listen at. The saved one stays in the list when
   * this computer does not have it now, such as with an unplugged cable.
   * Without it the field looks empty.
   */
  addressesFor(instrument: AbstractControl): string[] {
    const saved = instrument.get('analyzerMachineHost').value;
    return !saved || this.machineIps.includes(saved) ? this.machineIps : [...this.machineIps, saved];
  }

  addressHelp(instrument: AbstractControl): string {
    const address: string = instrument.get('analyzerMachineHost').value;
    if (instrument.get('interfaceConnectionMode').value !== 'tcpserver') return 'The IP address of the instrument.';
    if (address === '0.0.0.0') return 'The tool uses every IP address of this computer. Enter one of them on the instrument.';
    if (address?.startsWith('127.')) return 'An instrument on the network cannot connect to this address.';
    return 'Enter this address and port on the instrument.';
  }

  /** 0.0.0.0 means every address, so it is never missing. */
  isMissingAddress(instrument: AbstractControl): boolean {
    const saved = instrument.get('analyzerMachineHost').value;
    return !!saved && saved !== '0.0.0.0' && !saved.startsWith('127.') && !this.machineIps.includes(saved);
  }

  /**
   * Ends all work on the old database before the new one is used. What an
   * instrument has sent is stored first: loading again would lose it.
   */
  private async loadAgainForNewDatabase(): Promise<void> {
    await this.connectionManagerService.waitForSaves();
    window.location.hash = '#/console';
    window.location.reload();
  }

  updateSettings(): void {
    if (this.settingsForm.valid) {
      // From here an Undo of a removed instrument would change only the page
      this.snackBar.dismiss();
      // Store the form values before disconnecting instruments
      const updatedSettings = structuredClone(this.settingsForm.value);

      // Ensure all required keys exist in each instrument setting
      updatedSettings.instrumentsSettings = updatedSettings.instrumentsSettings.map(instrument => {
        return instrumentForSave(instrument);
      });

      // Show save in progress notification
      const savingNotification = document.createElement('div');
      savingNotification.textContent = 'Saving settings...';
      savingNotification.style.position = 'fixed';
      savingNotification.style.top = '20px';
      savingNotification.style.left = '50%';
      savingNotification.style.transform = 'translateX(-50%)';
      savingNotification.style.padding = '8px 16px';
      savingNotification.style.backgroundColor = 'rgba(0,0,0,0.7)';
      savingNotification.style.color = 'white';
      savingNotification.style.borderRadius = '4px';
      savingNotification.style.zIndex = '1000';
      document.body.appendChild(savingNotification);

      // First, disconnect all instruments if settings are being updated
      // This ensures clean connection state when settings change
      const activeInstruments = Array.from(this.availableInstruments);
      const connectedInstruments = activeInstruments.filter(instrument => instrument.isConnected);
      const disconnectPromises = connectedInstruments
        .map(instrument => {
          return new Promise<void>(resolve => {
            this.connectionManagerService.disconnect(instrument);
            // Resolve after a short delay to ensure disconnect has time to process
            setTimeout(() => resolve(), 100);
          });
        });

      // Wait for all disconnections to complete
      Promise.all(disconnectPromises).then(() => {
        // The LIS login first: if it cannot be saved, the MySQL settings stay as
        // they are, and results do not go on to a database that was replaced.
        this.electronStoreService.set('lisApiConfig', updatedSettings.lisApiSettings);
        this.electronStoreService.set('commonConfig', updatedSettings.commonSettings);
        this.electronStoreService.set('instrumentsConfig', updatedSettings.instrumentsSettings);

        // Remove the saving notification
        savingNotification.remove();

        // Show success notification
        const savedNotice = new window.Notification('Success', {
          body: 'Updated Interface Tool settings'
        });
        savedNotice.onclick = () => savedNotice.close();

        // IMPORTANT: Set a flag in localStorage to indicate we're returning from settings
        localStorage.setItem('returnFromSettings', 'true');

        // IMPORTANT: Also set a session storage key as a backup (sometimes localStorage survives refreshes)
        sessionStorage.setItem('returnFromSettings', 'true');

        // Set a global variable as a backup (window level)
        (window as any).returnFromSettings = true;

        // Navigate back to console after a brief delay to allow settings to take effect
        setTimeout(async () => {
          // A failed question must not leave the page on the old database
          if (await this.electronService.isMysqlOutdated().catch(() => true)) {
            await this.loadAgainForNewDatabase();
            return;
          }
          this.mayLeave = true;
          this.router.navigate(['/console'], {
            state: { returnFromSettings: true }
          });
        }, 500);
      }).catch(async error => {
        savingNotification.remove();
        console.error('Could not save settings:', error);
        // The MySQL settings can be saved although a later part is not
        if (await this.electronService.isMysqlOutdated().catch(() => true)) {
          const notice = new window.Notification('Not all settings are saved', { body: 'Open Settings, check them, and save again.' });
          notice.onclick = () => notice.close();
          await this.loadAgainForNewDatabase();
          return;
        }
        connectedInstruments.forEach(instrument => this.connectionManagerService.reconnect(instrument));
        this.snackBar.open('The settings are not saved. Try again. If this happens again, restart the computer or contact support.', 'OK');
      });
    } else {
      console.error('Unable to update settings.');

      // Show validation errors
      const controlsWithErrors = this.findInvalidControls(this.settingsForm);
      console.log('Fields with validation errors:', controlsWithErrors);

      this.markInvalidControlsAsTouched(this.settingsForm);
      this.setActiveSection(this.sectionToCorrect());

      // Show error notification
      const errorNotification = document.createElement('div');
      errorNotification.textContent = 'Some fields are not correct. Look for the red text.';
      errorNotification.style.position = 'fixed';
      errorNotification.style.top = '20px';
      errorNotification.style.left = '50%';
      errorNotification.style.transform = 'translateX(-50%)';
      errorNotification.style.padding = '8px 16px';
      errorNotification.style.backgroundColor = 'rgba(220,53,69,0.9)';
      errorNotification.style.color = 'white';
      errorNotification.style.borderRadius = '4px';
      errorNotification.style.zIndex = '1000';
      document.body.appendChild(errorNotification);

      setTimeout(() => {
        errorNotification.remove();
      }, 5000);
    }
  }

  private sectionToCorrect(): string {
    if (this.instrumentsSettings.invalid) return 'instruments';
    if (this.settingsForm.get('lisApiSettings').invalid) return 'lisapi';
    const system = ['labID', 'labName', 'interfaceAutoConnect', 'timeZone'];
    return system.some(name => this.settingsForm.get(`commonSettings.${name}`).invalid) ? 'system' : 'database';
  }

  // Helper method to find invalid controls
  findInvalidControls(formGroup: FormGroup | FormArray): string[] {
    const invalid = [];
    const controls = formGroup.controls;

    for (const name in controls) {
      if (controls[name].invalid) {
        if (controls[name] instanceof FormGroup || controls[name] instanceof FormArray) {
          const childInvalid = this.findInvalidControls(controls[name] as FormGroup | FormArray);
          if (childInvalid.length > 0) {
            invalid.push(`${name} (${childInvalid.join(', ')})`);
          }
        } else {
          invalid.push(name);
        }
      }
    }

    return invalid;
  }

  // Helper method to mark all controls as touched to show validation errors
  markInvalidControlsAsTouched(formGroup: FormGroup | FormArray) {
    Object.keys(formGroup.controls).forEach(key => {
      const control = formGroup.get(key);

      if (control instanceof FormGroup || control instanceof FormArray) {
        this.markInvalidControlsAsTouched(control);
      } else if (control.invalid) {
        control.markAsTouched();
      }
    });
  }

  checkMysqlConnection() {
    const commonSettings = this.settingsForm.get('commonSettings').value;
    const mysqlParams = {
      host: commonSettings.mysqlHost,
      user: commonSettings.mysqlUser,
      password: commonSettings.mysqlPassword,
      port: commonSettings.mysqlPort
    };

    this.utilitiesService.checkMysqlConnection(
      mysqlParams,
      () => {
        this.electronService.openDialog('showMessageBox', {
          type: 'info',
          message: 'The connection to MySQL works. Press Save Settings to keep these settings.'
        });
      },
      (err: { message?: string }) => {
        this.electronService.openDialog('showMessageBox', {
          type: 'error',
          message: `Cannot connect to MySQL at ${commonSettings.mysqlHost}.`,
          detail: `${err?.message ?? err}\n\nPlease check if all the database connection settings are correct and MySQL server is running.`
        });
      }
    );
  }
  cleanPortNumber(event: any, index: any): void {
    const input = event.target;
    const originalValue = input.value;

    // Remove non-numeric characters
    const numericValue = originalValue.replaceAll(/\D/g, '');

    // If the value changed (non-numeric characters were found)
    if (originalValue !== numericValue) {
      // Get current cursor position
      const start = input.selectionStart;

      // Update the form control value based on whether this is an instrument port or MySQL port
      if (index === 'mysqlPort') {
        this.settingsForm.get('commonSettings.mysqlPort').setValue(numericValue);
      } else {
        this.instrumentsSettings.at(index).get('analyzerMachinePort').setValue(numericValue);
      }

      // After Angular updates the DOM, restore cursor position
      setTimeout(() => {
        // Adjust cursor position based on how many characters were removed
        const newPosition = Math.max(0, start - (originalValue.length - numericValue.length));
        input.setSelectionRange(newPosition, newPosition);
      }, 0);
    }

    // Validate range (1-65535)
    if (numericValue) {
      const portNum = Number.parseInt(numericValue, 10);
      if (portNum < 1 || portNum > 65535) {
        if (index === 'mysqlPort') {
          this.settingsForm.get('commonSettings.mysqlPort').setErrors({ pattern: true });
        } else {
          this.instrumentsSettings.at(index).get('analyzerMachinePort').setErrors({ pattern: true });
        }
      }
    }
  }

  // Add to your SettingsComponent class
  copyToClipboard(text: string): void {
    navigator.clipboard.writeText(text)
      .then(() => {
        // Optional: show a small notification that copying was successful
        const notification = document.createElement('div');
        notification.textContent = 'Copied to clipboard!';
        notification.style.position = 'fixed';
        notification.style.bottom = '20px';
        notification.style.left = '50%';
        notification.style.transform = 'translateX(-50%)';
        notification.style.padding = '8px 16px';
        notification.style.backgroundColor = 'rgba(0,0,0,0.7)';
        notification.style.color = 'white';
        notification.style.borderRadius = '4px';
        notification.style.zIndex = '1000';

        document.body.appendChild(notification);

        setTimeout(() => {
          notification.remove();
        }, 2000);
      })
      .catch(err => {
        console.error('Could not copy text: ', err);
      });
  }

  /** Text inside an empty password field: whether a saved one stays in use. */
  passwordHint(secret: keyof SavedSecrets, whenNotSaved = ''): string {
    if (!this.electronStoreService.get('savedSecrets')?.[secret]) return whenNotSaved;
    let sameTarget: boolean;
    if (secret === 'mysqlPassword') {
      sameTarget = sameMysqlLogin(this.electronStoreService.get('commonConfig'), this.settingsForm.get('commonSettings').value);
    } else {
      const saved = this.electronStoreService.get('lisApiConfig');
      const entered = this.settingsForm.get('lisApiSettings').value;
      sameTarget = sameServer(saved?.url, entered.url)
        && (secret !== 'lisPassword' || (saved.credentials?.username ?? '') === (entered.credentials.username ?? ''));
    }
    return sameTarget ? 'Saved. Leave blank to keep it.' : 'The server or user changed. Enter it again.';
  }

  // Password visibility toggle
  togglePasswordVisibility(): void {
    const passwordField = document.querySelector('[name=mysqlPassword]') as HTMLInputElement;
    if (passwordField) {
      passwordField.type = passwordField.type === 'password' ? 'text' : 'password';
    }
  }

  /**
   * Two kinds of export. The plain one is the long-standing behaviour and
   * omits credentials; the full one includes them and is therefore only ever
   * written encrypted under a passphrase the user supplies.
   */
  async exportSettings(): Promise<void> {
    const choice = await this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type: 'question',
      buttons: ['Cancel', 'Settings Only', 'Settings and Credentials'],
      defaultId: 1,
      cancelId: 0,
      title: 'Export Settings',
      message: 'What should the exported file contain?',
      detail:
        'Settings Only — instruments, database host and LIS configuration. Passwords are left out, so they must be re-entered after restoring. The file is plain JSON.\n\n'
        + 'Settings and Credentials — everything above plus the database password and LIS credentials. The file is encrypted with a passphrase you choose and cannot be restored without it.\n\n'
        + 'Neither option includes this installation\'s identity, so a restored copy registers as a separate installation.'
    });

    if (choice?.response === 1) {
      const response = await this.electronStoreService.exportSettings({ includeCredentials: false });
      await this.reportExportResult(response);
      return;
    }

    if (choice?.response === 2) {
      this.passphrasePrompt = { mode: 'export', passphrase: '', confirmPassphrase: '', error: '' };
    }
  }

  /**
   * Reads the chosen file's envelope first, so the passphrase is only asked
   * for when the file actually needs one.
   */
  async importSettings(): Promise<void> {
    const inspected = await this.electronService.ipcRenderer.invoke('inspect-settings-file');

    if (inspected?.status === 'cancelled') return;

    if (inspected?.status !== 'success') {
      await this.showBackupDialog('error', 'Import Failed', 'This file is not a settings file of this tool.', inspected?.message);
      return;
    }

    if (inspected.encrypted) {
      this.passphrasePrompt = {
        mode: 'import',
        passphrase: '',
        confirmPassphrase: '',
        error: '',
        filePath: inspected.filePath
      };
      return;
    }

    await this.applyImport({ filePath: inspected.filePath });
  }

  async submitPassphrase(): Promise<void> {
    const prompt = this.passphrasePrompt;
    if (!prompt) return;

    if (prompt.passphrase.length < this.minPassphraseLength) {
      prompt.error = `Use at least ${this.minPassphraseLength} characters.`;
      return;
    }

    if (prompt.mode === 'export' && prompt.passphrase !== prompt.confirmPassphrase) {
      prompt.error = 'The two passphrases do not match.';
      return;
    }

    prompt.error = '';
    this.backupBusy = true;

    try {
      if (prompt.mode === 'export') {
        const response = await this.electronStoreService.exportSettings({
          includeCredentials: true,
          passphrase: prompt.passphrase
        });
        this.passphrasePrompt = null;
        await this.reportExportResult(response);
        return;
      }

      const response = await this.applyImport({
        filePath: prompt.filePath,
        passphrase: prompt.passphrase
      });

      // A wrong passphrase keeps the modal open so it can be retried without
      // picking the file again.
      if (response?.status === 'error') {
        prompt.error = response.message;
        return;
      }
      this.passphrasePrompt = null;
    } finally {
      this.backupBusy = false;
    }
  }

  cancelPassphrasePrompt(): void {
    this.passphrasePrompt = null;
  }

  private async applyImport(options: { filePath: string; passphrase?: string }): Promise<any> {
    const response = await this.electronService.ipcRenderer.invoke('import-settings', options);

    if (response?.status === 'success') {
      await this.showBackupDialog('info', 'Import Complete', 'Settings were imported.', response.message);
      // Reload so every service picks the new settings up from the store.
      window.location.reload();
    } else if (response?.status === 'error') {
      // Reported by the caller when a retry is possible; shown here otherwise.
      if (!options.passphrase) {
        await this.showBackupDialog('error', 'Import Failed', 'Settings could not be imported.', response.message);
      }
    }

    return response;
  }

  private async reportExportResult(response: any): Promise<void> {
    if (!response || response.status === 'cancelled') return;

    await this.showBackupDialog(
      response.status === 'success' ? 'info' : 'error',
      response.status === 'success' ? 'Export Complete' : 'Export Failed',
      response.status === 'success' ? 'The settings file was written.' : 'The settings file could not be written.',
      response.message
    );
  }

  private showBackupDialog(type: string, title: string, message: string, detail?: string): Promise<any> {
    return this.electronService.ipcRenderer.invoke('show-confirm-dialog', {
      type,
      buttons: ['OK'],
      defaultId: 0,
      title,
      message,
      detail: detail ?? ''
    });
  }

  async loadBackupStatus(): Promise<void> {
    try {
      const status = await this.electronService.ipcRenderer.invoke('get-backup-config');
      this.backupConfig = status.config;
      this.backupDirectory = status.directory;
      this.lastBackupAt = status.lastBackupAt;
      this.lastCheckedAt = status.lastCheckedAt;
      this.backupCount = status.backupCount;
    } catch (error) {
      console.error('Could not read the backup configuration:', error);
    }
  }

  async updateBackupConfig(patch: Partial<SettingsBackupConfig>): Promise<void> {
    this.backupBusy = true;
    try {
      const response = await this.electronService.ipcRenderer.invoke('set-backup-config', patch);
      if (response?.config) this.backupConfig = response.config;
      await this.loadBackupStatus();
    } finally {
      this.backupBusy = false;
    }
  }

  onBackupEnabledChange(enabled: boolean): void {
    void this.updateBackupConfig({ enabled });
  }

  onBackupIntervalChange(interval: SettingsBackupInterval): void {
    void this.updateBackupConfig({ interval });
  }

  onBackupRetentionChange(retention: string | number): void {
    void this.updateBackupConfig({ retention: Number(retention) });
  }

  async runBackupNow(): Promise<void> {
    if (this.backupBusy) return;
    this.backupBusy = true;
    this.backupMessage = '';
    try {
      const response = await this.electronService.ipcRenderer.invoke('run-backup-now');
      if (response?.status !== 'success') {
        this.backupMessage = 'The backup could not be written.';
      } else {
        this.backupMessage = response.written
          ? 'Backup written.'
          : 'Settings are unchanged since the last backup, so nothing new was written.';
      }
      await this.loadBackupStatus();
    } finally {
      this.backupBusy = false;
    }
  }

  openBackupFolder(): void {
    void this.electronService.ipcRenderer.invoke('open-backup-folder');
  }

}
