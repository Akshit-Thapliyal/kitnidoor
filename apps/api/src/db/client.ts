import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { drizzle as drizzlePostgres } from 'drizzle-orm/node-postgres';
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.ts';

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseConnection {
  db: Database;
  migrate: () => Promise<void>;
  close: () => Promise<void>;
}

const repoRoot = path.resolve(import.meta.dirname, '../../../..');
const migrationsFolder = path.resolve(import.meta.dirname, '../../drizzle');

/**
 * `postgres://...` connects to a server (Neon in production).
 * `pglite:<folder>` runs PostgreSQL inside this process, so a laptop needs nothing installed.
 * `pglite:memory` is the same, but is thrown away on close (used by tests).
 */
export async function connect(url: string): Promise<DatabaseConnection> {
  if (url.startsWith('pglite:')) {
    const location = url.slice('pglite:'.length);
    let dataDir = 'memory://';
    if (location !== 'memory') {
      dataDir = path.resolve(repoRoot, location);
      mkdirSync(dataDir, { recursive: true });
    }
    const client = await PGlite.create({ dataDir, extensions: { postgis } });
    const db = drizzlePglite({ client, schema });
    return {
      db,
      migrate: () => migratePglite(db, { migrationsFolder }),
      close: () => client.close(),
    };
  }

  const pool = new pg.Pool({ connectionString: url, max: 5 });
  // Neon closes idle connections. Without this listener that would crash the server.
  pool.on('error', () => undefined);
  const db = drizzlePostgres({ client: pool, schema });
  return {
    db,
    migrate: () => migratePostgres(db, { migrationsFolder }),
    close: () => pool.end(),
  };
}
