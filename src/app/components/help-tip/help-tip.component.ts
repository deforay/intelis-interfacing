import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/** An explanation that does not take space on the page. It opens with the mouse, a click or the keyboard. */
@Component({
  standalone: false,
  selector: 'app-help-tip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" aria-label="Help" [matTooltip]="text" matTooltipClass="help-tip-text"
      #tip="matTooltip" (click)="tip.show()">
      <i class="ph ph-info" aria-hidden="true"></i>
    </button>`,
  styles: [`
    button {
      padding: 0 0.3rem;
      border: 0;
      background: none;
      color: var(--ink-soft);
      font-size: 1rem;
      line-height: 1;
      vertical-align: middle;
      cursor: help;
    }
    button:hover, button:focus-visible { color: var(--action); }
  `]
})
export class HelpTipComponent {
  @Input({ required: true }) text: string;
}
