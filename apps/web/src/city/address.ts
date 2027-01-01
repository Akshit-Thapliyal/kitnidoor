import type { ViewPoint } from '@kitnidoor/map/view';
import type { Mode } from '@kitnidoor/routing';

/** How somebody travels: along the roads, or by bus and Vikram. */
export type By = Mode | 'transit';
export const WAYS_TO_GO: By[] = ['car', 'scooter', 'transit', 'foot'];

export interface Place {
  lng: number;
  lat: number;
}
/** What the page shows. It is the end of the page address, so it can be reloaded and shared. */
export interface Address {
  view: ViewPoint | null;
  from: Place | null;
  to: Place | null;
  by: By | null;
  /** True while the list of buses and Vikrams is open. */
  hasLines: boolean;
  /** True while the usual traffic is shown. */
  hasTraffic: boolean;
}

const NOTHING: Address = {
  view: null,
  from: null,
  to: null,
  by: null,
  hasLines: false,
  hasTraffic: false,
};
const isInside = ({ lat, lng }: Place) =>
  Math.abs(lat - 30.33) < 0.56 && Math.abs(lng - 78.04) < 0.65;

/**
 * The view as the end of the page address, such as `#30.3246,78.0419,1700m,12,62`, and after it
 * the chosen way. Browsers never send this part to a server.
 */
export function toHash({ view, from, to, by, hasLines, hasTraffic }: Address): string {
  const place = ({ lat, lng }: Place) => `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const parts = [
    view &&
      `${place(view)},${Math.round(view.distanceM)}m,${Math.round(view.bearingDeg)},${Math.round(view.pitchDeg)}`,
    from && `from=${place(from)}`,
    to && `to=${place(to)}`,
    by && `by=${by}`,
    hasLines && 'lines',
    hasTraffic && 'traffic',
  ];
  return `#${parts.filter(Boolean).join('&')}`;
}

export function fromHash(hash: string): Address {
  const [first = '', ...rest] = hash.replace(/^#/, '').split('&');
  const view = viewFrom(first);
  const more = new URLSearchParams((view ? rest : [first, ...rest]).join('&'));
  const place = (key: string): Place | null => {
    const found = /^(-?\d+\.?\d*),(-?\d+\.?\d*)$/.exec(more.get(key) ?? '');
    if (!found) return null;
    const at = { lat: Number(found[1]), lng: Number(found[2]) };
    return isInside(at) ? at : null;
  };
  const by = WAYS_TO_GO.find((mode) => mode === more.get('by')) ?? null;
  return {
    ...NOTHING,
    view,
    from: place('from'),
    to: place('to'),
    by,
    hasLines: more.has('lines'),
    hasTraffic: more.has('traffic'),
  };
}

function viewFrom(text: string): ViewPoint | null {
  const found = /^(-?\d+\.?\d*),(-?\d+\.?\d*),(\d+)m,(-?\d+),(\d+)$/.exec(text);
  if (!found) return null;
  const [lat = 0, lng = 0, distanceM = 0, bearingDeg = 0, pitchDeg = 0] = found
    .slice(1)
    .map(Number);
  // An address from another part of the world would only show the edge of this map.
  return isInside({ lat, lng }) ? { lat, lng, distanceM, bearingDeg, pitchDeg } : null;
}

/** A round length for the scale bar, at most `mostPx` wide. */
export function scaleFor(metresPerPx: number, mostPx: number): { metres: number; px: number } {
  const most = metresPerPx * mostPx;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = power * ([5, 2, 1].find((step) => step * power <= most) ?? 1);
  return { metres, px: metres / metresPerPx };
}
