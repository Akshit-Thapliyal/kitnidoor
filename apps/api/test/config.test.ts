import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';

describe('loadConfig', () => {
  it('names a bad setting without printing its value', () => {
    const load = () => loadConfig({ PORT: 'misplaced-secret' });
    expect(load).toThrow(/PORT/);
    expect(load).not.toThrow(/misplaced-secret/);
  });

  it('refuses to run production on the built-in database', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
  });
});
