import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { addSampleRoute, fetchWorkspace, updateWorkspace } from '../api.ts';
import { CopyLink } from '../components/CopyLink.tsx';
import { Members } from '../components/Members.tsx';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { RouteList } from '../components/RouteList.tsx';
import { riderQuery } from './RiderPage.tsx';

/** For owners and dispatchers. Staff screens are in English only. */
export function WorkspacePage() {
  const { slug = '' } = useParams();
  const org = useQuery({ queryKey: ['workspace', slug], queryFn: () => fetchWorkspace(slug) });
  if (org.isPending) return <Loading />;
  if (org.isError) return <LoadError error={org.error} onRetry={() => void org.refetch()} />;

  const { name, kind, visibility, role } = org.data;
  return (
    <div className="page">
      <h1>{name}</h1>
      <Routes slug={slug} />
      <section>
        <h2>Rider link</h2>
        <p>
          {visibility === 'public'
            ? 'Anyone with this link can see your buses.'
            : 'Only people you invited can open this link.'}
        </p>
        <CopyLink address={`${window.location.origin}/r/${slug}`} label="Rider link" />
        {kind === 'school' && <p className="muted">School workspaces are always private.</p>}
        {kind !== 'school' && role === 'owner' && (
          <Visibility slug={slug} visibility={visibility} />
        )}
      </section>
      {role === 'owner' && <Members slug={slug} kind={kind} />}
    </div>
  );
}

function Routes({ slug }: { slug: string }) {
  const client = useQueryClient();
  const home = useQuery(riderQuery(slug));
  const addSample = useMutation({
    mutationFn: () => addSampleRoute(slug),
    onSuccess: () => client.invalidateQueries({ queryKey: ['rider', slug] }),
  });
  return (
    <section>
      <h2>Routes</h2>
      {home.isPending && <Loading />}
      {home.isError && <LoadError error={home.error} onRetry={() => void home.refetch()} />}
      {home.data?.routes.length === 0 && (
        <p className="notice">
          No routes yet. Add the sample route to try the app. It is invented, not a real service.
        </p>
      )}
      {home.data && home.data.routes.length > 0 && (
        <RouteList slug={slug} routes={home.data.routes} />
      )}
      <ActionError error={addSample.error} />
      {home.data?.routes.length === 0 && (
        <button
          type="button"
          className="primary"
          disabled={addSample.isPending}
          onClick={() => addSample.mutate()}
        >
          Add sample route
        </button>
      )}
    </section>
  );
}

function Visibility({ slug, visibility }: { slug: string; visibility: 'public' | 'private' }) {
  const client = useQueryClient();
  const other = visibility === 'public' ? 'private' : 'public';
  const change = useMutation({
    mutationFn: () => updateWorkspace(slug, { visibility: other }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['workspace', slug] }),
  });
  return (
    <>
      <ActionError error={change.error} />
      <button type="button" disabled={change.isPending} onClick={() => change.mutate()}>
        {other === 'public'
          ? 'Let anyone with the link see buses'
          : 'Show buses to invited people only'}
      </button>
    </>
  );
}
