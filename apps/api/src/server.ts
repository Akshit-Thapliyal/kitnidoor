import { parseArgs } from 'node:util';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connect } from './db/client.ts';

const config = loadConfig();
const connection = await connect(config.DATABASE_URL);
await connection.migrate();
const app = await buildApp(connection.db, config);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app
      .close()
      .then(() => connection.close())
      .then(() => process.exit(0));
  });
}

// Tools that start the web and API together may set one PORT for both, so --port wins.
const { values } = parseArgs({ options: { port: { type: 'string' } } });
await app.listen({
  port: Number(values.port ?? config.PORT),
  // On a laptop, stay invisible to others on the same Wi-Fi.
  host: config.NODE_ENV === 'production' ? '0.0.0.0' : 'localhost',
});
