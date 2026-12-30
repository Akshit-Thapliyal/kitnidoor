import type { Coordinates } from '@kitnidoor/shared';
import { sql, type SQL } from 'drizzle-orm';
import { customType, type AnyPgColumn } from 'drizzle-orm/pg-core';

// Drizzle has no line type. PostGIS converts to and from GeoJSON, so we never parse its binary format.
export const point = customType<{ data: Coordinates }>({
  dataType: () => 'geometry(Point,4326)',
  toDriver: ([lng, lat]) => sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`,
});

export const lineString = customType<{ data: Coordinates[] }>({
  dataType: () => 'geometry(LineString,4326)',
  toDriver: (coordinates) =>
    sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify({ type: 'LineString', coordinates })}), 4326)`,
});

function readCoordinates<T>(column: AnyPgColumn): SQL<T> {
  return sql<T>`ST_AsGeoJSON(${column})`.mapWith(
    (value: string): T => (JSON.parse(value) as { coordinates: T }).coordinates,
  );
}

export const readPoint = (column: AnyPgColumn) => readCoordinates<Coordinates>(column);
export const readLine = (column: AnyPgColumn) => readCoordinates<Coordinates[]>(column);
