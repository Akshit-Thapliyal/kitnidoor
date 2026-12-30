import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('names a bad setting without printing its value', () => {
    const load = () => loadConfig({ DRIVER_TOKEN: 'short-secret' });
    expect(load).toThrow(/DRIVER_TOKEN/);
    expect(load).not.toThrow(/short-secret/);
  });

  it('refuses to run production on the built-in database', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', DRIVER_TOKEN: 'a-long-enough-token' }),
    ).toThrow(/DATABASE_URL/);
  });
});
