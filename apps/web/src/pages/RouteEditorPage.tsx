import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { fetchVersion } from '../api.ts';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteEditor } from '../editor/RouteEditor.tsx';
import { Panel } from '../stage/Panel.tsx';

export function RouteEditorPage() {
  const { slug = '', routeId = '' } = useParams();
  const version = useQuery({
    queryKey: ['version', slug, routeId],
    queryFn: () => fetchVersion(slug, routeId),
    // The editor owns the draft once it is open. A refresh would overwrite the person's work.
    staleTime: Infinity,
    gcTime: 0,
  });
  if (version.data?.status === 'draft') {
    return <RouteEditor key={routeId} slug={slug} version={version.data} />;
  }
  return (
    <Panel
      title={version.data?.name ?? 'Route'}
      back={{ to: `/w/${slug}?view=routes`, label: 'All routes' }}
    >
      {version.isPending && <Loading />}
      {version.isError && (
        <LoadError error={version.error} onRetry={() => void version.refetch()} />
      )}
      {version.data && (
        <p className="notice">
          This version is published and cannot change. Go back and choose “Edit” to start a new one.
        </p>
      )}
    </Panel>
  );
}
