import type { Coordinates } from '@kitnidoor/shared';
import { loadConfig } from '../config.ts';
import { insertRoute, listRoutes } from '../repositories/routes.ts';
import { connect } from './client.ts';
import sample from './sample-route.json' with { type: 'json' };

const config = loadConfig();
if (config.NODE_ENV === 'production') {
  throw new Error('Refusing to add sample data to production.');
}

const connection = await connect(config.DATABASE_URL);
await connection.migrate();
if ((await listRoutes(connection.db)).length > 0) {
  console.log('There are routes already. Nothing was changed.');
} else {
  await insertRoute(connection.db, {
    name: sample.name,
    code: sample.code,
    color: sample.color,
    path: sample.path as Coordinates[],
    stops: sample.stops as { name: string; location: Coordinates }[],
  });
  console.log(`Added "${sample.name}".`);
}
await connection.close();
