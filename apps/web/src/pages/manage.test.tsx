import type { RouteDraft } from '@kitnidoor/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, openApp, signedIn } from '../testing.tsx';

const ROUTE = '7b8f6c0e-6f0a-4c53-9d7a-0d7f3b6a1c11';
const LINE = 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a22';
const URL = `/api/orgs/campus/routes/${ROUTE}`;
const emptyDraft = {
  id: ROUTE,
  lineId: LINE,
  status: 'draft',
  name: 'North loop',
  code: 'N1',
  color: '#0b6e4f',
  path: [],
  stops: [],
  departures: [],
};
const workspace = {
  'GET /api/auth/me': { body: signedIn('owner') },
  'GET /api/orgs/campus': { body: signedIn('owner').orgs[0] },
  'GET /api/orgs/campus/routes': { body: { routes: [] } },
  'GET /api/orgs/campus/vehicles': { body: { vehicles: [] } },
  'GET /api/orgs/campus/live': { body: { trips: [] } },
  'GET /api/orgs/campus/devices': { body: { devices: [] } },
  'GET /api/orgs/campus/members?page=1': { body: { members: [], hasMore: false } },
};
const editor = {
  ...workspace,
  [`GET ${URL}`]: { body: emptyDraft },
  [`PUT ${URL}`]: { status: 204 },
};

it('puts buses with a problem first and says what is wrong', async () => {
  const bus = (n: number, incidents: object[]) => {
    const id = `9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a0${n}`;
    const startedAt = new Date().toISOString();
    const trip = {
      id,
      lineId: LINE,
      routeName: `Route ${n}`,
      routeCode: `R${n}`,
      routeColor: '#123456',
      vehicle: `Bus ${n}`,
      driver: 'Test Driver',
      plannedStartAt: null,
      startedAt,
      lastPointAt: null,
      endedAt: null,
      endReason: null,
    };
    const live = { id, vehicle: trip.vehicle, position: null, distanceM: null, isOffRoute: false };
    return { ...live, trip, incidents };
  };
  const problem = { kind: 'stalled', openedAt: new Date().toISOString(), closedAt: null };
  openApp('/w/campus', {
    ...workspace,
    'GET /api/orgs/campus/live': { body: { trips: [bus(1, []), bus(2, [problem])] } },
  });
  expect(await screen.findByText('1 of 2 buses need attention.')).toBeTruthy();
  expect(screen.getByText(/Not moving, noticed/)).toBeTruthy();
  const page = document.body.textContent ?? '';
  expect(page.indexOf('Bus 2')).toBeLessThan(page.indexOf('Bus 1'));
});

describe('the route editor', () => {
  const addPlace = async (user: ReturnType<typeof userEvent.setup>, button: string, at: string) => {
    await user.type(screen.getByLabelText('Or enter latitude, longitude'), at);
    await user.click(screen.getByRole('button', { name: button }));
  };

  it('draws, names, times and publishes a route without a map', async () => {
    const user = userEvent.setup();
    const calls = openApp(`/w/campus/routes/${ROUTE}`, {
      ...editor,
      [`POST ${URL}/publish`]: { status: 204 },
    });
    expect(await screen.findByText('Draw the route line first.')).toBeTruthy();
    const publish = screen.getByRole<HTMLButtonElement>('button', { name: 'Publish' });
    expect(publish.disabled).toBe(true);

    await addPlace(user, 'Add point', '30.32, 78.04');
    await addPlace(user, 'Add point', '30.32, 78.06');
    await user.click(screen.getByRole('radio', { name: 'Stops' }));
    await addPlace(user, 'Add stop', '30.32, 78.04');
    await addPlace(user, 'Add stop', '30.32, 78.06');
    await user.clear(screen.getByLabelText('Name of stop 1'));
    await user.type(screen.getByLabelText('Name of stop 1'), 'Main gate');
    await user.click(screen.getByRole('button', { name: 'Suggest times' }));
    await user.click(screen.getByRole('button', { name: 'Add departure' }));
    expect(screen.getByText('Ready to publish.')).toBeTruthy();

    await user.click(publish);
    expect(await screen.findByRole('heading', { name: 'Test Campus' })).toBeTruthy();
    const saved = calls.filter((call) => call.name === `PUT ${URL}`).at(-1)?.body as RouteDraft;
    expect(saved.path).toHaveLength(2);
    expect(saved.stops.map((stop) => [stop.name, stop.plannedOffsetS])).toEqual([
      ['Main gate', 0],
      ['Stop 2', 420],
    ]);
    expect(saved.departures).toEqual([{ localTime: '07:30', weekdays: [1, 2, 3, 4, 5] }]);
    // The last change must be saved before the route goes public.
    const names = calls.map((call) => call.name);
    expect(names.lastIndexOf(`PUT ${URL}`)).toBeLessThan(names.indexOf(`POST ${URL}/publish`));
  });

  it('takes back one step at a time', async () => {
    const user = userEvent.setup();
    openApp(`/w/campus/routes/${ROUTE}`, editor);
    const name = await screen.findByLabelText<HTMLInputElement>('Route name');
    await user.clear(name);
    await user.type(name, 'South');
    expect(name.value).toBe('South');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(name.value).toBe('North loop');
  });

  it('saves by itself, and says so when that fails', async () => {
    openApp(`/w/campus/routes/${ROUTE}`, { ...editor, [`PUT ${URL}`]: apiError(500, 'internal') });
    fireEvent.change(await screen.findByLabelText('Route name'), { target: { value: 'West' } });
    expect(screen.getByText('Saving…')).toBeTruthy();
    expect(
      await screen.findByRole('button', { name: 'Save again' }, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
  });

  it('explains a place it cannot read', async () => {
    const user = userEvent.setup();
    openApp(`/w/campus/routes/${ROUTE}`, editor);
    await screen.findByLabelText('Route name');
    await addPlace(user, 'Add point', 'Clock Tower');
    expect(screen.getByRole('alert').textContent).toContain('Write two numbers');
    await user.clear(screen.getByLabelText('Or enter latitude, longitude'));
    await addPlace(user, 'Add point', '28.6, 77.2');
    expect(screen.getByRole('alert').textContent).toContain('outside our map');
  });
});

describe('managing a workspace', () => {
  it('shows a refused vehicle name', async () => {
    const user = userEvent.setup();
    openApp('/w/campus?view=fleet', {
      ...workspace,
      'POST /api/orgs/campus/vehicles': apiError(409, 'vehicle_exists'),
    });
    await user.type(await screen.findByLabelText('Vehicle name'), 'Bus 4{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('vehicle_exists');
  });

  it('invites a rider only after a route is chosen', async () => {
    const user = userEvent.setup();
    const route = {
      id: LINE,
      name: 'North loop',
      code: 'N1',
      color: '#0b6e4f',
      lengthM: 900,
      isLive: false,
    };
    const calls = openApp('/w/campus?view=people', {
      ...workspace,
      'GET /api/rider/campus': {
        body: {
          org: { slug: 'campus', name: 'Test Campus', kind: 'other', visibility: 'private' },
          routes: [route],
        },
      },
      'POST /api/orgs/campus/invites': {
        status: 201,
        body: { token: 'a'.repeat(43), expiresAt: '2027-01-08T00:00:00.000Z' },
      },
    });
    await user.selectOptions(await screen.findByLabelText('Role for the invite'), 'parent');
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Create invite link' });
    expect(button.disabled).toBe(true);
    await user.click(await screen.findByLabelText('N1 · North loop'));
    await user.click(button);
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        name: 'POST /api/orgs/campus/invites',
        body: { role: 'parent', lineIds: [LINE] },
      }),
    );
  });
});
