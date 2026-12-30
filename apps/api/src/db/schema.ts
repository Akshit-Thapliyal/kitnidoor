import {
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { lineString, point } from './geo.ts';

const id = () => uuid('id').primaryKey().defaultRandom();
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const routes = pgTable('routes', {
  id: id(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  color: text('color').notNull(),
  path: lineString('path').notNull(),
  lengthM: doublePrecision('length_m').notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const stops = pgTable(
  'stops',
  { id: id(), name: text('name').notNull(), location: point('location').notNull() },
  (table) => [index('stops_location_idx').using('gist', table.location)],
);

export const routeStops = pgTable(
  'route_stops',
  {
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'cascade' }),
    stopId: uuid('stop_id')
      .notNull()
      .references(() => stops.id),
    seq: integer('seq').notNull(),
    distanceM: doublePrecision('distance_m').notNull(),
  },
  (table) => [primaryKey({ columns: [table.routeId, table.seq] })],
);

export const positionPings = pgTable(
  'position_pings',
  {
    id: uuid('id').primaryKey(),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'cascade' }),
    location: point('location').notNull(),
    accuracyM: doublePrecision('accuracy_m').notNull(),
    recordedAt: timestamptz('recorded_at').notNull(),
    receivedAt: timestamptz('received_at').notNull().defaultNow(),
  },
  (table) => [index('position_pings_route_time_idx').on(table.routeId, table.recordedAt)],
);
