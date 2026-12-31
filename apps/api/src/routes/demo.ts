import { DEMO_RECORDED_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  demoBoard,
  demoHome,
  demoLine,
  demoOrg,
  demoRoute,
  demoWorkspaces,
} from '../demo/replay.ts';
import { notFound } from '../errors.ts';
import type { LiveHub } from '../services/hub.ts';

const TICK_MS = 5000;
/** All four routes stop here, so the sign on the landing page shows this stop. */
const BOARD_STOP = 'India Gate';
const params = z.object({ routeId: z.uuid() });

/**
 * The public demo. Every answer is worked out from the time and a file, so there is nothing to
 * write to, two visitors see the same, and it costs nothing while nobody looks.
 */
export function demoRoutes(app: FastifyInstance, hub: LiveHub, tickMs = TICK_MS): void {
  let watching = 0;
  let ticker: NodeJS.Timeout | undefined;
  const watched = new Map<string, [string, string]>();

  /** One address, read once over HTTP or continuously over a WebSocket, as in the real app. */
  function live(
    url: string,
    describe: (request: FastifyRequest) => { group: string; lineId: string; read: () => object },
  ) {
    app.route({
      method: 'GET',
      url,
      handler: (request) => describe(request).read(),
      wsHandler: (socket, request) => {
        const { group, lineId, read } = describe(request);
        watching += 1;
        watched.set(`${group}/${lineId}`, [group, lineId]);
        ticker ??= setInterval(() => {
          for (const [orgId, line] of watched.values()) hub.publish(orgId, line);
        }, tickMs);
        socket.on('close', () => {
          watching -= 1;
          if (watching > 0) return;
          clearInterval(ticker);
          ticker = undefined;
          watched.clear();
        });
        hub.watch(socket, {
          orgId: group,
          lineId,
          address: request.ip,
          isAllowed: () => Promise.resolve(true),
          read: () => Promise.resolve(read()),
        });
      },
    });
  }

  for (const [slug, workspace] of Object.entries(demoWorkspaces)) {
    const home = `/api/rider/${slug}`;
    const findRoute = (request: FastifyRequest) => {
      const { routeId } = params.parse(request.params);
      const route = workspace.routes.find(({ id }) => id === routeId);
      if (!route) throw notFound('This route');
      return route;
    };
    app.get(home, () => demoHome(workspace, new Date()));
    app.get(`${home}/routes/:routeId`, (request) => demoRoute(findRoute(request), new Date()));
    live(`${home}/routes/:routeId/live`, (request) => {
      const route = findRoute(request);
      return { group: slug, lineId: route.id, read: () => demoLine(route, new Date()) };
    });
  }
  for (const slug of [DEMO_SLUG, DEMO_RECORDED_SLUG] as const) {
    live(`/api/demo/${slug}/live`, () => ({
      group: slug,
      lineId: 'all',
      read: () => demoOrg(demoWorkspaces[slug], new Date()),
    }));
  }
  live('/api/demo/board', () => ({
    group: DEMO_SLUG,
    lineId: 'board',
    read: () => demoBoard(demoWorkspaces[DEMO_SLUG], BOARD_STOP, new Date()),
  }));
}
