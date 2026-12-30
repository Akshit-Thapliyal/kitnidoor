import { z } from 'zod';

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().default('pglite:data/dev-db'),
    DRIVER_TOKEN: z.string().min(16, 'must be at least 16 characters'),
    LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
  })
  .refine((c) => c.NODE_ENV !== 'production' || !c.DATABASE_URL.startsWith('pglite:'), {
    path: ['DATABASE_URL'],
    message: 'production needs a real PostgreSQL address',
  });

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    // Names the bad setting but never prints its value, which may be a secret.
    throw new Error(`Invalid environment settings:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
