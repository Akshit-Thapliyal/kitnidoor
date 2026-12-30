import { loadConfig } from '../config.ts';
import { findUserByEmail } from '../repositories/accounts.ts';
import {
  findOrganization,
  listMemberships,
  updateOrganization,
} from '../repositories/organizations.ts';
import { signUp } from '../services/accounts.ts';
import { addSampleRoute } from '../services/sample.ts';
import { connect } from './client.ts';

// A made-up account for local use only. This script refuses to run in production.
const SAMPLE_ACCOUNT = {
  name: 'Sample Owner',
  email: 'owner@example.test',
  password: 'sample-password',
  orgName: 'Sample Campus',
  kind: 'other',
} as const;

const config = loadConfig();
if (config.NODE_ENV === 'production') {
  throw new Error('Refusing to add sample data to production.');
}

const { db, migrate, close } = await connect(config.DATABASE_URL);
await migrate();
if (await findUserByEmail(db, SAMPLE_ACCOUNT.email)) {
  console.log('The sample account exists already. Nothing was changed.');
} else {
  const user = await signUp(db, SAMPLE_ACCOUNT);
  const [membership] = await listMemberships(db, user.id);
  const org = membership && (await findOrganization(db, membership.slug));
  if (!org) throw new Error('The sample workspace was not created');
  await updateOrganization(db, org.id, { visibility: 'public' });
  await addSampleRoute(db, org.id);
  console.log(
    `Added "${org.name}". Log in as ${user.email} (password in apps/api/src/db/seed.ts).`,
  );
}
await close();
