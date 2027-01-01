import { DEMO_SCHOOL_SLUG, isDemo } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { fetchRiderHome } from '../api.ts';
import { AccessError } from '../components/AccessError.tsx';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { Loading } from '../components/QueryState.tsx';
import { RouteList } from '../components/RouteList.tsx';
import { useI18n } from '../i18n/index.tsx';
import { useMe } from '../session.ts';
import { Panel } from '../stage/Panel.tsx';
import { useMapAnswers } from '../stage/stage.ts';
import { useNetworkScene } from '../stage/useNetworkScene.ts';

export const riderQuery = (slug: string) => ({
  queryKey: ['rider', slug],
  queryFn: () => fetchRiderHome(slug),
  refetchInterval: 30_000,
});

/** All routes of a school, company or operator. */
export function RiderPage() {
  const { t } = useI18n();
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const me = useMe();
  const home = useQuery(riderQuery(slug));
  const routes = home.data?.routes ?? [];
  useNetworkScene(
    slug,
    routes.map(({ id }) => id),
  );
  useMapAnswers({ onPath: (id) => void navigate(`/r/${slug}/routes/${id}`) });

  const isParent = me.data?.orgs.some((mine) => mine.slug === slug && mine.role === 'parent');
  return (
    <Panel title={home.data?.org.name ?? t('nav.home')} back={{ to: '/', label: t('city.home') }}>
      {home.isPending ? (
        <Loading />
      ) : home.isError ? (
        <AccessError error={home.error} onRetry={() => void home.refetch()} />
      ) : (
        <>
          {isDemo(slug) && <DemoNotice view={slug === DEMO_SCHOOL_SLUG ? 'parent' : 'rider'} />}
          {routes.length > 0 ? (
            <RouteList slug={slug} routes={routes} />
          ) : (
            <p className="notice">{t(isParent ? 'rider.parentEmpty' : 'home.empty')}</p>
          )}
        </>
      )}
    </Panel>
  );
}
