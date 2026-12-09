import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { TodayDosesResponse } from '@meditorio/contracts';
import { dose, today } from '../../testing/doses';
import { optimisticDose, TodayStore } from './today-store';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('TodayStore', () => {
  let store: TodayStore;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T14:03:25Z'));
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), TodayStore],
    });
    store = TestBed.inject(TodayStore);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  async function load(response: TodayDosesResponse): Promise<void> {
    const loading = store.load();
    http.expectOne('/api/doses/today').flush(response);
    await loading;
  }

  it('groups the day: due now, later and the whole timeline', async () => {
    await load(
      today({
        dueNow: [dose('a')],
        upcoming: [
          dose('b', { scheduledAt: '2026-12-08T22:00:00Z', effectiveAt: '2026-12-08T22:00:00Z' }),
        ],
        completed: [dose('c', { scheduledAt: '2026-12-08T08:00:00Z', status: 'TAKEN' })],
      }),
    );
    const view = store.view();
    expect(view?.dueNow.map((d) => d.id)).toEqual(['a']);
    expect(view?.upcoming.map((d) => d.id)).toEqual(['b']);
    expect(view?.timeline.map((d) => d.id)).toEqual(['c', 'a', 'b']);
  });

  it('moves a dose at once and keeps it there once the server agrees', async () => {
    await load(today({ dueNow: [dose('a')] }));
    const acting = store.act(dose('a'), 'take');
    expect(store.view()?.dueNow).toEqual([]);
    expect(store.busy().has('a')).toBe(true);

    await settle();
    http
      .expectOne({ method: 'POST', url: '/api/doses/a/take' })
      .flush(dose('a', { status: 'TAKEN' }));
    await expect(acting).resolves.toBeNull();
    // The reload it starts answers with the same truth.
    http
      .expectOne('/api/doses/today')
      .flush(today({ completed: [dose('a', { status: 'TAKEN' })] }));
    await settle();
    expect(store.view()?.timeline[0]?.status).toBe('TAKEN');
    expect(store.busy().size).toBe(0);
  });

  it('puts the dose back when the API refuses, and reloads the truth', async () => {
    await load(today({ dueNow: [dose('a')] }));
    const acting = store.act(dose('a'), 'skip');
    await settle();
    http
      .expectOne('/api/doses/a/skip')
      .flush({ code: 'DOSE_ALREADY_RESOLVED' }, { status: 409, statusText: 'Conflict' });
    await expect(acting).resolves.toBe('Esa toma ya estaba registrada.');
    expect(store.view()?.dueNow.map((d) => d.id)).toEqual(['a']);
    http
      .expectOne('/api/doses/today')
      .flush(today({ completed: [dose('a', { status: 'TAKEN' })] }));
    await settle();
    expect(store.view()?.timeline[0]?.status).toBe('TAKEN');
  });

  it('does not let an answer that left before the tap undo it', async () => {
    await load(today({ dueNow: [dose('a')] }));
    const stale = store.load();
    const acting = store.act(dose('a'), 'take');
    await settle();
    const requests = http.match('/api/doses/today');
    http.expectOne('/api/doses/a/take').flush(dose('a', { status: 'TAKEN' }));
    await acting;
    // The load from before the tap answers late, still showing the dose open.
    requests[0]?.flush(today({ dueNow: [dose('a')] }));
    await stale;
    expect(store.view()?.dueNow).toEqual([]);
    http
      .expectOne('/api/doses/today')
      .flush(today({ completed: [dose('a', { status: 'TAKEN' })] }));
    await settle();
  });

  it('snoozes to the whole minute, ten minutes on', () => {
    const snoozed = optimisticDose(dose('a'), 'snooze', new Date());
    expect(snoozed).toMatchObject({
      status: 'SNOOZED',
      snoozeCount: 1,
      effectiveAt: '2026-12-08T14:13:00.000Z',
    });
  });
});
