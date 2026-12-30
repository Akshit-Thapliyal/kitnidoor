import type { ApiError } from '@kitnidoor/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

/** An error whose message is safe to show to the person using the app. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `${what} was not found.`);

const body = (code: string, message: string, fields?: Record<string, string>): ApiError => ({
  error: { code, message, ...(fields && { fields }) },
});

/**
 * Database errors carry the query's values, such as emails and locations. Only the safe parts of
 * the underlying error reach the log.
 */
export function loggable(error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (!(cause instanceof Error)) return { message: 'Unknown error' };
  const { name, message, stack } = cause;
  return { type: name, message, stack, code: (cause as { code?: string }).code };
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send(body(error.code, error.message));
    }
    if (error instanceof z.ZodError) {
      const fields = Object.fromEntries(
        error.issues.map((issue) => [issue.path.join('.') || 'request', issue.message]),
      );
      return reply.status(400).send(body('invalid_input', 'Some details are not valid.', fields));
    }
    // Fastify's own errors: broken JSON, body too large, too many requests.
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 429) {
      return reply.status(429).send(body('too_many_requests', 'Too many requests. Wait a minute.'));
    }
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.status(status).send(body('bad_request', 'The request could not be read.'));
    }
    request.log.error({ err: loggable(error) }, 'Unexpected error');
    return reply.status(500).send(body('internal', 'Something went wrong. Please try again.'));
  });
}
