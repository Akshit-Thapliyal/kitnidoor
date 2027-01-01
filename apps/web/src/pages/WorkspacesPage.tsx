import type { OrgMembership } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Icon, type IconName } from '../components/Icon.tsx';
import { LogOutButton } from '../components/LogOutButton.tsx';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { roleName } from '../roles.ts';
import { canDrive, canManage, startPage, useMe } from '../session.ts';
import { Panel } from '../stage/Panel.tsx';
import { useMapAnswers } from '../stage/stage.ts';
import { useNetworkScene } from '../stage/useNetworkScene.ts';
import { riderQuery } from './RiderPage.tsx';

/** Where somebody with an account begins. The map shows the routes of the workspace in hand. */
export function WorkspacesPage() {
  const { t } = useI18n();
  const me = useMe();
  const [chosen, setChosen] = useState<string | null>(null);
  const back = { to: '/', label: t('city.home') };
  if (me.isPending || me.isError) {
    return (
      <Panel title={t('home.workspaces')} back={back}>
        {me.isError ? (
          <LoadError error={me.error} onRetry={() => void me.refetch()} />
        ) : (
          <Loading />
        )}
      </Panel>
    );
  }
  const { user, orgs } = me.data;
  if (!user) return <Navigate to="/login" replace />;
  const shown = orgs.find(({ slug }) => slug === chosen) ?? orgs[0];
  return (
    <Panel title={t('home.workspaces')} back={back}>
      {shown && <Network key={shown.slug} slug={shown.slug} />}
      {orgs.length === 0 && <p className="notice">{t('home.noWorkspaces')}</p>}
      <ul className="spaces">
        {orgs.map((org) => (
          <li
            key={org.slug}
            data-shown={orgs.length > 1 && org === shown}
            onPointerEnter={() => setChosen(org.slug)}
            onFocus={() => setChosen(org.slug)}
          >
            <Workspace org={org} />
          </li>
        ))}
      </ul>
      <Link className="button spaces-new" to="/signup">
        {t('home.create')}
      </Link>
      <footer className="spaces-me">
        <span>{user.name}</span>
        <LogOutButton />
      </footer>
    </Panel>
  );
}

function Network({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const routes = useQuery(riderQuery(slug)).data?.routes ?? [];
  useNetworkScene(
    slug,
    routes.map(({ id }) => id),
  );
  useMapAnswers({ onPath: (id) => void navigate(`/r/${slug}/routes/${id}`) });
  return null;
}

function Workspace({ org }: { org: OrgMembership }) {
  const { t } = useI18n();
  const routes = useQuery(riderQuery(org.slug)).data?.routes;
  const liveCount = routes?.filter(({ isLive }) => isLive).length ?? 0;
  const ways: { to: string; name: MessageKey; icon: IconName }[] = [
    { to: `/r/${org.slug}`, name: 'home.openRider', icon: 'bus' },
  ];
  if (canDrive(org)) {
    ways.push({ to: `/w/${org.slug}/drive`, name: 'home.openDrive', icon: 'directions' });
  }
  if (canManage(org) || org.role === 'viewer') {
    ways.push({
      to: startPage(org),
      name: canManage(org) ? 'home.openManage' : 'home.openWatch',
      icon: 'view',
    });
  }
  return (
    <>
      <h2>{org.name}</h2>
      <p className="muted">
        {t(roleName(org.role, org.kind))}
        {liveCount > 0 && <span className="live-tag">{t('home.live')}</span>}
      </p>
      {routes && routes.length > 0 && (
        <p className="spaces-lines">
          {routes.slice(0, 8).map(({ id, code, color }) => (
            <RouteBadge key={id} code={code} color={color} />
          ))}
          {routes.length > 8 && `+${routes.length - 8}`}
        </p>
      )}
      {routes?.length === 0 && canManage(org) && (
        <Link className="button primary" to={`/w/${org.slug}?view=routes`}>
          {t('home.firstRoute')}
        </Link>
      )}
      <nav aria-label={org.name}>
        {ways.map(({ to, name, icon }) => (
          <Link key={to} to={to}>
            <Icon name={icon} />
            {t(name)}
            <Icon name="forward" />
          </Link>
        ))}
      </nav>
    </>
  );
}
