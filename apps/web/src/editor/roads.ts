import { coordinatesSchema, MAX_LINE_POINTS, type Coordinates } from '@kitnidoor/shared';
import { z } from 'zod';
import { ROUTING_URL } from '../config.ts';
import { roundCoordinates } from './draft.ts';

const answerSchema = z.object({
  routes: z.array(z.object({ geometry: z.object({ coordinates: z.array(coordinatesSchema) }) })),
});

/**
 * Asks OpenStreetMap's free routing service for the road through these places. It allows light use
 * only, so this runs when a dispatcher presses the button and never by itself.
 */
export async function followRoads(places: Coordinates[]): Promise<Coordinates[]> {
  const ask = async (overview: 'full' | 'simplified') => {
    const url = `${ROUTING_URL}/${places.join(';')}?geometries=geojson&overview=${overview}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Routing answered with status ${response.status}`);
    return answerSchema.parse(await response.json()).routes[0]?.geometry.coordinates ?? [];
  };
  let path = await ask('full');
  if (path.length > MAX_LINE_POINTS) path = await ask('simplified');
  if (path.length < 2 || path.length > MAX_LINE_POINTS) throw new Error('No usable road was found');
  return path.map(roundCoordinates);
}
