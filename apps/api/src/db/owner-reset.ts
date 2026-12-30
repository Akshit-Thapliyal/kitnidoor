// Usage: npm run owner:reset -- --email owner@school.in --site https://kitnidoor.example
// For an owner who is locked out. It needs access to the database, which is the proof of identity.
import { parseArgs } from 'node:util';
import { loadConfig } from '../config.ts';
import { findUserByEmail } from '../repositories/accounts.ts';
import { issueResetLink } from '../services/members.ts';
import { connect } from './client.ts';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    site: { type: 'string', default: 'http://localhost:5173' },
  },
});
if (!values.email) throw new Error('Give the account: --email owner@school.in');

const { db, close } = await connect(loadConfig().DATABASE_URL);
const user = await findUserByEmail(db, values.email.trim().toLowerCase());
if (user) {
  const { token } = await issueResetLink(db, null, user.id);
  console.log(`Works once, for 24 hours:\n${values.site}/reset#${token}`);
} else {
  console.error('No account has this email.');
  process.exitCode = 1;
}
await close();
