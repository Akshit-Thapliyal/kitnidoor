import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { fetchRoutes } from '../api.ts';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { useI18n } from '../i18n/index.tsx';

export function HomePage() {
  const { t } = useI18n();
  const query = useQuery({ queryKey: ['routes'], queryFn: fetchRoutes });

  return (
    <div className="page">
      <h1>{t('home.title')}</h1>
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.length === 0 && (
        <div className="notice">
          <p>{t('home.empty')}</p>
          <p>{t('home.emptyHint')}</p>
        </div>
      )}
      {query.data && query.data.length > 0 && (
        <ul className="route-list">
          {query.data.map((route) => (
            <li key={route.id}>
              <Link to={`/routes/${route.id}`}>
                <RouteBadge code={route.code} color={route.color} />
                <span className="route-name">{route.name}</span>
                <span className="muted">
                  {t('route.length', { km: (route.lengthM / 1000).toFixed(1) })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
