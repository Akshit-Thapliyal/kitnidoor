import bindings from 'gtfs-realtime-bindings';

export interface VehicleRow {
  vehicle: string;
  route: string;
  trip: string;
  stopSequence: number | null;
  lng: number;
  lat: number;
  /** Seconds since 1970, from the bus's own GPS. */
  at: number;
}

/** Turns one download of the public feed into rows for the chosen routes. */
export function parseFeed(bytes: Uint8Array, routeIds: ReadonlySet<string>): VehicleRow[] {
  const feed = bindings.transit_realtime.FeedMessage.decode(bytes);
  return feed.entity.flatMap(({ id, vehicle }) => {
    const trip = vehicle?.trip;
    if (!vehicle?.position || !vehicle.timestamp || !trip?.tripId || !trip.routeId) return [];
    if (!routeIds.has(trip.routeId)) return [];
    return [
      {
        vehicle: vehicle.vehicle?.id ?? id,
        route: trip.routeId,
        trip: trip.tripId,
        // The library reads a missing number as 0, which would look like the first stop.
        stopSequence: Object.hasOwn(vehicle, 'currentStopSequence')
          ? (vehicle.currentStopSequence ?? null)
          : null,
        lng: Number(vehicle.position.longitude.toFixed(6)),
        lat: Number(vehicle.position.latitude.toFixed(6)),
        at: Number(vehicle.timestamp),
      },
    ];
  });
}

/** The feed repeats a bus until it reports again. This keeps only positions not seen before. */
export class NewRowsFilter {
  readonly #lastSeenAt = new Map<string, number>();

  keepNew(rows: VehicleRow[]): VehicleRow[] {
    return rows.filter((row) => {
      if ((this.#lastSeenAt.get(row.vehicle) ?? 0) >= row.at) return false;
      this.#lastSeenAt.set(row.vehicle, row.at);
      return true;
    });
  }
}

/** The recording file for a moment, by date in India. */
export function fileNameFor(time: Date): string {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(time);
  return `${date}.jsonl.gz`;
}
