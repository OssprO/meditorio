import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { UpdateBanner } from '../../shell/update-banner';
import { AppUpdates } from './app-updates';

class FakeSwUpdate {
  readonly isEnabled = true;
  readonly versionUpdates = new Subject<VersionEvent>();
  readonly unrecoverable = new Subject<object>();
  readonly checkForUpdate = vi.fn(() => Promise.resolve(false));
  readonly activateUpdate = vi.fn(() => Promise.resolve(true));
}

const ready: VersionEvent = {
  type: 'VERSION_READY',
  currentVersion: { hash: 'a' },
  latestVersion: { hash: 'b' },
};

describe('AppUpdates', () => {
  let swUpdate: FakeSwUpdate;
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    swUpdate = new FakeSwUpdate();
    reload = vi.fn();
    const document = TestBed.inject(DOCUMENT);
    // A stand-in that keeps the real document but never reloads the test page.
    const fake = new Proxy(document, {
      get: (target, key) => {
        if (key === 'location') return { reload };
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? (value.bind(target) as unknown) : value;
      },
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: swUpdate },
        { provide: DOCUMENT, useValue: fake },
      ],
    });
  });

  it('offers a downloaded version, and switches to it only when asked', async () => {
    const fixture = TestBed.createComponent(UpdateBanner);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).not.toContain('versión nueva');

    swUpdate.versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });
    swUpdate.versionUpdates.next(ready);
    await fixture.whenStable();
    expect(page.textContent).toContain('Hay una versión nueva de Meditorio.');
    expect(reload).not.toHaveBeenCalled();

    const buttons = [...page.querySelectorAll('button')];
    buttons.find((button) => button.textContent.includes('Actualizar'))?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(swUpdate.activateUpdate).toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('can be put off', async () => {
    const fixture = TestBed.createComponent(UpdateBanner);
    swUpdate.versionUpdates.next(ready);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    [...page.querySelectorAll('button')].find((b) => b.textContent.includes('Luego'))?.click();
    await fixture.whenStable();
    expect(page.textContent).not.toContain('versión nueva');
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks again when the app comes back to the foreground', () => {
    TestBed.inject(AppUpdates);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(swUpdate.checkForUpdate).toHaveBeenCalledOnce();
  });

  it('reloads when the cached version cannot be recovered', () => {
    TestBed.inject(AppUpdates);
    swUpdate.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'x' });
    expect(reload).toHaveBeenCalledOnce();
  });
});
