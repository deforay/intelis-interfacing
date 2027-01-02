import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Inject, OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DatabaseService, StoredTransmission } from '../../services/database.service';
import { resultStatusDisplay } from '../../../../shared/result-status';
import { LIMS_SYNC_STATUS } from '../../constants/domain.constants';
import { transmissionSha256 } from '../../services/transmission-fingerprint';

/**
 * The records a result was read from, beside the whole transmission as it
 * arrived, so a result that looks wrong can be checked against what the
 * analyzer actually sent.
 */
@Component({
  standalone: false,
  selector: 'app-transmission-dialog',
  templateUrl: './transmission-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./transmission-dialog.component.scss']
})
export class TransmissionDialogComponent implements OnInit {
  public transmission: StoredTransmission | null = null;
  /** The records this result was read from. Undefined while they load. */
  public rawText: string | null | undefined;
  public rawTextFailed = false;
  /** Every saved result of the same sample and test, with the newest first. */
  public sameTest: any[] = [];
  public loading = false;
  public lookupFailed = false;
  /** 'match', 'mismatch', or 'none' when no fingerprint was stored */
  public fingerprint: 'match' | 'mismatch' | 'none' = 'none';

  constructor(
    @Inject(MAT_DIALOG_DATA) public readonly result: any,
    private readonly dialogRef: MatDialogRef<TransmissionDialogComponent>,
    private readonly databaseService: DatabaseService,
    private readonly cdRef: ChangeDetectorRef
  ) { }

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadSameTest(), this.loadRawText(), this.loadTransmission()]);
  }

  status(row: any): string {
    return resultStatusDisplay(row).label;
  }

  synced(row: any): string {
    const status = Number(row.lims_sync_status);
    if (status === LIMS_SYNC_STATUS.SYNCED) return 'Yes';
    return status === LIMS_SYNC_STATUS.PENDING ? 'Not yet' : 'Could not sync';
  }

  private async loadSameTest(): Promise<void> {
    try {
      this.sameTest = await this.databaseService.resultsOfSameTest(this.result);
      this.cdRef.detectChanges();
    } catch (error) {
      console.error('Could not read the other results of the sample:', error);
    }
  }

  private async loadRawText(): Promise<void> {
    try {
      this.rawText = await this.databaseService.findResultRawText(this.result.id);
    } catch (error) {
      console.error('Could not read the records of the result:', error);
      this.rawTextFailed = true;
    } finally {
      this.cdRef.detectChanges();
    }
  }

  private async loadTransmission(): Promise<void> {
    if (!this.result?.transmission_id) {
      return;
    }
    this.loading = true;
    try {
      this.transmission = await this.databaseService.findTransmission(this.result.transmission_id);
      if (this.transmission?.sha256) {
        this.fingerprint = transmissionSha256(this.transmission.data) === this.transmission.sha256 ? 'match' : 'mismatch';
      }
    } catch (error) {
      console.error('Could not read the stored transmission:', error);
      this.lookupFailed = true;
    } finally {
      this.loading = false;
      this.cdRef.detectChanges();
    }
  }

  close(): void {
    this.dialogRef.close();
  }
}
