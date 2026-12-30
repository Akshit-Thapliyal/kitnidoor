import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let app: FastifyInstance;
beforeAll(async () => {
  context = await startTestApp();
  app = await buildApp(context.db, {
    NODE_ENV: 'production',
    PORT: 0,
    DATABASE_URL: 'unused',
    LOG_LEVEL: 'silent',
  });
});
afterAll(async () => {
  await app.close();
  await context.close();
});

/** As it arrives on Render: the visitor may write anything first, then come the real addresses. */
const logIn = async (faked: string, visitor: string, cloudflare: string) => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress: '10.237.27.71',
    headers: {
      host: 'kitnidoor.example',
      origin: 'https://kitnidoor.example',
      'x-forwarded-for': `${faked}, ${visitor}, ${cloudflare}`,
    },
    payload: { email: 'nobody@example.test', password: 'a wrong password' },
  });
  return response.statusCode;
};

it('limits logins for each visitor, whatever they claim and whichever proxy they come through', async () => {
  const codes: number[] = [];
  for (let index = 0; index < 11; index += 1) {
    const cloudflare = index % 2 ? '172.69.203.125' : '104.23.216.65';
    codes.push(await logIn(`9.9.9.${index}`, '49.36.10.20', cloudflare));
  }
  expect(codes.slice(0, 10)).not.toContain(429);
  expect(codes[10]).toBe(429);
  expect(await logIn('9.9.9.9', '49.36.10.21', '172.69.203.125')).not.toBe(429);
});

it.each([
  ['/r/some-school', true],
  ['/r/some-school/routes/1?stop=2', true],
  ['/w/some-school', true],
  ['/join', true],
  ['/r/demo-schooling', true],
  ['/', false],
  ['/accuracy', false],
  ['/demo', false],
  ['/r/demo', false],
])('asks search engines to leave out %s: %s', async (url, isHidden) => {
  const { headers } = await app.inject(url);
  expect(headers['x-robots-tag']).toBe(isHidden ? 'noindex' : undefined);
});
