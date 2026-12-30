import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { ROLES } from '@kitnidoor/shared';
import { lineString, point } from './geo.ts';

const id = () => uuid('id').primaryKey().defaultRandom();
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable('users', {
  id: id(),
  name: text('name').notNull(),
  /** Always lower case, so one address cannot make two accounts. */
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const organizations = pgTable(
  'organizations',
  {
    id: id(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['school', 'other'] }).notNull(),
    visibility: text('visibility', { enum: ['public', 'private'] })
      .notNull()
      .default('private'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('organizations_kind', sql`${table.kind} IN ('school', 'other')`),
    check('organizations_visibility', sql`${table.visibility} IN ('public', 'private')`),
    // Children ride school buses. The database itself refuses a public school workspace.
    check('schools_are_private', sql`${table.kind} <> 'school' OR ${table.visibility} = 'private'`),
  ],
);

const orgId = () =>
  uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });
const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

export const memberships = pgTable(
  'memberships',
  {
    orgId: orgId(),
    userId: userId(),
    role: text('role', { enum: ROLES }).notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId] }),
    index('memberships_user_idx').on(table.userId),
    check(
      'memberships_role',
      sql`${table.role} IN ('owner', 'dispatcher', 'driver', 'parent', 'viewer')`,
    ),
  ],
);

/** Only hashes are stored, so a leaked database cannot be used to sign in. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: userId(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)],
);

export const oneTimeLinks = pgTable(
  'one_time_links',
  {
    tokenHash: text('token_hash').primaryKey(),
    purpose: text('purpose', { enum: ['invite', 'reset'] }).notNull(),
    /** Empty only for a reset made with the owner recovery command. */
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ROLES }),
    /** Whose password a reset link changes. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (table) => [
    check(
      'one_time_links_complete',
      sql`(${table.purpose} = 'invite' AND ${table.orgId} IS NOT NULL AND ${table.role} IS NOT NULL)
        OR (${table.purpose} = 'reset' AND ${table.userId} IS NOT NULL)`,
    ),
  ],
);

export const routes = pgTable(
  'routes',
  {
    id: id(),
    orgId: orgId(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    color: text('color').notNull(),
    path: lineString('path').notNull(),
    lengthM: doublePrecision('length_m').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [index('routes_org_idx').on(table.orgId)],
);

export const stops = pgTable(
  'stops',
  {
    id: id(),
    orgId: orgId(),
    name: text('name').notNull(),
    location: point('location').notNull(),
  },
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
