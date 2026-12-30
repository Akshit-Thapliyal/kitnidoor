import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { fetchWorkspace, updateWorkspace } from '../api.ts';
import { CopyLink } from '../components/CopyLink.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';
import { ManageRoutes } from '../components/ManageRoutes.tsx';
import { Members } from '../components/Members.tsx';
import { Phones } from '../components/Phones.tsx';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { Vehicles } from '../components/Vehicles.tsx';
import { canManage } from '../session.ts';

/** For owners, dispatchers and viewers, who only watch. Staff screens are in English only. */
export function WorkspacePage() {
  const { slug = '' } = useParams();
  const org = useQuery({ queryKey: ['workspace', slug], queryFn: () => fetchWorkspace(slug) });
  if (org.isPending) return <Loading />;
  if (org.isError) return <LoadError error={org.error} onRetry={() => void org.refetch()} />;

  const { name, kind, visibility, role } = org.data;
  return (
    <div className="page">
      <h1>{name}</h1>
      <LiveBuses slug={slug} canEnd={canManage(org.data)} />
      {canManage(org.data) && (
        <>
          <ManageRoutes slug={slug} />
          <Vehicles slug={slug} />
        </>
      )}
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
      {role === 'owner' && (
        <>
          <Members slug={slug} kind={kind} />
          <Phones slug={slug} />
        </>
      )}
    </div>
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
