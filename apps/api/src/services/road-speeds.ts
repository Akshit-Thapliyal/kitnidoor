import { borrowSpeeds, type RoadLink, type RoadSpeeds } from '@kitnidoor/eta';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { findRouteWithoutSpeeds, saveBorrowedSpeeds } from '../repositories/predictions.ts';
import { forgetModels } from './predictions.ts';
import { measureRoute } from './trips.ts';

/** Bus speeds observed on Indian city roads. Open data, CC BY 4.0, no key. */
const SERVICE = 'https://api.reclaim.city/traffic/v1';
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 60_000;

const position = z.tuple([z.number(), z.number()]);
const citiesSchema = z.object({
  cities: z.array(
    z.object({
      id: z.string().regex(/^[a-z-]+$/),
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
      speeds: z.boolean(),
    }),
  ),
});
const linksSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.array(position) }),
      properties: z.object({
        typical_kmph_by_hour: z.array(z.number().positive().nullable()).length(24),
      }),
    }),
  ),
});

export interface RoadSource {
  /** The roads of the city at this place, or null if no city there is covered. */
  linksAt(place: readonly [number, number]): Promise<{ city: string; links: RoadLink[] } | null>;
}

/** Asks for whole cities only, so nobody outside learns where a school's route runs. */
export function openRoadSource(load: (path: string) => Promise<unknown> = loadJson): RoadSource {
  return {
    async linksAt([lng, lat]) {
      const { cities } = citiesSchema.parse(await load('/cities'));
      const city = cities.find(
        ({ speeds, bbox: [west, south, east, north] }) =>
          speeds && lng >= west && lng <= east && lat >= south && lat <= north,
      );
      if (!city) return null;
      const { features } = linksSchema.parse(
        await load(`/${city.id}/speeds?when=typical&hour=9&profile=1&limit=20000`),
      );
      return {
        city: city.id,
        links: features.map(({ geometry, properties }) => ({
          path: geometry.coordinates,
          kmhByHour: properties.typical_kmph_by_hour,
        })),
      };
    },
  };
}

async function loadJson(path: string): Promise<unknown> {
  const response = await fetch(SERVICE + path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The road speed service answered ${response.status}`);
  return response.json();
}

/** Finds road speeds for one route that has none. Returns false if there was nothing to do. */
export async function borrowForNextRoute(
  db: Database,
  source: RoadSource,
  now: Date,
): Promise<boolean> {
  const route = await findRouteWithoutSpeeds(db, new Date(now.getTime() - REFRESH_AFTER_MS));
  if (!route) return false;
  const { line, stops, lineId } = await measureRoute(db, route.orgId, route.id);
  const [first] = line.points;
  const found = first ? await source.linksAt([first[0], first[1]]) : null;
  const nothing: RoadSpeeds = { coverage: 0, segments: [] };
  await saveBorrowedSpeeds(db, {
    routeId: route.id,
    city: found?.city ?? null,
    speeds: found
      ? borrowSpeeds(
          line,
          stops.map((stop) => stop.distanceM),
          found.links,
        )
      : nothing,
    fetchedAt: now,
  });
  forgetModels(lineId);
  return true;
}
