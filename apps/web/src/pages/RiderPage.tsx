import { DEMO_SCHOOL_SLUG, isDemo } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { fetchRiderHome } from '../api.ts';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { AccessError } from '../components/AccessError.tsx';
import { Loading } from '../components/QueryState.tsx';
import { RouteList } from '../components/RouteList.tsx';
import { useI18n } from '../i18n/index.tsx';
import { useMe } from '../session.ts';

export const riderQuery = (slug: string) => ({
  queryKey: ['rider', slug],
  queryFn: () => fetchRiderHome(slug),
  refetchInterval: 30_000,
});

export function RiderPage() {
  const { t } = useI18n();
  const { slug = '' } = useParams();
  const me = useMe();
  const home = useQuery(riderQuery(slug));
  if (home.isPending) return <Loading />;
  if (home.isError) {
    return (
      <div className="page narrow">
        <AccessError error={home.error} onRetry={() => void home.refetch()} />
      </div>
    );
  }

  const { org, routes } = home.data;
  const isParent = me.data?.orgs.some((mine) => mine.slug === slug && mine.role === 'parent');
  return (
    <div className="page">
      <h1>{org.name}</h1>
      {isDemo(slug) && (
        <DemoNotice slug={slug} view={slug === DEMO_SCHOOL_SLUG ? 'parent' : 'rider'} />
      )}
      {routes.length > 0 ? (
        <RouteList slug={slug} routes={routes} />
      ) : (
        <p className="notice">{t(isParent ? 'rider.parentEmpty' : 'home.empty')}</p>
      )}
    </div>
  );
}
