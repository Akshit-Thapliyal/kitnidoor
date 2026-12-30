import type { RouteDetail } from '@kitnidoor/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/index.tsx';
import { RoutePage } from './RoutePage.tsx';

// jsdom cannot draw a map. The map itself is checked in a real browser.
vi.mock('../components/RouteMap.tsx', () => ({ default: () => <div>map</div> }));

const ROUTE_ID = '7b8f6c0e-6f0a-4c53-9d7a-0d7f3b6a1c11';
const route = (ageS: number | null): RouteDetail => ({
  id: ROUTE_ID,
  name: 'Test route',
  code: 'T1',
  color: '#123456',
  lengthM: 2000,
  path: [
    [77.2, 28.6],
    [77.22, 28.6],
  ],
  stops: [
    {
      id: 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a22',
      name: 'First stop',
      seq: 0,
      distanceM: 0,
      plannedOffsetS: null,
      location: [77.2, 28.6],
    },
  ],
  timeZone: 'Asia/Kolkata',
  nextDepartureAt: null,
  latestPosition:
    ageS === null
      ? null
      : { location: [77.21, 28.6], accuracyM: 5, recordedAt: '2027-01-01T00:00:00.000Z', ageS },
});

function show(respond: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(respond));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <I18nProvider>
        <MemoryRouter initialEntries={[`/r/campus/routes/${ROUTE_ID}`]}>
          <Routes>
            <Route path="/r/:slug/routes/:routeId" element={<RoutePage />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}
const answer =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(Response.json(body, { status }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('says loading until the answer arrives', () => {
  show(() => new Promise(() => undefined));
  expect(screen.getByRole('status').textContent).toBe('Loading…');
});

it.each([
  [5, 'Live'],
  [90, 'Last seen 1 min ago'],
  [600, 'No live position'],
  [null, 'The bus has not started yet'],
])('with a position %s seconds old it shows "%s"', async (ageS, heading) => {
  show(answer(route(ageS)));
  expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
  expect(screen.getByText('First stop')).toBeTruthy();
});

it('explains a missing route and shows a retry button for a missing route', async () => {
  show(answer({ error: { code: 'not_found', message: 'This route was not found.' } }, 404));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'This was not found, or you do not have access.',
  );
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('explains a lost connection in plain words', async () => {
  show(() => Promise.reject(new TypeError('Failed to fetch')));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Check your internet connection',
  );
});

it('is fully in Hindi when Hindi was chosen before', async () => {
  localStorage.setItem('kitnidoor.language', 'hi');
  show(answer(route(5)));
  expect(await screen.findByRole('heading', { name: 'लाइव' })).toBeTruthy();
});
