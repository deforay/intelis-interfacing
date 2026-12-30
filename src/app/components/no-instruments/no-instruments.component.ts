import { ChangeDetectionStrategy, Component } from '@angular/core';

/** What the console and Settings show before the first instrument is added. The button goes inside. */
@Component({
  standalone: false,
  selector: 'app-no-instruments',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <i class="ph ph-microscope" aria-hidden="true"></i>
    <h1>No Instruments Added</h1>
    <ol>
      <li><strong>Add the instrument</strong><span>Enter its type, IP address and port.</span></li>
      <li><strong>Connect it</strong><span>On the instrument, turn on the LIS (host) connection.</span></li>
      <li><strong>Receive results</strong><span>The tool saves each result that the instrument sends.</span></li>
    </ol>
    <ng-content></ng-content>`,
  styleUrls: ['./no-instruments.component.scss']
})
export class NoInstrumentsComponent { }
