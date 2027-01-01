import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { fetchWorkspace, updateWorkspace } from '../api.ts';
import { CopyLink } from '../components/CopyLink.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';
import { ManageRoutes } from '../components/ManageRoutes.tsx';
import { Members } from '../components/Members.tsx';
import { Phones } from '../components/Phones.tsx';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { Vehicles } from '../components/Vehicles.tsx';
import { canManage } from '../session.ts';
import { Panel } from '../stage/Panel.tsx';

const VIEWS = ['live', 'routes', 'fleet', 'people'] as const;
type View = (typeof VIEWS)[number];
const NAMES: Record<View, string> = {
  live: 'Live',
  routes: 'Routes',
  fleet: 'Vehicles',
  people: 'People',
};

/** For owners, dispatchers and viewers, who only watch. Staff screens are in English only. */
export function WorkspacePage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const org = useQuery({ queryKey: ['workspace', slug], queryFn: () => fetchWorkspace(slug) });
  const back = { to: '/workspaces', label: 'Your workspaces' };
  if (org.isPending) {
    return (
      <Panel title="Workspace" back={back}>
        <Loading />
      </Panel>
    );
  }
  if (org.isError) {
    return (
      <Panel title="Workspace" back={back}>
        <LoadError error={org.error} onRetry={() => void org.refetch()} />
      </Panel>
    );
  }

  const { name, kind, visibility, role } = org.data;
  const canChange = canManage(org.data);
  // A viewer only watches, so there is nothing to choose between.
  const views = VIEWS.filter((view) => canChange || view === 'live' || view === 'people');
  const view = views.find((each) => each === params.get('view')) ?? 'live';
  return (
    <Panel title={name} back={back}>
      <nav className="tabs" aria-label="Parts of the workspace">
        {views.map((each) => (
          <Link
            key={each}
            to={each === 'live' ? '?' : `?view=${each}`}
            replace
            aria-current={each === view ? 'page' : undefined}
          >
            {NAMES[each]}
          </Link>
        ))}
      </nav>
      {view === 'live' && <LiveBuses slug={slug} canEnd={canChange} />}
      {view === 'routes' && <ManageRoutes slug={slug} />}
      {view === 'fleet' && (
        <>
          <Vehicles slug={slug} />
          {role === 'owner' && <Phones slug={slug} />}
        </>
      )}
      {view === 'people' && (
        <>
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
        </>
      )}
    </Panel>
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
