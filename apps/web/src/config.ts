import type { Coordinates } from '@kitnidoor/shared';

export const APP_NAME = 'KitniDoor';
/** Also used in dark mode, because the dark map is hard to read, above all in sunlight. */
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
/** Free and without a key, for light use. Run by FOSSGIS with OpenStreetMap data. */
export const ROUTING_URL = 'https://routing.openstreetmap.de/routed-car/route/v1/driving';
export const DELHI: Coordinates = [77.21, 28.63];
export const POLL_INTERVAL_MS = 5_000;
