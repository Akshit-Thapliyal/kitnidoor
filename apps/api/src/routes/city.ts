import { deleteRideSchema, newRideSchema } from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { CityNetworks } from '../services/city-network.ts';
import { shareRide, withdrawRide } from '../services/city-rides.ts';

/** Nobody rides this many buses in an hour. It slows down whoever wants to fill the map. */
const rideLimit = { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } };
const params = z.object({ rideId: z.uuid() });

/** What everybody in the city shares. Open to all, without an account. */
export function cityRoutes(app: FastifyInstance, db: Database): void {
  const networks = new CityNetworks(db);
  app.get('/api/city/network', async (_request, reply) => {
    void reply.header('cache-control', 'public, max-age=30');
    return networks.now();
  });
  app.post('/api/city/rides', rideLimit, async (request, reply) => {
    const saved = await shareRide(db, newRideSchema.parse(request.body));
    networks.added();
    return reply.status(201).send(saved);
  });
  app.delete('/api/city/rides/:rideId', rideLimit, async (request, reply) => {
    const { rideId } = params.parse(request.params);
    await withdrawRide(db, rideId, deleteRideSchema.parse(request.body).deleteCode);
    networks.removed(rideId);
    return reply.status(204).send();
  });
}
