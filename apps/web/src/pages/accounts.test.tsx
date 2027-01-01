import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, openApp, signedIn, visitor } from '../testing.tsx';

const ME = 'GET /api/auth/me';
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const noRoutes = (role: 'owner' | 'driver' | 'parent') => ({
  [ME]: { body: signedIn(role) },
  'GET /api/rider/campus': { body: { org: signedIn(role).orgs[0], routes: [] } },
});

describe('home page', () => {
  it.each([
    ['a visitor', visitor, 'Log in', '/login'],
    ['somebody with an account', signedIn('owner'), 'Workspaces', '/workspaces'],
  ])('is the same front page for %s', async (_who, me, link, address) => {
    openApp('/', { [ME]: { body: me } });
    expect(await screen.findByRole('heading', { level: 1, name: /Kitni\s*door\?/ })).toBeTruthy();
    const way = await screen.findByRole('link', { name: link });
    expect(way.getAttribute('href')).toBe(address);
  });

  it('offers sign-up to a visitor', async () => {
    openApp('/', { [ME]: { body: visitor } });
    expect(await screen.findByRole('link', { name: 'Create a workspace' })).toBeTruthy();
  });
});

describe('your workspaces', () => {
  it.each([
    ['owner', ['See buses', 'Drive', 'Manage']],
    ['driver', ['See buses', 'Drive']],
    ['parent', ['See buses']],
  ] as const)('gives the %s only what the role can use', async (role, expected) => {
    openApp('/workspaces', noRoutes(role));
    const ways = await screen.findByRole('navigation', { name: 'Test Campus' });
    const links = within(ways).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(expected);
  });

  it('calls a parent a rider outside schools', async () => {
    openApp('/workspaces', noRoutes('parent'));
    expect(await screen.findByText('Rider')).toBeTruthy();
  });

  it('asks only those who can for the first route', async () => {
    openApp('/workspaces', noRoutes('owner'));
    const link = await screen.findByRole('link', { name: 'Draw the first route' });
    expect(link.getAttribute('href')).toBe('/w/campus?view=routes');
  });

  it('sends a visitor to the login', async () => {
    openApp('/workspaces', { [ME]: { body: visitor } });
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  });

  it('leads back to the front page after logging out', async () => {
    openApp('/workspaces', { ...noRoutes('owner'), 'POST /api/auth/logout': { status: 204 } });
    await screen.findByRole('button', { name: 'Log out' });
    press('Log out');
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeTruthy();
  });
});

describe('signing up', () => {
  it('marks exactly the details the server refused', async () => {
    openApp('/signup', {
      [ME]: { body: visitor },
      'POST /api/auth/signup': apiError(400, 'invalid_input', { email: 'bad', password: 'bad' }),
    });
    await screen.findByLabelText('Email');
    press('Create workspace');
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Your name').getAttribute('aria-invalid')).toBe('false');
  });

  it('sends the form and opens the new workspace', async () => {
    const calls = openApp('/signup', {
      [ME]: { body: visitor },
      'POST /api/auth/signup': { status: 201, body: signedIn('owner') },
      'GET /api/orgs/campus': { body: signedIn('owner').orgs[0] },
    });
    await screen.findByLabelText('Email');
    type('Name of your school, company or campus', 'Test Campus');
    type('Your name', 'Asha');
    type('Email', 'asha@example.test');
    type('Password', 'a long password');
    press('Create workspace');
    expect(await screen.findByRole('heading', { name: 'Test Campus' })).toBeTruthy();
    const sent = calls.find((call) => call.name === 'POST /api/auth/signup');
    expect(sent?.body).toEqual({
      orgName: 'Test Campus',
      kind: 'other',
      name: 'Asha',
      email: 'asha@example.test',
      password: 'a long password',
    });
  });
});

const driverHome = {
  orgName: 'Test Campus',
  timeZone: 'Asia/Kolkata',
  routes: [],
  vehicles: [],
  activeTrip: null,
};

describe('invite link', () => {
  const invite = { body: { purpose: 'invite', orgName: 'Test School', role: 'parent' } };

  it('sends the secret in the body, never in an address', async () => {
    const calls = openApp('/join#secret-token', {
      [ME]: { body: visitor },
      'POST /api/links/inspect': invite,
    });
    expect(await screen.findByRole('heading', { name: 'Join Test School' })).toBeTruthy();
    expect(calls.some((call) => call.name.includes('secret-token'))).toBe(false);
    expect(calls).toContainEqual({
      name: 'POST /api/links/inspect',
      body: { token: 'secret-token' },
    });
  });

  it('lets a signed-in person join without a new account', async () => {
    const calls = openApp('/join#secret-token', {
      [ME]: { body: signedIn('owner') },
      'POST /api/links/inspect': invite,
      'POST /api/links/accept': { body: signedIn('owner') },
    });
    await screen.findByRole('button', { name: 'Join as Asha' });
    press('Join as Asha');
    await screen.findByRole('heading', { name: 'Your workspaces' });
    expect(calls).toContainEqual({
      name: 'POST /api/links/accept',
      body: { token: 'secret-token' },
    });
  });

  it.each([
    ['driver', 'No route is published yet'],
    ['parent', 'No route has been shared with you yet'],
  ] as const)('takes a new %s straight to their page', async (role, text) => {
    const org = signedIn(role).orgs[0];
    openApp('/join#secret-token', {
      [ME]: { body: visitor },
      'POST /api/links/inspect': invite,
      'POST /api/links/accept': { body: signedIn(role) },
      'GET /api/rider/campus': { body: { org, routes: [] } },
      'GET /api/orgs/campus/driver': { body: driverHome },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByText(new RegExp(text))).toBeTruthy();
  });

  it('explains a used link in Hindi', async () => {
    localStorage.setItem('kitnidoor.language', 'hi');
    openApp('/join#old', {
      [ME]: { body: visitor },
      'POST /api/links/inspect': apiError(410, 'link_expired'),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('नया लिंक माँगें');
  });
});

describe('managing people', () => {
  const org = signedIn('owner').orgs[0];
  const member = {
    userId: 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a22',
    name: 'Ravi',
    email: 'ravi@example.test',
    role: 'driver',
  };
  const answers = {
    [ME]: { body: signedIn('owner') },
    'GET /api/orgs/campus': { body: org },
    'GET /api/rider/campus': { body: { org, routes: [] } },
    'GET /api/orgs/campus/routes': { body: { routes: [] } },
    'GET /api/orgs/campus/vehicles': { body: { vehicles: [] } },
    'GET /api/orgs/campus/live': { body: { trips: [] } },
    'GET /api/orgs/campus/devices': { body: { devices: [] } },
    'GET /api/orgs/campus/members?page=1': { body: { members: [member], hasMore: false } },
  };

  it('asks before removing someone', async () => {
    const remove = `DELETE /api/orgs/campus/members/${member.userId}`;
    const calls = openApp('/w/campus?view=people', { ...answers, [remove]: { status: 204 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(calls.some((call) => call.name === remove)).toBe(false);
    press('Yes, remove Ravi');
    await vi.waitFor(() => expect(calls.some((call) => call.name === remove)).toBe(true));
  });

  it('shows why a change was refused', async () => {
    openApp('/w/campus?view=people', {
      ...answers,
      [`PATCH /api/orgs/campus/members/${member.userId}`]: apiError(409, 'last_owner'),
    });
    fireEvent.change(await screen.findByLabelText('Role of Ravi'), { target: { value: 'viewer' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Server message for last_owner');
  });

  it('hides people from a dispatcher', async () => {
    openApp('/w/campus?view=people', {
      ...answers,
      [ME]: { body: signedIn('dispatcher') },
      'GET /api/orgs/campus': { body: { ...org, role: 'dispatcher' } },
    });
    expect(await screen.findByRole('heading', { name: 'Rider link' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'People' })).toBeNull();
  });
});

it('sends a signed-out driver to log in, then back to the drive page', async () => {
  let me = visitor;
  openApp('/w/campus/drive', {
    [ME]: () => ({ body: me }),
    'GET /api/orgs/campus/driver': () =>
      me.user ? { body: driverHome } : apiError(401, 'signed_out'),
    'POST /api/auth/login': () => {
      me = signedIn('driver');
      return { body: me };
    },
  });
  expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
  press('Log in');
  expect(await screen.findByRole('heading', { name: 'Drive a bus' })).toBeTruthy();
});

it('goes on ending a trip after a reload, and does not read the location again', async () => {
  const activeTrip = {
    id: '9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a01',
    lineId: '7b8f6c0e-6f0a-4c53-9d7a-0d7f3b6a1c11',
    routeName: 'North loop',
    routeCode: 'N1',
    routeColor: '#123456',
    vehicle: 'Bus 4',
    driver: 'Asha',
    plannedStartAt: null,
    startedAt: '2027-01-01T03:00:00.000Z',
    lastPointAt: null,
    endedAt: null,
    endReason: null,
  };
  localStorage.setItem('kitnidoor.driving', activeTrip.id);
  localStorage.setItem('kitnidoor.ending', activeTrip.id);
  const watchPosition = vi.fn();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { ...navigator, geolocation: { watchPosition, clearWatch: vi.fn() } });
  let hasEnded = false;
  openApp('/w/campus/drive', {
    [ME]: { body: signedIn('driver') },
    'GET /api/orgs/campus/driver': () => ({
      body: { ...driverHome, activeTrip: hasEnded ? null : activeTrip },
    }),
    [`POST /api/orgs/campus/trips/${activeTrip.id}/end`]: () => {
      hasEnded = true;
      return { status: 204 };
    },
  });
  expect(await screen.findByText(/Trip ended/)).toBeTruthy();
  expect(watchPosition).not.toHaveBeenCalled();
  expect(localStorage.getItem('kitnidoor.ending')).toBeNull();
});
