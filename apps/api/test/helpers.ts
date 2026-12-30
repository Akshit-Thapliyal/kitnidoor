import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { connect, type Database } from '../src/db/client.ts';

export const DRIVER_TOKEN = 'test-driver-token-1234';

export interface TestContext {
  app: FastifyInstance;
  db: Database;
  close: () => Promise<void>;
}

/** Uses PostgreSQL inside Node, or a new database on a real server when CI provides one. */
async function testDatabaseUrl(): Promise<string> {
  const serverUrl = process.env.TEST_DATABASE_URL;
  if (!serverUrl) return 'pglite:memory';
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const client = new pg.Client(serverUrl);
  await client.connect();
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.href;
}

export async function startTestApp(): Promise<TestContext> {
  const config = loadConfig({ NODE_ENV: 'test', DRIVER_TOKEN, LOG_LEVEL: 'silent' });
  const connection = await connect(await testDatabaseUrl());
  await connection.migrate();
  const app = await buildApp(connection.db, config);
  return {
    app,
    db: connection.db,
    close: async () => {
      await app.close();
      await connection.close();
    },
  };
}
