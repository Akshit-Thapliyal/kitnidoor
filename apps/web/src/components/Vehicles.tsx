import type { Vehicle, VehicleUpdate } from '@kitnidoor/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { addVehicle, changeVehicle, fetchVehicles } from '../api.ts';
import { formText } from '../formText.ts';
import { ActionError, Loading, LoadError } from './QueryState.tsx';

export function Vehicles({ slug }: { slug: string }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ['vehicles', slug] });
  const query = useQuery({ queryKey: ['vehicles', slug], queryFn: () => fetchVehicles(slug) });
  const add = useMutation({
    mutationFn: (label: string) => addVehicle(slug, label),
    onSuccess: refresh,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    add.mutate(formText(form, 'label'), { onSuccess: () => form.reset() });
  };
  return (
    <section>
      <h2>Vehicles</h2>
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.vehicles.length === 0 && (
        <p className="muted">
          No vehicles yet. Use the name people see on the bus, such as “Bus 4”.
        </p>
      )}
      {query.data && query.data.vehicles.length > 0 && (
        <ul className="members">
          {query.data.vehicles.map((vehicle) => (
            <VehicleRow key={vehicle.id} slug={slug} vehicle={vehicle} onChanged={refresh} />
          ))}
        </ul>
      )}
      <form className="copy-link" onSubmit={submit}>
        <input name="label" required maxLength={40} aria-label="Vehicle name" placeholder="Bus 4" />
        <button type="submit" disabled={add.isPending}>
          Add vehicle
        </button>
      </form>
      <ActionError error={add.error} />
    </section>
  );
}

interface RowProps {
  slug: string;
  vehicle: Vehicle;
  onChanged: () => Promise<void>;
}

function VehicleRow({ slug, vehicle, onChanged }: RowProps) {
  const change = useMutation({
    mutationFn: (update: VehicleUpdate) => changeVehicle(slug, vehicle.id, update),
    onSuccess: onChanged,
  });
  return (
    <li>
      <div className="part-heading">
        <span>
          <strong>{vehicle.label}</strong>
          {vehicle.archived && <span className="muted"> · not in use</span>}
        </span>
        <button
          type="button"
          disabled={change.isPending}
          aria-label={`${vehicle.archived ? 'Use again' : 'Stop using'} ${vehicle.label}`}
          onClick={() => change.mutate({ archived: !vehicle.archived })}
        >
          {vehicle.archived ? 'Use again' : 'Stop using'}
        </button>
      </div>
      <ActionError error={change.error} />
    </li>
  );
}
