import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, ViewChild
} from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { LogEntry } from '../../services/log-display.service';
import { LogBufferService, LogLevelFilter, LogView } from '../../services/log-buffer.service';
import { WindowStateService } from '../../services/window-state.service';

/**
 * Shows one log as it is written, newest line at the bottom. It follows new
 * lines until the operator scrolls up to read.
 */
@Component({
  standalone: false,
  selector: 'app-log-panel',
  templateUrl: './log-panel.component.html',
  styleUrls: ['./log-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LogPanelComponent implements OnInit, OnChanges, OnDestroy {
  // WHY: a busy analyzer writes several lines per frame. Drawing each one
  // would run hundreds of page updates a second. A timer, not an animation
  // frame, so the log also keeps up while another window covers this one.
  private static readonly RENDER_INTERVAL_MS = 100;

  @Input() heading = '';
  @Input() logId = '';
  /** What an empty log says about the next line. */
  @Input() nextLine = 'New lines show here.';
  @ViewChild('lines', { static: true }) lines: ElementRef<HTMLElement>;

  /**
   * How many of the latest lines are drawn while the log is live. Each new line
   * costs more with every line on the page, and only about 25 can be seen.
   */
  private static readonly LIVE_LINES = 250;
  readonly levels = LogBufferService.LEVELS;
  following = true;
  private cleared = false;
  private subscription: Subscription | null = null;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly logBuffer: LogBufferService,
    private readonly snackBar: MatSnackBar,
    private readonly cdRef: ChangeDetectorRef,
    private readonly windowState: WindowStateService
  ) { }

  ngOnInit(): void {
    this.subscription = this.logBuffer.changes$.pipe(
      filter(id => id === this.logId),
      this.windowState.whenShown()
    ).subscribe(() => {
      if (this.renderTimer) return;
      this.renderTimer = setTimeout(() => {
        this.renderTimer = null;
        this.render();
      }, LogPanelComponent.RENDER_INTERVAL_MS);
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The state of the connection can change the text while a line is read
    if (!changes['logId']) return;
    this.cleared = false;
    this.jumpToLatest();
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    if (this.renderTimer) clearTimeout(this.renderTimer);
  }

  /** Why no line shows. Text and one icon only, so an empty log costs nothing. */
  get empty(): { icon: string; title: string; text: string } {
    if (this.view.logs.length > 0) {
      return { icon: 'ph-magnifying-glass', title: 'No lines found', text: 'No line fits this search or filter.' };
    }
    return this.cleared
      ? { icon: 'ph-eraser', title: 'The screen is cleared', text: 'New lines show here. The log files are not changed.' }
      : { icon: 'ph-terminal-window', title: 'No messages yet', text: this.nextLine };
  }

  showAll(): void {
    this.logBuffer.setFilter(this.logId, { searchText: '', level: LogBufferService.LEVELS[0].value });
    this.jumpToLatest();
  }

  get view(): LogView {
    return this.logBuffer.view(this.logId);
  }

  /** Every line, once the user reads further up. */
  get drawn(): LogEntry[] {
    return this.following ? this.view.shown.slice(0, LogPanelComponent.LIVE_LINES) : this.view.shown;
  }

  trackLine(_index: number, entry: LogEntry): LogEntry {
    return entry;
  }

  setSearch(searchText: string): void {
    this.logBuffer.setFilter(this.logId, { searchText });
    this.jumpToLatest();
  }

  setLevel(level: LogLevelFilter): void {
    this.logBuffer.setFilter(this.logId, { level });
    this.jumpToLatest();
  }

  // The list runs from the bottom up, so its latest line is at position 0 and
  // a position further up is negative.
  onScroll(): void {
    const following = this.lines.nativeElement.scrollTop > -8;
    if (following !== this.following) {
      this.following = following;
      this.cdRef.detectChanges();
    }
  }

  jumpToLatest(): void {
    this.following = true;
    if (this.lines) this.lines.nativeElement.scrollTop = 0;
  }

  copy(): void {
    navigator.clipboard.writeText(this.logBuffer.text(this.logId)).then(
      () => this.say('Logs copied to clipboard'),
      error => {
        console.error('Could not copy the logs:', error);
        this.say('Could not copy the logs');
      }
    );
  }

  /** Empties this view. The log files and the stored log are unchanged. */
  clearView(): void {
    this.logBuffer.clear(this.logId);
    this.cleared = true;
  }

  private render(): void {
    const element = this.lines.nativeElement;
    const fromTop = element.scrollHeight + element.scrollTop;
    this.cdRef.detectChanges();
    if (!this.following) {
      // Keeps the lines being read in place while new ones arrive below
      element.scrollTop = fromTop - element.scrollHeight;
    }
  }

  private say(message: string): void {
    this.snackBar.open(message, undefined, { duration: 3000, horizontalPosition: 'end', verticalPosition: 'bottom' });
  }
}
