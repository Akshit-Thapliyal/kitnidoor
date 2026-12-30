import type { Vehicle, VehicleUpdate } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { lockOrganization } from '../repositories/organizations.ts';
import {
  countVehicles,
  findVehicle,
  insertVehicle,
  isLabelTaken,
  updateVehicle,
} from '../repositories/vehicles.ts';

const MAX_VEHICLES = 100;
const labelTaken = () =>
  new AppError(409, 'vehicle_exists', 'Another vehicle already has this name.');
const tooMany = () =>
  new AppError(409, 'too_many_vehicles', 'This workspace has the most vehicles allowed.');

export function addVehicle(db: Database, orgId: string, label: string): Promise<Vehicle> {
  return db.transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    if (await isLabelTaken(tx, orgId, label)) throw labelTaken();
    if ((await countVehicles(tx, orgId)) >= MAX_VEHICLES) throw tooMany();
    const vehicle = await insertVehicle(tx, orgId, label);
    if (!vehicle) throw new Error('The database did not return the new vehicle');
    return vehicle;
  });
}

export function changeVehicle(
  db: Database,
  orgId: string,
  id: string,
  update: VehicleUpdate,
): Promise<Vehicle> {
  return db.transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    const current = await findVehicle(tx, orgId, id);
    if (!current) throw notFound('This vehicle');
    const { label = current.label, archived = current.archived } = update;
    if (!archived && (await isLabelTaken(tx, orgId, label, id))) throw labelTaken();
    if (current.archived && !archived && (await countVehicles(tx, orgId)) >= MAX_VEHICLES) {
      throw tooMany();
    }
    const vehicle = await updateVehicle(tx, orgId, id, update);
    if (!vehicle) throw notFound('This vehicle');
    return vehicle;
  });
}
