import type { MapLine } from './format.ts';
import type { Point } from './projection.ts';

/** Place, direction as east and north, and a random number for each car. */
export const NUMBERS_PER_CAR = 5;
const SPEEDS_M_PER_S: Partial<Record<MapLine['kind'], number>> = {
  trunk: 17,
  primary: 13,
  secondary: 11,
  tertiary: 9,
};
/** India drives on the left. */
const LEFT_OF_MIDDLE_M: Partial<Record<MapLine['kind'], number>> = {
  trunk: 4.5,
  primary: 3.6,
  secondary: 3,
  tertiary: 2.2,
};

interface Road {
  points: readonly Point[];
  /** Metres from the start to each point. */
  passedM: number[];
  lengthM: number;
  speed: number;
  asideM: number;
}
interface Car {
  road: number;
  atM: number;
  isForward: boolean;
  chance: number;
}
const joint = ([x, y]: Point) => `${Math.round(x)},${Math.round(y)}`;

/**
 * Invented cars that make the map feel alive. They are decoration and the page says so: nothing
 * here knows about real traffic. Cars stay on the main roads and turn into the next one at its end.
 */
export class Traffic {
  readonly #roads: Road[] = [];
  /** Which roads meet at a place. */
  readonly #joints = new Map<string, number[]>();
  /** Roads by squares of one kilometre, to find those near the reader. */
  readonly #squares = new Map<string, number[]>();
  readonly #random: () => number;
  #cars: Car[] = [];
  #out = new Float32Array(0);

  constructor(lines: readonly MapLine[], random: () => number = Math.random) {
    this.#random = random;
    for (const { kind, points } of lines) {
      const speed = SPEEDS_M_PER_S[kind];
      const [first, last] = [points[0], points.at(-1)];
      if (!speed || !first || !last) continue;
      const passedM = [0];
      for (const [index, to] of points.slice(1).entries()) {
        const from = points[index] ?? to;
        passedM.push((passedM.at(-1) ?? 0) + Math.hypot(to[0] - from[0], to[1] - from[1]));
      }
      const lengthM = passedM.at(-1) ?? 0;
      if (lengthM < 5) continue;
      const road = this.#roads.length;
      this.#roads.push({ points, passedM, lengthM, speed, asideM: LEFT_OF_MIDDLE_M[kind] ?? 2 });
      for (const end of [first, last]) {
        const key = joint(end);
        this.#joints.set(key, [...(this.#joints.get(key) ?? []), road]);
      }
      const squares = new Set(
        points.map(([x, y]) => `${Math.floor(x / 1000)},${Math.floor(y / 1000)}`),
      );
      for (const square of squares) {
        const there = this.#squares.get(square);
        if (there) there.push(road);
        else this.#squares.set(square, [road]);
      }
    }
  }

  /** Moves all cars and returns them. Cars that are too far away start again near the reader. */
  step(passedS: number, x: number, y: number, radiusM: number, wanted: number): Float32Array {
    const near: number[] = [];
    for (let column = Math.floor((x - radiusM) / 1000); column <= (x + radiusM) / 1000; column++) {
      for (let row = Math.floor((y - radiusM) / 1000); row <= (y + radiusM) / 1000; row++) {
        near.push(...(this.#squares.get(`${column},${row}`) ?? []));
      }
    }
    if (near.length === 0) return this.#out.subarray(0, 0);
    if (this.#out.length < wanted * NUMBERS_PER_CAR) {
      this.#out = new Float32Array(wanted * NUMBERS_PER_CAR);
    }
    while (this.#cars.length < wanted) this.#cars.push(this.#start(near));
    this.#cars.length = wanted;
    for (const [index, old] of this.#cars.entries()) {
      let car = old;
      const road = this.#roads[car.road];
      if (road)
        car.atM += (car.isForward ? 1 : -1) * road.speed * (0.8 + 0.4 * car.chance) * passedS;
      if (road && (car.atM < 0 || car.atM > road.lengthM)) this.#turn(car, road);
      const [px, py] = this.#place(car);
      if (Math.max(Math.abs(px - x), Math.abs(py - y)) > radiusM * 1.25) {
        car = this.#start(near);
        this.#cars[index] = car;
      }
      this.#out.set(this.#place(car), index * NUMBERS_PER_CAR);
    }
    return this.#out.subarray(0, wanted * NUMBERS_PER_CAR);
  }

  #start(near: readonly number[]): Car {
    // A long road gets more cars than a short one.
    let road = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      const candidate = near[Math.floor(this.#random() * near.length)] ?? 0;
      const longer = this.#roads[candidate]?.lengthM ?? 0;
      if (attempt === 0 || longer > (this.#roads[road]?.lengthM ?? 0)) road = candidate;
    }
    return {
      road,
      atM: this.#random() * (this.#roads[road]?.lengthM ?? 0),
      isForward: this.#random() < 0.5,
      chance: this.#random(),
    };
  }

  #turn(car: Car, road: Road): void {
    const end = road.points.at(car.isForward ? -1 : 0);
    const others = end
      ? (this.#joints.get(joint(end)) ?? []).filter((other) => other !== car.road)
      : [];
    const next = others[Math.floor(this.#random() * others.length)];
    const nextRoad = next === undefined ? undefined : this.#roads[next];
    if (next === undefined || !nextRoad || !end) {
      car.isForward = !car.isForward;
      car.atM = Math.min(road.lengthM, Math.max(0, car.atM));
      return;
    }
    const start = nextRoad.points[0];
    car.isForward = start !== undefined && joint(start) === joint(end);
    car.road = next;
    car.atM = car.isForward ? 0 : nextRoad.lengthM;
  }

  #place(car: Car): [number, number, number, number, number] {
    const road = this.#roads[car.road];
    if (!road) return [0, 0, 1, 0, 0];
    let index = 1;
    while (index < road.passedM.length - 1 && (road.passedM[index] ?? 0) < car.atM) index++;
    const [from, to] = [road.points[index - 1] ?? [0, 0], road.points[index] ?? [0, 0]];
    const startM = road.passedM[index - 1] ?? 0;
    const lengthM = Math.max(0.01, (road.passedM[index] ?? 0) - startM);
    const share = Math.min(1, Math.max(0, (car.atM - startM) / lengthM));
    const way = car.isForward ? 1 : -1;
    const [dx, dy] = [((to[0] - from[0]) / lengthM) * way, ((to[1] - from[1]) / lengthM) * way];
    return [
      from[0] + (to[0] - from[0]) * share - dy * road.asideM,
      from[1] + (to[1] - from[1]) * share + dx * road.asideM,
      dx,
      dy,
      car.chance,
    ];
  }
}
