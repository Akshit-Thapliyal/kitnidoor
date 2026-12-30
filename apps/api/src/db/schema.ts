import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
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
    /** The routes a parent will see. Empty for other roles. */
    lineIds: uuid('line_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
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
    /** The same for every version of a route, so links and parent access survive an edit. */
    lineId: uuid('line_id').notNull().defaultRandom(),
    status: text('status', { enum: ['draft', 'published', 'retired'] })
      .notNull()
      .default('draft'),
    name: text('name').notNull(),
    code: text('code').notNull(),
    color: text('color').notNull(),
    /** Empty until the first points of a draft are drawn. */
    path: lineString('path'),
    lengthM: doublePrecision('length_m').notNull().default(0),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('routes_org_idx').on(table.orgId),
    // At most one published version and one draft of each route, whatever the code does.
    uniqueIndex('routes_one_published')
      .on(table.lineId)
      .where(sql`status = 'published'`),
    uniqueIndex('routes_one_draft')
      .on(table.lineId)
      .where(sql`status = 'draft'`),
    check('routes_status', sql`${table.status} IN ('draft', 'published', 'retired')`),
    check(
      'routes_published_have_path',
      sql`${table.status} = 'draft' OR ${table.path} IS NOT NULL`,
    ),
  ],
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
    /** Empty while a draft's stops do not fit its line. */
    distanceM: doublePrecision('distance_m'),
    /** Planned time from leaving the first stop to reaching this one. */
    plannedOffsetS: integer('planned_offset_s'),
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

export const departures = pgTable(
  'departures',
  {
    id: id(),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'cascade' }),
    /** 1 is Monday and 7 is Sunday. */
    weekdays: integer('weekdays').array().notNull(),
    localTime: time('local_time').notNull(),
  },
  (table) => [index('departures_route_idx').on(table.routeId)],
);

export const vehicles = pgTable(
  'vehicles',
  {
    id: id(),
    orgId: orgId(),
    label: text('label').notNull(),
    archivedAt: timestamptz('archived_at'),
  },
  (table) => [
    // An archived bus gives its name back, for example when a school replaces "Bus 4".
    uniqueIndex('vehicles_label_in_use')
      .on(table.orgId, sql`lower(${table.label})`)
      .where(sql`archived_at IS NULL`),
  ],
);

/** Which routes a parent may see. Leaving the workspace removes these too. */
export const routeAccess = pgTable(
  'route_access',
  {
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    lineId: uuid('line_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId, table.lineId] }),
    foreignKey({
      columns: [table.orgId, table.userId],
      foreignColumns: [memberships.orgId, memberships.userId],
    }).onDelete('cascade'),
  ],
);
