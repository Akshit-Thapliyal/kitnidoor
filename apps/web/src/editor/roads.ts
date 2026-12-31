import { simplified } from '@kitnidoor/transit';
import { MAX_LINE_POINTS, type Coordinates } from '@kitnidoor/shared';
import { projection } from '../city/area.ts';
import { askRoads } from '../city/askRoads.ts';
import { inMetres } from '../stage/stage.ts';
import { roundCoordinates } from './draft.ts';

/** Points this close to the line do not change how it looks, but make the route heavier. */
const SPARE_M = 2;

/** The quickest road through these places, from our own router. Nothing leaves the browser. */
export async function followRoads(places: Coordinates[]): Promise<Coordinates[]> {
  const line = await askRoads({ kind: 'through', places: inMetres(places) });
  const path = simplified(line, SPARE_M);
  if (path.length < 2 || path.length > MAX_LINE_POINTS) throw new Error('No usable road was found');
  return path.map(([x, y]) => roundCoordinates(projection.toLngLat(x, y)));
}
