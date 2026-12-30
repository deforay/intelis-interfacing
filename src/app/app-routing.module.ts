import { NgModule } from '@angular/core';
import { ActivatedRouteSnapshot, Routes, RouterModule, RouterStateSnapshot } from '@angular/router';
import { PageNotFoundComponent } from './shared/components';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { HomeRoutingModule } from './home/home-routing.module';
import { ConsoleComponent } from './components/console/console.component';
import { ResultsComponent } from './components/results/results.component';
import { RawDataComponent } from './components/raw-data/raw-data.component';
import { SettingsComponent } from './components/settings/settings.component';

const routes: Routes = [
  {
    path: '',
    redirectTo: 'home',
    pathMatch: 'full'
  },
  {
    path: 'dashboard',
    component: DashboardComponent
  },
  {
    path: 'console',
    component: ConsoleComponent
  },
  {
    path: 'settings',
    component: SettingsComponent,
    canDeactivate: [(settings: SettingsComponent, _route: ActivatedRouteSnapshot, _state: RouterStateSnapshot, next: RouterStateSnapshot) =>
      settings.canLeave(next.url)]
  },
  {
    path: 'results',
    component: ResultsComponent
  },
  {
    path: 'raw-data',
    component: RawDataComponent
  },
  {
    path: '**',
    component: PageNotFoundComponent
  }
];

@NgModule({
  imports: [
    // With the screen after a #, the address stays that of a file that exists,
    // so the window can reload after a settings import.
    RouterModule.forRoot(routes, { useHash: true }),
    HomeRoutingModule
  ],
  exports: [RouterModule]
})
export class AppRoutingModule { }
