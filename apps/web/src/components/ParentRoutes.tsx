import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchParentRoutes, setParentRoutes } from '../api.ts';
import { riderQuery } from '../pages/RiderPage.tsx';
import { ActionError, Loading, LoadError } from './QueryState.tsx';

interface PickerProps {
  slug: string;
  label: string;
  selected: string[];
  onChange: (lineIds: string[]) => void;
}

/** Checkboxes for the published routes of a workspace. */
export function RoutePicker({ slug, label, selected, onChange }: PickerProps) {
  const home = useQuery(riderQuery(slug));
  if (home.isPending) return <Loading />;
  if (home.isError) return <LoadError error={home.error} onRetry={() => void home.refetch()} />;
  if (home.data.routes.length === 0) {
    return <p className="notice">Publish a route first. Then you can choose it here.</p>;
  }
  return (
    <fieldset>
      <legend>{label}</legend>
      {home.data.routes.map(({ id, code, name }) => (
        <label key={id} className="choice">
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={() =>
              onChange(
                selected.includes(id) ? selected.filter((line) => line !== id) : [...selected, id],
              )
            }
          />
          {code} · {name}
        </label>
      ))}
    </fieldset>
  );
}

/** Lets an owner change which routes a person sees. */
export function ParentRoutes({
  slug,
  userId,
  name,
}: {
  slug: string;
  userId: string;
  name: string;
}) {
  const client = useQueryClient();
  const queryKey = ['parent-routes', slug, userId];
  const access = useQuery({ queryKey, queryFn: () => fetchParentRoutes(slug, userId) });
  const [changed, setChanged] = useState<string[] | null>(null);
  const save = useMutation({
    mutationFn: (lineIds: string[]) => setParentRoutes(slug, userId, lineIds),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      setChanged(null);
    },
  });
  if (access.isPending) return <Loading />;
  if (access.isError) {
    return <LoadError error={access.error} onRetry={() => void access.refetch()} />;
  }
  return (
    <div className="invite">
      <RoutePicker
        slug={slug}
        label={`Routes ${name} can see`}
        selected={changed ?? access.data.lineIds}
        onChange={setChanged}
      />
      <ActionError error={save.error} />
      <div className="actions">
        <button
          type="button"
          disabled={!changed || save.isPending}
          onClick={() => changed && save.mutate(changed)}
        >
          Save routes
        </button>
        <span role="status" className="muted">
          {save.isSuccess && !changed && 'Saved'}
        </span>
      </div>
    </div>
  );
}
