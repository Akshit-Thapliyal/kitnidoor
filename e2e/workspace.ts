import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext } from '@playwright/test';

/** All stops, the road and the bus lie on this parallel. */
export const LATITUDE = 30.32;

interface Options {
  origin: string;
  /** Longitudes of the stops on a straight road along that parallel. */
  stops: [string, number][];
}

/** Prepares a public workspace with one route and one bus through the API, which is quicker. */
export async function prepareWorkspace(request: APIRequestContext, { origin, stops }: Options) {
  const send = async (method: string, path: string, data?: object) => {
    const response = await request.fetch(origin + path, {
      method,
      headers: { origin },
      ...(data && { data }),
    });
    expect(response.ok(), `${method} ${path}`).toBe(true);
    return response.status() === 204 ? null : ((await response.json()) as unknown);
  };
  const me = (await send('POST', '/api/auth/signup', {
    name: 'Asha',
    email: `${randomUUID()}@example.test`,
    password: 'a long test password',
    orgName: 'Drive Campus',
    kind: 'other',
  })) as { orgs: { slug: string }[] };
  const slug = me.orgs[0]?.slug ?? '';
  const org = `/api/orgs/${slug}`;
  await send('PATCH', org, { visibility: 'public' });
  await send('POST', `${org}/vehicles`, { label: 'Bus 4' });
  const looks = { name: 'Gate to library', code: 'B1', color: '#0b6e4f' };
  const { id } = (await send('POST', `${org}/routes`, looks)) as { id: string };
  await send('PUT', `${org}/routes/${id}`, {
    ...looks,
    path: stops.map(([, longitude]) => [longitude, LATITUDE]),
    stops: stops.map(([name, longitude], index) => ({
      name,
      location: [longitude, LATITUDE],
      plannedOffsetS: index * 600,
    })),
    departures: [],
  });
  await send('POST', `${org}/routes/${id}/publish`);
  const { lineId } = (await send('GET', `${org}/routes/${id}`)) as { lineId: string };
  return { slug, lineId, send };
}
