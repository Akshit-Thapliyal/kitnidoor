import type { LiveLine, LiveTrip } from '@kitnidoor/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { apiError, FakeSocket, openApp, visitor } from '../testing.tsx';

// jsdom cannot draw a map. The map itself is checked in a real browser.
vi.mock('../components/RouteMap.tsx', () => ({ default: () => <div>map</div> }));

const ROUTE_ID = '7b8f6c0e-6f0a-4c53-9d7a-0d7f3b6a1c11';
const FIRST = 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a22';
const LAST = 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a23';
const stop = (id: string, name: string, distanceM: number) => ({
  id,
  name,
  seq: distanceM === 0 ? 0 : 1,
  distanceM,
  plannedOffsetS: distanceM === 0 ? 0 : 600,
  location: [77.2, 28.6],
});
const route = {
  id: ROUTE_ID,
  name: 'Test route',
  code: 'T1',
  color: '#123456',
  lengthM: 2000,
  path: [
    [77.2, 28.6],
    [77.22, 28.6],
  ],
  stops: [stop(FIRST, 'First stop', 0), stop(LAST, 'Last stop', 2000)],
  timeZone: 'Asia/Kolkata',
  nextDepartureAt: null as string | null,
};
const trip = (changes: Partial<LiveTrip> = {}, ageS = 5): LiveTrip => ({
  id: '9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a01',
  vehicle: 'Bus 4',
  position: { location: [77.21, 28.6], headingDeg: 90, ageS },
  distanceM: 1000,
  isOffRoute: false,
  arrivals: [{ stopId: LAST, etaS: 400, earliestS: 310, leaveS: 280, latestS: 500 }],
  basis: { method: 'distance', tripCount: 0 },
  passed: [{ stopId: FIRST, at: '2027-01-01T03:00:00.000Z' }],
  ...changes,
});

const ADDRESS = `/api/rider/campus/routes/${ROUTE_ID}`;
const HOME = {
  org: { slug: 'campus', name: 'Test Campus', kind: 'other', visibility: 'public' },
  routes: [],
};
const show = (live: LiveLine, detail: object = route, address = '') =>
  openApp(`/r/campus/routes/${ROUTE_ID}${address}`, {
    'GET /api/auth/me': { body: visitor },
    'GET /api/rider/campus': { body: HOME },
    [`GET ${ADDRESS}`]: { body: detail },
    [`GET ${ADDRESS}/live`]: { body: live },
  });

it.each<[string, LiveTrip[], string]>([
  ['a fresh position', [trip()], 'Live'],
  ['an older position', [trip({}, 90)], 'Last seen 1 min ago'],
  ['an old position', [trip({}, 600)], 'No live position'],
  [
    'no position yet',
    [trip({ position: null, distanceM: null, arrivals: [] })],
    'The bus has started',
  ],
  [
    'a bus on a detour',
    [trip({ isOffRoute: true, arrivals: [] })],
    'The bus is off its usual road',
  ],
  ['no bus', [], 'The bus has not started yet'],
])('with %s it says so', async (_name, trips, heading) => {
  show({ trips });
  expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
});

it('shows minutes as the largest fact, with a range, and remembers the stop', async () => {
  show({ trips: [trip()] });
  await userEvent.click(await screen.findByRole('button', { name: /Last stop/ }));
  const card = screen.getByRole('region', { name: 'Your stop' });
  expect(card.querySelector('.eta')?.textContent).toBe('6 min');
  expect(card.textContent).toContain('Between 5 and 9 min');
  expect(card.textContent).toContain('Estimated from distance');
  expect(localStorage.getItem(`kitnidoor.stop.${ROUTE_ID}`)).toBe(LAST);
});

it.each<[LiveTrip['basis'], string, boolean]>([
  [{ method: 'roads', tripCount: 0 }, 'Estimated from usual bus speeds on these roads', true],
  [{ method: 'distance', tripCount: 7 }, 'Still learning this route: 7 of 20 trips', false],
  [{ method: 'history', tripCount: 23 }, 'Learned from 23 trips on this route', false],
])('says where the time comes from: %o', async (basis, text, hasCredit) => {
  show({ trips: [trip({ basis })] }, route, `?stop=${LAST}`);
  expect(await screen.findByText(text, { exact: false })).toBeTruthy();
  expect(Boolean(screen.queryByRole('link', { name: /reclaim.city/ }))).toBe(hasCredit);
});

it('lists the next two buses, and says when all have passed', async () => {
  const later = trip({
    id: '9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a02',
    vehicle: 'Bus 7',
    arrivals: [{ stopId: LAST, etaS: 1300, earliestS: 1000, leaveS: 900, latestS: 1600 }],
  });
  show({ trips: [later, trip()] }, route, `?stop=${LAST}`);
  expect(await screen.findByText('Then 21 min with Bus 7')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: /First stop/ }));
  expect(screen.getByText('The bus has passed this stop')).toBeTruthy();
});

it('never shows an arrival from a position that is too old', async () => {
  show({ trips: [trip({}, 600)] }, route, `?stop=${LAST}`);
  expect(await screen.findByText('No arrival time right now')).toBeTruthy();
  expect(screen.queryByText('6 min')).toBeNull();
});

it('shows planned times while no bus is out', async () => {
  show({ trips: [] }, { ...route, nextDepartureAt: '2027-01-01T03:00:00.000Z' });
  expect((await screen.findByRole('button', { name: /Last stop/ })).textContent).toContain('8:40');
});

it('changes at once when the socket sends a new state', async () => {
  show({ trips: [] }, route, `?stop=${LAST}`);
  await screen.findByRole('heading', { name: 'The bus has not started yet' });
  act(() => FakeSocket.all.at(-1)?.receive({ trips: [trip()] }));
  expect(await screen.findByRole('heading', { name: 'Live' })).toBeTruthy();
});

it('closes the page to someone whose access was taken away', async () => {
  let isAllowed = true;
  const missing = apiError(404, 'not_found');
  openApp(`/r/campus/routes/${ROUTE_ID}`, {
    'GET /api/auth/me': { body: visitor },
    'GET /api/rider/campus': { body: HOME },
    [`GET ${ADDRESS}`]: { body: route },
    [`GET ${ADDRESS}/live`]: () => (isAllowed ? { body: { trips: [trip()] } } : missing),
  });
  await screen.findByRole('heading', { name: 'Live' });
  isAllowed = false;
  act(() => FakeSocket.all.at(-1)?.close());
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('This page may be private');
  expect(screen.queryByText('Last stop')).toBeNull();
});

it('explains a lost connection in plain words', async () => {
  openApp(`/r/campus/routes/${ROUTE_ID}`, {});
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('Check your internet connection'),
  );
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('is in Hindi when Hindi was chosen before', async () => {
  localStorage.setItem('kitnidoor.language', 'hi');
  show({ trips: [trip()] }, route, `?stop=${LAST}`);
  expect(await screen.findByRole('heading', { name: 'लाइव' })).toBeTruthy();
  expect(document.querySelector('.eta')?.textContent).toBe('6 मिनट');
});

const leave = (text: RegExp) => screen.findByText(text, { selector: '.leave-time' });

it('says when to leave for the walk that was chosen, and remembers it', async () => {
  localStorage.setItem('kitnidoor.walkMin', '2');
  show({ trips: [trip()] }, route, `?stop=${LAST}`);
  // 280 s are left to be there, and the walk takes 120 s of them.
  expect(await leave(/^Leave by \d/)).toBeTruthy();
  expect(screen.getByText(/this route is still new/)).toBeTruthy();
  const choice = screen.getByRole('combobox', { name: 'Your walk to the stop' });
  await userEvent.selectOptions(choice, '5 min');
  expect(await leave(/^Leave now$/)).toBeTruthy();
  await userEvent.selectOptions(choice, '10 min');
  expect(await leave(/^You may miss this bus$/)).toBeTruthy();
  expect(localStorage.getItem('kitnidoor.walkMin')).toBe('10');
});

const learned = { method: 'history', tripCount: 30 } as const;

it('promises a chance on a route it has learned', async () => {
  localStorage.setItem('kitnidoor.walkMin', '2');
  show({ trips: [trip({ basis: learned })] }, route, `?stop=${LAST}`);
  expect(await screen.findByText(/About 9 in 10/)).toBeTruthy();
});

it('gives no advice from an old position', async () => {
  show({ trips: [trip({ basis: learned }, 90)] }, route, `?stop=${LAST}`);
  expect(await screen.findByRole('combobox')).toBeTruthy();
  expect(await screen.findByRole('heading', { name: /Last seen/ })).toBeTruthy();
  expect(document.querySelector('.leave-time')).toBeNull();
});

it('explains when the browser cannot show alerts', async () => {
  show({ trips: [trip()] }, route, `?stop=${LAST}`);
  expect(await screen.findByText('This browser cannot show alerts.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tell me when to leave' })).toBeNull();
});

it('advises the next bus when the first cannot be reached', async () => {
  localStorage.setItem('kitnidoor.walkMin', '10');
  const later = trip({
    id: '9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a02',
    basis: learned,
    arrivals: [{ stopId: LAST, etaS: 1300, earliestS: 1000, leaveS: 900, latestS: 1600 }],
  });
  show({ trips: [trip({ basis: learned }), later] }, route, `?stop=${LAST}`);
  expect(await leave(/^Leave by \d/)).toBeTruthy();
  expect(screen.getByText('For the bus after this one. The next one is too close.')).toBeTruthy();
  expect(screen.getByText(/About 9 in 10/)).toBeTruthy();
});

it('makes no promise when it is already late to leave', async () => {
  localStorage.setItem('kitnidoor.walkMin', '10');
  show({ trips: [trip({ basis: learned })] }, route, `?stop=${LAST}`);
  expect(await leave(/^You may miss this bus$/)).toBeTruthy();
  expect(screen.queryByText(/About 9 in 10/)).toBeNull();
});

it.each(['', `/routes/${ROUTE_ID}`])('offers a login for a private page (%s)', async (path) => {
  const missing = apiError(404, 'not_found');
  openApp(`/r/campus${path}`, {
    'GET /api/auth/me': { body: visitor },
    'GET /api/rider/campus': missing,
    [`GET ${ADDRESS}`]: missing,
    [`GET ${ADDRESS}/live`]: missing,
  });
  await userEvent.click(await screen.findByRole('link', { name: 'Log in to see it' }));
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
});
