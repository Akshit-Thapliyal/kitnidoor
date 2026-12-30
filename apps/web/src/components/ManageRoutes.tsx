import { ROUTE_COLORS, type EditorSummary } from '@kitnidoor/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { addSampleRoute, createRoute, fetchRoutes, retireRoute, startNewVersion } from '../api.ts';
import { formText } from '../formText.ts';
import { ActionError, Loading, LoadError } from './QueryState.tsx';
import { RouteBadge } from './RouteBadge.tsx';

function useRefreshRoutes(slug: string) {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [
        ['routes', slug],
        ['rider', slug],
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
}

export function ManageRoutes({ slug }: { slug: string }) {
  const routes = useQuery({ queryKey: ['routes', slug], queryFn: () => fetchRoutes(slug) });
  const refresh = useRefreshRoutes(slug);
  const addSample = useMutation({ mutationFn: () => addSampleRoute(slug), onSuccess: refresh });
  const lines = Map.groupBy(routes.data?.routes ?? [], (route) => route.lineId);
  return (
    <section>
      <h2>Routes</h2>
      {routes.isPending && <Loading />}
      {routes.isError && <LoadError error={routes.error} onRetry={() => void routes.refetch()} />}
      {routes.data && lines.size === 0 && (
        <p className="notice">
          No routes yet. Create your first one, or add the sample to look around. The sample is
          invented, not a real service.
        </p>
      )}
      {lines.size > 0 && (
        <ul className="route-list">
          {[...lines.values()].map((versions) => (
            <RouteRow key={versions[0]?.lineId} slug={slug} versions={versions} />
          ))}
        </ul>
      )}
      {routes.data && (
        <>
          <NewRoute slug={slug} used={lines.size} />
          {lines.size === 0 && (
            <button type="button" disabled={addSample.isPending} onClick={() => addSample.mutate()}>
              Add sample route
            </button>
          )}
          <ActionError error={addSample.error} />
        </>
      )}
    </section>
  );
}

function NewRoute({ slug, used }: { slug: string; used: number }) {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const create = useMutation({
    mutationFn: (input: { name: string; code: string }) =>
      createRoute(slug, { ...input, color: ROUTE_COLORS[used % ROUTE_COLORS.length] ?? '#0b6e4f' }),
    onSuccess: ({ id }) => navigate(`/w/${slug}/routes/${id}`, { viewTransition: true }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    create.mutate({ name: formText(form, 'routeName'), code: formText(form, 'code') });
  };
  if (!isOpen) {
    return (
      <button type="button" className="primary" onClick={() => setIsOpen(true)}>
        New route
      </button>
    );
  }
  return (
    <form className="new-route" onSubmit={submit}>
      <div className="name-fields">
        <label>
          Code
          {/* The person just pressed "New route", so this is where they expect to be. */}
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <input name="code" required maxLength={6} placeholder="R1" autoFocus autoComplete="off" />
        </label>
        <label>
          Route name
          <input
            name="routeName"
            required
            maxLength={80}
            placeholder="Kashmere Gate to Lajpat Nagar"
            autoComplete="off"
          />
        </label>
      </div>
      <ActionError error={create.error} />
      <div className="actions">
        <button type="submit" className="primary" disabled={create.isPending}>
          Draw it on the map
        </button>
        <button type="button" onClick={() => setIsOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function RouteRow({ slug, versions }: { slug: string; versions: EditorSummary[] }) {
  const navigate = useNavigate();
  const refresh = useRefreshRoutes(slug);
  const [confirming, setConfirming] = useState(false);
  const published = versions.find((version) => version.status === 'published');
  const draft = versions.find((version) => version.status === 'draft');
  const shown = published ?? draft;
  const edit = useMutation({
    mutationFn: async () => draft?.id ?? (await startNewVersion(slug, published?.id ?? '')).id,
    onSuccess: (id) => navigate(`/w/${slug}/routes/${id}`, { viewTransition: true }),
  });
  const retire = useMutation({
    mutationFn: () => retireRoute(slug, published?.id ?? ''),
    onSuccess: refresh,
  });
  if (!shown) return null;
  return (
    <li className="manage-row">
      <div className="manage-route">
        <RouteBadge code={shown.code} color={shown.color} />
        <span className="route-name">{shown.name}</span>
        <span className="muted">
          {!published ? 'Draft' : draft ? 'Published, with unpublished changes' : 'Published'}
        </span>
      </div>
      <div className="actions">
        <button type="button" disabled={edit.isPending} onClick={() => edit.mutate()}>
          {draft ? 'Continue editing' : 'Edit'}
        </button>
        {published && (
          <Link className="button" to={`/r/${slug}/routes/${published.lineId}`} viewTransition>
            View as rider
          </Link>
        )}
        {published && !confirming && (
          <button type="button" onClick={() => setConfirming(true)}>
            Take down
          </button>
        )}
        {confirming && (
          <>
            <button
              type="button"
              className="danger"
              disabled={retire.isPending}
              onClick={() => retire.mutate()}
            >
              Yes, hide it from riders
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        )}
      </div>
      <ActionError error={edit.error ?? retire.error} />
    </li>
  );
}
