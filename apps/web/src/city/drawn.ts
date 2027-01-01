import { noteSpot, type MapFlow, type MapMark, type MapPath, type Point } from '@kitnidoor/map';
import type { Route } from '@kitnidoor/routing';
import type { Language, Translate } from '../i18n/index.tsx';
import { KIND_COLOURS, type CityLine } from './lines.ts';
import type { CityTrip } from './router.worker.ts';
import type { Busy, BusyRoads } from './usualTraffic.ts';
import { formatDuration, stopName } from './wording.ts';

/** What the map shows over its streets. */
export interface Drawn {
  paths: MapPath[];
  marks: MapMark[];
}
const PATH_COLOURS = {
  light: { chosen: '#00746f', other: '#7f9ea3' },
  dark: { chosen: '#45e0d0', other: '#5b8088' },
} as const;
export type Tone = 'light' | 'dark';

/** Slower is also wider, so that the colours are not needed to see it. The same as in city.css. */
const BUSY: Record<Busy, { colour: string; widthPx: number }> = {
  0: { colour: '#1c9c74', widthPx: 3 },
  1: { colour: '#f0a020', widthPx: 4.5 },
  2: { colour: '#d03a2b', widthPx: 6 },
};
export const drawBusy = (roads: readonly BusyRoads[]): MapFlow[] =>
  roads.map(({ busy, lines }) => ({ ...BUSY[busy], lines }));

/** Where the reader starts and wants to go. */
export function drawEnds(start: Point | null, goal: Point | null, tone: Tone): MapMark[] {
  const marks: MapMark[] = [];
  const colour = PATH_COLOURS[tone].chosen;
  if (start) marks.push({ at: start, kind: 'start', colour, label: '' });
  if (goal) marks.push({ at: goal, kind: 'end', colour: '#e4572e', label: '' });
  return marks;
}

/** The choices of a way, with their times. */
export function drawWays(
  routes: readonly Route[],
  chosen: number,
  isWalk: boolean,
  tone: Tone,
  t: Translate,
): MapPath[] {
  return routes.map((route, index) => {
    const isChosen = index === chosen;
    const others = routes.filter((other) => other !== route).map(({ line }) => line);
    return {
      id: String(index),
      line: route.line,
      colour: PATH_COLOURS[tone][isChosen ? 'chosen' : 'other'],
      style: isWalk && isChosen ? 'dots' : 'solid',
      isQuiet: !isChosen,
      note: { text: formatDuration(route.seconds, t), at: noteSpot(route.line, others) },
    };
  });
}

/** All lines quietly, or one line alone with its stops. */
export function drawLines(
  lines: readonly CityLine[],
  chosen: CityLine | null,
  tone: Tone,
  language: Language,
  t: Translate,
): Drawn {
  const shown = chosen ? [chosen] : lines;
  const paths = shown.map(({ id, kind, line }): MapPath => ({
    id,
    line,
    colour: KIND_COLOURS[tone][kind],
    style: 'solid',
    isQuiet: chosen === null,
  }));
  if (!chosen) return { paths, marks: [] };
  const colour = KIND_COLOURS[tone][chosen.kind];
  const last = chosen.stops.length - 1;
  // The ends come first, because names give way to the ones before them.
  const order = [0, last, ...Array.from({ length: last - 1 }, (_, index) => index + 1)];
  const marks = order.map((index): MapMark => {
    const stop = chosen.stops[index]!;
    const isEnd = index === 0 || index === last;
    const label = stop.name || isEnd ? stopName(stop, index, language, t) : '';
    return { at: stop.at, kind: 'stop', colour, label };
  });
  return { paths, marks };
}

/** Points of a line between two of its stops. */
export const between = ({ line, stops }: CityLine, board: number, alight: number): Point[] =>
  line.slice(stops[board]!.index, stops[alight]!.index + 1);

export function drawTrip(
  { legs }: CityTrip,
  lines: readonly CityLine[],
  tone: Tone,
  language: Language,
  t: Translate,
): Drawn {
  const paths: MapPath[] = [];
  const marks: MapMark[] = [];
  for (const [index, leg] of legs.entries()) {
    if (leg.kind === 'walk') {
      if (leg.lengthM < 15) continue;
      const line = leg.line;
      paths.push({
        id: `leg ${index}`,
        line,
        colour: PATH_COLOURS[tone].chosen,
        style: 'dots',
        isQuiet: false,
      });
      continue;
    }
    const line = lines[leg.route];
    if (!line) continue;
    const colour = KIND_COLOURS[tone][line.kind];
    const part = between(line, leg.board, leg.alight);
    const text = [t(`ride.${line.kind}`), line.sign].filter(Boolean).join(' ');
    const note = { text, at: part[part.length >> 1]! };
    paths.push({ id: `leg ${index}`, line: part, colour, style: 'solid', isQuiet: false, note });
    for (const at of [leg.board, leg.alight]) {
      const stop = line.stops[at]!;
      marks.push({ at: stop.at, kind: 'stop', colour, label: stopName(stop, at, language, t) });
    }
  }
  return { paths, marks };
}
