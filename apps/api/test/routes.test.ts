import type { RouteDetail, RouteDraft, RouteVersion } from '@kitnidoor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newWorkspace, publishRoute, testDraft, type Workspace } from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let workspace: Workspace;
beforeAll(async () => {
  context = await startTestApp();
  workspace = await newWorkspace(context);
});
afterAll(() => context.close());

const routes = () => `/api/orgs/${workspace.slug}/routes`;
const newDraft = async () =>
  (await workspace.owner.post(routes(), { name: 'Draft', code: 'D', color: '#0b6e4f' })).json<{
    id: string;
  }>().id;
const save = (id: string, draft: RouteDraft) =>
  workspace.owner.call('PUT', `${routes()}/${id}`, draft);
const act = (id: string, action: string) => workspace.owner.post(`${routes()}/${id}/${action}`);
const read = async (id: string) =>
  (await workspace.owner.get(`${routes()}/${id}`)).json<RouteVersion>();
const riderView = async (lineId: string) =>
  (await workspace.owner.get(`/api/rider/${workspace.slug}/routes/${lineId}`)).json<RouteDetail>();

describe('a draft', () => {
  it('can be saved unfinished and comes back the same', async () => {
    const id = await newDraft();
    expect(await read(id)).toMatchObject({ path: [], stops: [], status: 'draft' });
    const draft = testDraft({
      path: [[77.2, 28.6]],
      departures: [{ weekdays: [1, 5], localTime: '07:30' }],
    });
    expect((await save(id, draft)).statusCode).toBe(204);
    expect(await read(id)).toMatchObject({ ...draft, path: [] });

    const complete = testDraft();
    await save(id, complete);
    expect(await read(id)).toMatchObject(complete);
  });

  it('is not shown to riders', async () => {
    const id = await newDraft();
    await save(id, testDraft());
    const { lineId } = await read(id);
    const response = await workspace.owner.get(`/api/rider/${workspace.slug}/routes/${lineId}`);
    expect(response.statusCode).toBe(404);
  });

  it('can be deleted, but a published route cannot', async () => {
    const id = await newDraft();
    expect((await workspace.owner.call('DELETE', `${routes()}/${id}`)).statusCode).toBe(204);
    expect((await workspace.owner.get(`${routes()}/${id}`)).statusCode).toBe(404);
    const published = await publishRoute(workspace);
    const refused = await workspace.owner.call('DELETE', `${routes()}/${published.id}`);
    expect(refused.statusCode).toBe(409);
  });
});

describe('publishing', () => {
  const [first, middle, last] = testDraft().stops;
  if (!first || !middle || !last) throw new Error('The test route needs three stops');

  it.each<[string, Partial<RouteDraft>, RegExp]>([
    ['no line', { path: [] }, /Draw the route line/],
    ['a line without length', { path: [first.location, first.location] }, /Draw the route line/],
    ['one stop', { stops: [first] }, /at least 2 stops/],
    [
      'a stop far from the line',
      { stops: [first, { ...middle, location: [77.21, 28.601] }, last] },
      /"Middle" is 111 m from the line/,
    ],
    ['stops out of order', { stops: [first, last, middle] }, /"Middle" is not further along/],
    [
      'some planned times missing',
      { stops: [first, { ...middle, plannedOffsetS: null }, last] },
      /every stop a planned time/,
    ],
    [
      'planned times that go backwards',
      { stops: [first, { ...middle, plannedOffsetS: 400 }, last] },
      /later than the one before/,
    ],
    [
      'departures without planned times',
      {
        stops: [first, last].map((stop) => ({ ...stop, plannedOffsetS: null })),
        departures: [{ weekdays: [1], localTime: '07:30' }],
      },
      /Departures need a planned time/,
    ],
  ])('is refused with %s', async (_name, change, message) => {
    const id = await newDraft();
    expect((await save(id, testDraft(change))).statusCode).toBe(204);
    const response = await act(id, 'publish');
    expect(response.statusCode).toBe(422);
    expect(response.json<{ error: { message: string } }>().error.message).toMatch(message);
    expect((await read(id)).status).toBe('draft');
  });

  it('measures a loop from start to end', async () => {
    const corner: [number, number] = [77.21, 28.61];
    const draft = testDraft({
      path: [first.location, middle.location, corner, first.location],
      stops: [first, middle, { ...first, plannedOffsetS: 900 }],
    });
    const { lineId } = await publishRoute(workspace, draft);
    const route = await riderView(lineId);
    expect(route.stops[0]?.distanceM).toBe(0);
    expect(route.stops[2]?.distanceM).toBeCloseTo(route.lengthM, 0);
    expect(route.stops[2]?.id).not.toBe(route.stops[0]?.id);
  });
});

describe('a published route', () => {
  it('cannot be changed', async () => {
    const { id } = await publishRoute(workspace);
    expect((await save(id, testDraft({ name: 'Changed' }))).statusCode).toBe(409);
    expect((await read(id)).name).toBe('Test route');
  });

  it('stays as it is for riders until its new version is published', async () => {
    const { id, lineId } = await publishRoute(workspace);
    const before = await riderView(lineId);
    const draftId = (await act(id, 'new-version')).json<{ id: string }>().id;
    const [first, middle, last] = testDraft().stops;
    if (!first || !middle || !last) throw new Error('The test route needs three stops');
    await save(draftId, testDraft({ stops: [first, { ...middle, name: 'New name' }, last] }));
    expect(await riderView(lineId)).toEqual(before);

    await act(draftId, 'publish');
    const after = await riderView(lineId);
    expect(after.stops.map((stop) => stop.name)).toEqual(['First', 'New name', 'Last']);
    // Links to the stops that did not change still work.
    expect(after.stops[0]?.id).toBe(before.stops[0]?.id);
    expect(after.stops[1]?.id).not.toBe(before.stops[1]?.id);
    // The old version is kept, unchanged, for the trips that used it.
    const old = await read(id);
    expect(old.status).toBe('retired');
    expect(old.stops[1]?.name).toBe('Middle');
  });

  it('has one draft, however often a new version is asked for', async () => {
    const { id } = await publishRoute(workspace);
    const answers = await Promise.all([act(id, 'new-version'), act(id, 'new-version')]);
    const ids = answers.map((answer) => answer.json<{ id: string }>().id);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toBe(ids[1]);
  });

  it('disappears for riders when taken down', async () => {
    const { id, lineId } = await publishRoute(workspace);
    expect((await act(id, 'retire')).statusCode).toBe(204);
    const response = await workspace.owner.get(`/api/rider/${workspace.slug}/routes/${lineId}`);
    expect(response.statusCode).toBe(404);
  });

  it('tells riders when the next bus leaves', async () => {
    const everyMinute = Array.from({ length: 24 }, (_, hour) => ({
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      localTime: `${String(hour).padStart(2, '0')}:00`,
    }));
    const { lineId } = await publishRoute(workspace, testDraft({ departures: everyMinute }));
    const { nextDepartureAt, timeZone } = await riderView(lineId);
    const waitMs = new Date(nextDepartureAt ?? 0).getTime() - Date.now();
    expect(timeZone).toBe('Asia/Kolkata');
    expect(waitMs).toBeGreaterThan(0);
    expect(waitMs).toBeLessThanOrEqual(60 * 60 * 1000);
  });
});

describe('vehicles', () => {
  const vehicles = () => `/api/orgs/${workspace.slug}/vehicles`;
  const add = (label: string) => workspace.owner.post(vehicles(), { label });
  const change = (id: string, update: object) =>
    workspace.owner.call('PATCH', `${vehicles()}/${id}`, update);

  it('have different names while in use, ignoring letter case', async () => {
    const { id } = (await add('Bus 1')).json<{ id: string }>();
    expect((await add(' bus 1 ')).statusCode).toBe(409);
    expect((await change(id, { label: 'BUS 1' })).json()).toMatchObject({ label: 'BUS 1' });
  });

  it('give their name back when archived, and cannot return if it is taken', async () => {
    const { id } = (await add('Bus 2')).json<{ id: string }>();
    expect((await change(id, { archived: true })).json()).toMatchObject({ archived: true });
    expect((await add('Bus 2')).statusCode).toBe(201);
    expect((await change(id, { archived: false })).statusCode).toBe(409);
    expect((await change(id, { archived: false, label: 'Bus 2 old' })).statusCode).toBe(200);
  });
});
