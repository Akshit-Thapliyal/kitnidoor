import {
  apiErrorSchema,
  positionResultSchema,
  routeDetailSchema,
  routeSummarySchema,
  type NewPosition,
} from '@kitnidoor/shared';
import { z } from 'zod';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Checks every answer against the shared schema, so a changed API fails here and not in a screen. */
async function request<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    // An answer that is not ours comes from a proxy while the server wakes up. Treat it like a
    // network fault, so it is retried.
    if (!parsed.success) throw new Error(`Unexpected answer with status ${response.status}`);
    const { code, message } = parsed.data.error;
    throw new ApiRequestError(response.status, code, message);
  }
  return schema.parse(body);
}

const routeListSchema = z.object({ routes: z.array(routeSummarySchema) });

export const fetchRoutes = () => request(routeListSchema, '/api/routes').then((r) => r.routes);

export const fetchRoute = (routeId: string) =>
  request(routeDetailSchema, `/api/routes/${encodeURIComponent(routeId)}`);

export const sendPosition = (routeId: string, driverCode: string, position: NewPosition) =>
  request(positionResultSchema, `/api/routes/${encodeURIComponent(routeId)}/positions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${driverCode}` },
    body: JSON.stringify(position),
  });
