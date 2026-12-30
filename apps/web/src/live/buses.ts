import {
  freshnessOf,
  type Coordinates,
  type Freshness,
  type LiveLine,
  type LiveTrip,
} from '@kitnidoor/shared';

/** A bus as it is right now, some seconds after the server described it. */
export interface Bus {
  id: string;
  vehicle: string;
  freshness: Freshness;
  /** Seconds since its last point, or null before the first one. */
  ageS: number | null;
  /** Null when it is unknown or too old to show. */
  location: Coordinates | null;
  headingDeg: number | null;
  distanceM: number | null;
  isOffRoute: boolean;
}

export function busNow(
  trip: Pick<LiveTrip, 'id' | 'vehicle' | 'position' | 'distanceM' | 'isOffRoute'>,
  sinceS: number,
): Bus {
  const ageS = trip.position ? trip.position.ageS + sinceS : null;
  const freshness = freshnessOf(ageS ?? Infinity);
  const isKnown = freshness !== 'lost';
  return {
    id: trip.id,
    vehicle: trip.vehicle,
    freshness,
    ageS,
    location: isKnown ? (trip.position?.location ?? null) : null,
    headingDeg: trip.position?.headingDeg ?? null,
    distanceM: isKnown && !trip.isOffRoute ? trip.distanceM : null,
    isOffRoute: trip.isOffRoute,
  };
}

export interface Arrival {
  tripId: string;
  vehicle: string;
  etaS: number;
  earliestS: number;
  latestS: number;
  /** Be at the stop by then, and 9 of 10 buses are caught. */
  leaveS: number;
  isLive: boolean;
}

/** The buses still to come to a stop, the first one first. Times count down between updates. */
export function arrivalsAt({ trips }: LiveLine, stopId: string, sinceS: number): Arrival[] {
  return trips
    .flatMap((trip) => {
      const { freshness } = busNow(trip, sinceS);
      if (freshness === 'lost') return [];
      return trip.arrivals
        .filter((arrival) => arrival.stopId === stopId)
        .map(({ etaS, earliestS, latestS, leaveS }) => ({
          tripId: trip.id,
          vehicle: trip.vehicle,
          etaS: Math.max(0, etaS - sinceS),
          earliestS: Math.max(0, earliestS - sinceS),
          latestS: Math.max(0, latestS - sinceS),
          leaveS: Math.max(0, leaveS - sinceS),
          isLive: freshness === 'live',
        }));
    })
    .sort((a, b) => a.etaS - b.etaS);
}

/** True if a bus that is out now has been at this stop, and none is still to come. */
export const hasPassed = ({ trips }: LiveLine, stopId: string): boolean =>
  trips.some((trip) => trip.passed.some((stop) => stop.stopId === stopId)) &&
  !trips.some((trip) => trip.arrivals.some((arrival) => arrival.stopId === stopId));

/** Whole minutes. Rounded down, because being early at the stop is better than being late. */
export const minutesOf = (seconds: number) => Math.floor(seconds / 60);
