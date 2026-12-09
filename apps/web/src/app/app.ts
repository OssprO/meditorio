import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UpdateBanner } from './shell/update-banner';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, UpdateBanner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<app-update-banner /><router-outlet />',
})
export class App {}
