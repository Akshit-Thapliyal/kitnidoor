import type { Point } from '@kitnidoor/map';
import type { Costs } from './costs.ts';
import { Heap } from './heap.ts';
import type { Network } from './network.ts';
import { shareUntil, type Path } from './search.ts';
import type { OnRoad, RoadIndex } from './snap.ts';

/** One position from a phone. */
export interface Fix {
  at: Point;
  timeS: number;
  /** The phone's own guess of its error. */
  accuracyM: number;
}
/** A fix on the road where it belongs. */
export interface Placed extends OnRoad {
  timeS: number;
  way: number;
  /** Metres driven since the first fix of the piece. */
  drivenM: number;
}
/** A part of a ride without holes. */
export interface Matched {
  path: Path;
  placed: Placed[];
}

/** Closer together than this, two fixes say more about the error than about the movement. */
const LEAST_STEP_M = 12;
const LEAST_REACH_M = 45;
const MOST_REACH_M = 120;
const MOST_CANDIDATES = 12;
/** Real errors are larger than phones think between houses, and never nothing. */
const LEAST_ERROR_M = 6;
const MOST_ERROR_M = 40;
/**
 * How fast trust falls when the way by road is longer than the straight line, in metres. People
 * rarely drive a detour between two fixes.
 */
const DETOUR_M = 30;
/**
 * The error of a phone drifts slowly. Two fixes a second apart share the same error, so the second
 * one says almost nothing new. Only after this time does a fix count in full.
 */
const FRESH_AFTER_S = 60;
/** Turning around in the middle of a road happens, but is rare. */
const TURN_BACK_M = 120;
/** Nobody drives faster in this valley. A fix that would need it is an error of the phone. */
const FASTEST_MPS = 38;
/** After a silence this long, nobody knows which way was taken. */
const LONGEST_SILENCE_S = 240;

interface Candidate extends OnRoad {
  way: number;
  /** Metres from the start of the way, in the direction of driving. */
  passedM: number;
}
interface State {
  candidate: Candidate;
  score: number;
  /** Index in the step before, or -1. */
  before: number;
  /** Ways driven since the step before, without the first and with the last. */
  through: number[];
  movedM: number;
}

/**
 * Finds the roads that a ride really took. A single fix can lie nearest to the wrong road, for
 * example to the service road beside a highway. So we look at the ride as a whole: each fix has
 * several candidates, and the best chain of candidates wins (a hidden Markov model, solved with
 * the Viterbi algorithm). A candidate is good if it is close to the fix. A step from one to the
 * next is good if the way by road is about as long as the straight line between the fixes.
 */
export class Matcher {
  readonly #net: Network;
  readonly #index: RoadIndex;
  readonly #costs: Costs;
  readonly #reach: Reach;

  /** `costs` says which roads may be driven. */
  constructor(net: Network, index: RoadIndex, costs: Costs) {
    this.#net = net;
    this.#index = index;
    this.#costs = costs;
    this.#reach = new Reach(net, costs);
  }

  match(fixes: readonly Fix[]): Matched[] {
    const pieces: Matched[] = [];
    let steps: { fix: Fix; states: State[] }[] = [];
    const finish = () => {
      const piece = this.#follow(steps);
      if (piece) pieces.push(piece);
      steps = [];
    };
    for (const fix of thinned(fixes)) {
      const candidates = this.#candidates(fix);
      if (candidates.length === 0) continue;
      const last = steps.at(-1);
      if (last) {
        const states = this.#connect(last, fix, candidates);
        if (states.length > 0) {
          steps.push({ fix, states });
          continue;
        }
        finish();
      }
      steps.push({
        fix,
        states: candidates.map((candidate) => ({
          candidate,
          score: nearness(candidate, fix),
          before: -1,
          through: [],
          movedM: 0,
        })),
      });
    }
    finish();
    return pieces;
  }

  #candidates({ at, accuracyM }: Fix): Candidate[] {
    const { ways } = this.#costs;
    const isOpen = (road: number) => ways[road * 2]! < Infinity || ways[road * 2 + 1]! < Infinity;
    const reachM = Math.min(MOST_REACH_M, Math.max(LEAST_REACH_M, accuracyM * 3));
    return this.#index
      .within(at, reachM, isOpen)
      .slice(0, MOST_CANDIDATES)
      .flatMap((on) =>
        [on.road * 2, on.road * 2 + 1]
          .filter((way) => ways[way]! < Infinity)
          .map((way) => ({
            ...on,
            way,
            passedM: shareUntil(this.#net, way, on.alongM) * this.#net.lengthM[on.road]!,
          })),
      );
  }

  /** The best way to reach each candidate from any candidate of the step before. */
  #connect(last: { fix: Fix; states: State[] }, fix: Fix, candidates: Candidate[]): State[] {
    const straightM = Math.hypot(fix.at[0] - last.fix.at[0], fix.at[1] - last.fix.at[1]);
    const seconds = fix.timeS - last.fix.timeS;
    if (seconds > LONGEST_SILENCE_S) return [];
    const errorM = errorOf(fix) + errorOf(last.fix);
    // Far more than the straight line is allowed for bends, but not everything.
    const mostM = Math.min(straightM * 2.5 + 250, seconds * FASTEST_MPS + 2 * errorM + 60);
    const best = candidates.map((): Omit<State, 'candidate'> => ({
      score: -Infinity,
      before: -1,
      through: [],
      movedM: 0,
    }));
    for (const [before, { candidate: from, score }] of last.states.entries()) {
      if (score === -Infinity) continue;
      this.#reach.from(from.way, this.#net.lengthM[from.road]! - from.passedM, mostM);
      for (const [index, to] of candidates.entries()) {
        const onward = to.way === from.way ? to.passedM - from.passedM : -Infinity;
        // A phone may seem to roll back a little while the bus waits.
        const isHere = onward >= -errorM;
        const movedM = isHere ? Math.max(0, onward) : this.#reach.to(to.way) + to.passedM;
        if (movedM > mostM) continue;
        const total = score - Math.abs(movedM - straightM) / DETOUR_M;
        const known = best[index]!;
        if (total <= known.score) continue;
        best[index] = { score: total, before, through: [], movedM };
        if (!isHere) best[index].through = this.#reach.waysTo(to.way);
      }
    }
    const news = Math.min(1, seconds / FRESH_AFTER_S);
    return candidates.flatMap((candidate, index) => {
      const state = best[index]!;
      if (state.score === -Infinity) return [];
      return [{ ...state, candidate, score: state.score + nearness(candidate, fix) * news }];
    });
  }

  /** Walks back from the best end. */
  #follow(steps: readonly { fix: Fix; states: State[] }[]): Matched | null {
    const end = steps.at(-1);
    if (!end || steps.length < 2) return null;
    let at = end.states.reduce(
      (best, { score }, index, all) => (score > (all[best]?.score ?? -Infinity) ? index : best),
      0,
    );
    const chosen: { state: State; fix: Fix }[] = [];
    for (let step = steps.length - 1; step >= 0; step--) {
      const { fix, states } = steps[step]!;
      const state = states[at]!;
      chosen.push({ state, fix });
      at = state.before;
    }
    chosen.reverse();
    const first = chosen[0]!.state.candidate;
    const last = chosen.at(-1)!.state.candidate;
    const ways = [first.way];
    const placed: Placed[] = [];
    let drivenM = 0;
    for (const { state, fix } of chosen) {
      const { road, at, alongM, awayM, way } = state.candidate;
      ways.push(...state.through);
      drivenM += state.movedM;
      placed.push({ road, at, alongM, awayM, way, timeS: fix.timeS, drivenM });
    }
    const seconds = (placed.at(-1)?.timeS ?? 0) - (placed[0]?.timeS ?? 0);
    return { path: { ways, seconds, from: first, to: last }, placed };
  }
}

const errorOf = ({ accuracyM }: Fix) => Math.min(MOST_ERROR_M, Math.max(LEAST_ERROR_M, accuracyM));
/** Errors of a phone follow a bell curve: small ones are common, and large ones very rare. */
const nearness = ({ awayM }: OnRoad, fix: Fix) => -0.5 * (awayM / errorOf(fix)) ** 2;

/** Leaves out fixes that stand still or jump, and keeps the first and the last. */
export function thinned(fixes: readonly Fix[]): Fix[] {
  const kept: Fix[] = [];
  const sorted = fixes.toSorted((a, b) => a.timeS - b.timeS);
  for (const [index, fix] of sorted.entries()) {
    const last = kept.at(-1);
    if (last) {
      const movedM = Math.hypot(fix.at[0] - last.at[0], fix.at[1] - last.at[1]);
      const seconds = fix.timeS - last.timeS;
      const errorM = errorOf(fix) + errorOf(last);
      if (seconds <= 0 || movedM - errorM > seconds * FASTEST_MPS) continue;
      const isEnd = index === sorted.length - 1;
      // Where a bus stands still matters for its stops. One fix at the start and one at the end
      // of the wait are enough.
      if (movedM < LEAST_STEP_M && seconds < 10 && !isEnd) continue;
    }
    kept.push(fix);
  }
  return kept;
}

/** Metres by road from the end of one way to the starts of those around it. */
class Reach {
  readonly #net: Network;
  readonly #costs: Costs;
  readonly #heap = new Heap();
  readonly #metres: Float64Array;
  readonly #before: Int32Array;
  readonly #round: Uint32Array;
  #rounds = 0;
  #origin = -1;

  constructor(net: Network, costs: Costs) {
    this.#net = net;
    this.#costs = costs;
    this.#metres = new Float64Array(net.roadCount * 2);
    this.#before = new Int32Array(net.roadCount * 2);
    this.#round = new Uint32Array(net.roadCount * 2);
  }

  from(way: number, leftM: number, mostM: number): void {
    this.#rounds++;
    this.#origin = way;
    this.#heap.clear();
    this.#leave(way, leftM, mostM);
    while (this.#heap.size > 0) {
      const startM = this.#heap.least;
      const next = this.#heap.pop();
      if (startM > this.#metres[next]!) continue;
      this.#leave(next, startM + this.#net.lengthM[next >> 1]!, mostM);
    }
  }

  /** Marks the ways after `way`, whose end is `endM` metres away. */
  #leave(way: number, endM: number, mostM: number): void {
    if (endM > mostM) return;
    const { head, leaving, leavingAt } = this.#net;
    const junction = head[way]!;
    for (let at = leavingAt[junction]!; at < leavingAt[junction + 1]!; at++) {
      const next = leaving[at]!;
      if (this.#costs.ways[next] === Infinity) continue;
      const metres = endM + (next === (way ^ 1) ? TURN_BACK_M : 0);
      if (this.#round[next] === this.#rounds && this.#metres[next]! <= metres) continue;
      this.#round[next] = this.#rounds;
      this.#metres[next] = metres;
      this.#before[next] = way;
      this.#heap.push(metres, next);
    }
  }

  /** Metres to the start of a way, or Infinity. */
  to(way: number): number {
    return this.#round[way] === this.#rounds ? this.#metres[way]! : Infinity;
  }

  /** The ways after the origin, up to and with `way`. */
  waysTo(way: number): number[] {
    const ways = [way];
    for (let at = this.#before[way]!; at !== this.#origin; at = this.#before[at]!) ways.push(at);
    return ways.reverse();
  }
}
