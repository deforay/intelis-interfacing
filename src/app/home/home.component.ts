import { AfterViewInit, Component, ChangeDetectionStrategy, ElementRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ElectronStoreService } from '../services/electron-store.service';

@Component({
  standalone: false,
  selector: 'app-home',
  templateUrl: './home.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./home.component.scss']
})
export class HomeComponent implements AfterViewInit {
  @ViewChild('loginField') loginField: ElementRef<HTMLInputElement>;
  /** The last try to sign in was refused. */
  public wrong = false;
  public settings: any = {};
  public appVersion: string = null;
  public user: { login: string; password: string } = {
    login: '',
    password: ''
  };
  constructor(private readonly router: Router, private readonly store: ElectronStoreService) {
    this.settings = this.store.get('commonConfig');
    this.appVersion = this.store.get('appVersion');

    if (this.settings?.interfaceAutoConnect === 'yes') {
      this.store.set('loggedin', true);
      this.router.navigate(['/console']);
    }
  }

  ngAfterViewInit(): void {
    this.loginField.nativeElement.focus();
  }

  public doLogin() {
    this.wrong = this.user.login !== 'admin' || this.user.password !== 'admin';
    if (this.wrong) return;

    this.store.set('loggedin', true);
    this.router.navigate([this.settings === undefined ? '/settings' : '/console']);
  }

}
