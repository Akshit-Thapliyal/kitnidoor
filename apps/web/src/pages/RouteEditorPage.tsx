import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { fetchVersion } from '../api.ts';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteEditor } from '../editor/RouteEditor.tsx';

export function RouteEditorPage() {
  const { slug = '', routeId = '' } = useParams();
  const version = useQuery({
    queryKey: ['version', slug, routeId],
    queryFn: () => fetchVersion(slug, routeId),
    // The editor owns the draft once it is open. A refresh would overwrite the person's work.
    staleTime: Infinity,
    gcTime: 0,
  });
  if (version.isPending) return <Loading />;
  if (version.isError) {
    return <LoadError error={version.error} onRetry={() => void version.refetch()} />;
  }
  if (version.data.status !== 'draft') {
    return (
      <div className="page">
        <h1>{version.data.name}</h1>
        <p className="notice">
          This version is published and cannot change. Go back and choose “Edit” to start a new one.
        </p>
        <Link to={`/w/${slug}`}>All routes</Link>
      </div>
    );
  }
  return <RouteEditor key={routeId} slug={slug} version={version.data} />;
}
