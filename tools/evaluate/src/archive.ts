import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { cleanTimes, hasWrongPlace, type DropReason } from './clean.ts';
import { distanceBetweenM, type StopTimes } from '@kitnidoor/eta';

/** One commit of the archive, so that everybody measures the same data. */
const COMMIT = 'da688c6f38cd711013c5dc7670da685f72221e05';
const SOURCE = `https://raw.githubusercontent.com/reclaimchennai/apsrtc/${COMMIT}/data`;
const FOLDER = path.resolve(import.meta.dirname, '../../../data/apsrtc');

export const LEARN = ['2026-11-03', '2026-11-04', '2026-11-05'];
export const VALIDATE = ['2026-11-06', '2026-11-07'];
export const TEST = ['2026-11-08', '2026-11-09', '2026-11-10'];
const TYPES = new Set(['CITY ORDINARY', 'METRO EXPRESS']);
const MIN_TRIPS = 40;

export interface Trip {
  day: string;
  startMs: number;
  times: StopTimes[];
}
export interface Route {
  id: string;
  stops: { place: string; distanceM: number; plannedOffsetS: number }[];
  /** Where the stops are, for the straight lines of method A. */
  places: [number, number][];
  names: string[];
  trips: Trip[];
}

async function* readLines(file: string) {
  const target = path.join(FOLDER, path.basename(file));
  if (!existsSync(target)) {
    mkdirSync(FOLDER, { recursive: true });
    const response = await fetch(`${SOURCE}/${file}`);
    if (!response.ok || !response.body) throw new Error(`Could not download ${file}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(`${target}.part`));
    renameSync(`${target}.part`, target);
  }
  const lines = createInterface({ input: createReadStream(target).pipe(createGunzip()) });
  let isHeader = true;
  for await (const line of lines) {
    if (!isHeader) yield line.split(',');
    isHeader = false;
  }
}

async function readServiceTypes() {
  const types = new Map<string, string>();
  // The ID starts with the date, as in 03112026_0671_1_GOVERNORPET2.
  for await (const [id = '', , , , type = ''] of readLines('service_days.csv.gz'))
    types.set(id.slice(9), type);
  return types;
}

interface Row {
  place: string;
  name: string;
  position: [number, number];
  plannedMs: number;
  arrivedMs: number | null;
  departedMs: number | null;
}
const toMs = (text: string | undefined) => (text ? Date.parse(text) : null);

/** Reads every trip of the chosen kinds of service, one at a time. */
async function* readTrips(day: string, types: Map<string, string>) {
  let service = '';
  let rows: Row[] = [];
  // Place names could hold a comma, so the last columns are counted from the end.
  for await (const cells of readLines(`punctuality/${day}.csv.gz`)) {
    const id = cells[0] ?? '';
    if (id !== service) {
      if (rows.length > 0) yield rows;
      service = id;
      rows = [];
    }
    if (!TYPES.has(types.get(id) ?? '')) continue;
    const [lat, lng, planned, arrived, departed] = cells.slice(-8, -3);
    rows.push({
      place: cells[5] ?? '',
      name: cells.slice(6, -8).join(','),
      position: [Number(lng), Number(lat)],
      plannedMs: toMs(planned) ?? NaN,
      arrivedMs: toMs(arrived),
      departedMs: toMs(departed),
    });
  }
  if (rows.length > 0) yield rows;
}

export type Archive = Awaited<ReturnType<typeof readRoutes>>;

export async function readRoutes() {
  const types = await readServiceTypes();
  const routes = new Map<string, Route>();
  const dropped: Record<DropReason, number> = { fewStops: 0, wrongClock: 0, stopTimes: 0 };
  let tripCount = 0;
  const days = [...LEARN, ...VALIDATE, ...TEST];
  const perDay = await Promise.all(
    days.map(async (day) => {
      const trips: Row[][] = [];
      for await (const rows of readTrips(day, types)) trips.push(rows);
      return trips;
    }),
  );
  for (const [index, trips] of perDay.entries()) {
    for (const rows of trips) {
      const [first] = rows;
      const last = rows.at(-1);
      if (!first || !last) continue;
      const plannedS = (last.plannedMs - first.plannedMs) / 1000;
      if (rows.length < 5 || !(plannedS >= 20 * 60 && plannedS <= 150 * 60)) continue;
      tripCount += 1;
      const { times, reason, droppedTimes } = cleanTimes(rows);
      dropped.stopTimes += droppedTimes;
      if (reason) {
        dropped[reason] += 1;
        continue;
      }
      const id = rows.map(({ place }) => place).join('>');
      let route = routes.get(id);
      if (!route) {
        let distanceM = 0;
        route = {
          id,
          places: rows.map(({ position }) => position),
          names: rows.map(({ name }) => name),
          stops: rows.map((row, stop) => {
            const before = rows[stop - 1];
            if (before) distanceM += distanceBetweenM(before.position, row.position);
            return {
              place: row.place,
              distanceM,
              plannedOffsetS: (row.plannedMs - first.plannedMs) / 1000,
            };
          }),
          trips: [],
        };
        routes.set(id, route);
      }
      route.trips.push({ day: days[index] ?? '', startMs: first.plannedMs, times });
    }
  }
  const learnDays = new Set([...LEARN, ...VALIDATE]);
  const all = [...routes.values()];
  for (const { trips } of all) trips.sort((a, b) => a.startMs - b.startMs);
  const busy = all.filter(
    ({ trips }) => trips.filter(({ day }) => learnDays.has(day)).length >= MIN_TRIPS,
  );
  const chosen = busy.filter(({ stops }) => !hasWrongPlace(stops));
  chosen.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { all, chosen, tripCount, dropped, wrongPlaces: busy.length - chosen.length };
}
