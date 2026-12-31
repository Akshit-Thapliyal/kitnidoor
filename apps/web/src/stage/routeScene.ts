import type { MapMark } from '@kitnidoor/map';
import type { RouteDetail } from '@kitnidoor/shared';
import { inMetres, isOnMap, type Scene } from './stage.ts';

/** One route with its stops. The names of both ends come first, because later names give way. */
export function routeScene(
  { id, path, stops, color }: Pick<RouteDetail, 'id' | 'path' | 'stops' | 'color'>,
  selectedId: string | null,
): Pick<Scene, 'paths' | 'marks' | 'pin'> {
  if (!path.every(isOnMap)) return { paths: [], marks: [], pin: null };
  const at = inMetres(stops.map(({ location }) => location));
  const last = stops.length - 1;
  const order = [0, last, ...stops.keys()].filter(
    (index, place, all) => all.indexOf(index) === place,
  );
  return {
    paths:
      path.length > 1
        ? [{ id, line: inMetres(path), colour: color, style: 'solid', isQuiet: false }]
        : [],
    marks: order.flatMap((index): MapMark[] => {
      const stop = stops[index];
      return stop ? [{ at: at[index]!, kind: 'stop', colour: color, label: stop.name }] : [];
    }),
    pin: stops.find((stop) => stop.id === selectedId)?.location ?? null,
  };
}
