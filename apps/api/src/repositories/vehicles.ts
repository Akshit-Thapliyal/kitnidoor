import type { Vehicle, VehicleUpdate } from '@kitnidoor/shared';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { vehicles } from '../db/schema.ts';

const columns = {
  id: vehicles.id,
  label: vehicles.label,
  archived: sql<boolean>`${vehicles.archivedAt} IS NOT NULL`,
};

export function listVehicles(db: Database, orgId: string): Promise<Vehicle[]> {
  return db
    .select(columns)
    .from(vehicles)
    .where(eq(vehicles.orgId, orgId))
    .orderBy(asc(columns.archived), asc(vehicles.label), asc(vehicles.id));
}

export async function countVehicles(db: Database, orgId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(vehicles)
    .where(and(eq(vehicles.orgId, orgId), isNull(vehicles.archivedAt)));
  return row?.total ?? 0;
}

export async function findVehicle(db: Database, orgId: string, id: string) {
  const [vehicle] = await db
    .select(columns)
    .from(vehicles)
    .where(and(eq(vehicles.orgId, orgId), eq(vehicles.id, id)));
  return vehicle;
}

/** Is another vehicle in use with this name, ignoring letter case? */
export async function isLabelTaken(db: Database, orgId: string, label: string, exceptId?: string) {
  const rows = await db
    .select({ id: vehicles.id })
    .from(vehicles)
    .where(
      and(
        eq(vehicles.orgId, orgId),
        isNull(vehicles.archivedAt),
        sql`lower(${vehicles.label}) = lower(${label})`,
      ),
    );
  return rows.some((row) => row.id !== exceptId);
}

export async function insertVehicle(db: Database, orgId: string, label: string) {
  const [vehicle] = await db.insert(vehicles).values({ orgId, label }).returning(columns);
  return vehicle;
}

export async function updateVehicle(
  db: Database,
  orgId: string,
  id: string,
  { label, archived }: VehicleUpdate,
) {
  const [vehicle] = await db
    .update(vehicles)
    .set({
      ...(label !== undefined && { label }),
      ...(archived !== undefined && { archivedAt: archived ? new Date() : null }),
    })
    .where(and(eq(vehicles.orgId, orgId), eq(vehicles.id, id)))
    .returning(columns);
  return vehicle;
}
