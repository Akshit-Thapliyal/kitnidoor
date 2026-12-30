import { loadConfig } from '../config.ts';
import { connect } from './client.ts';

const connection = await connect(loadConfig().DATABASE_URL);
await connection.migrate();
await connection.close();
console.log('Database is up to date.');
