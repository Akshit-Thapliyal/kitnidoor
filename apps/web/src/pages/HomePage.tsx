import { lazy } from 'react';
import { Link } from 'react-router';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { useI18n } from '../i18n/index.tsx';
import { roleName } from '../roles.ts';
import { canDrive, canManage, useMe } from '../session.ts';

const LandingPage = lazy(() =>
  import('./LandingPage.tsx').then(({ LandingPage }) => ({ default: LandingPage })),
);

export function HomePage() {
  const { t } = useI18n();
  const me = useMe();
  if (me.isPending) return <Loading />;
  if (me.isError) return <LoadError error={me.error} onRetry={() => void me.refetch()} />;

  const { user, orgs } = me.data;
  if (!user) return <LandingPage />;
  return (
    <div className="page">
      <h1>{t('home.workspaces')}</h1>
      {orgs.length === 0 && <p className="notice">{t('home.noWorkspaces')}</p>}
      <ul className="cards">
        {orgs.map((org) => (
          <li key={org.slug}>
            <h2>{org.name}</h2>
            <p className="muted">{t(roleName(org.role, org.kind))}</p>
            <div className="actions">
              <Link className="button" to={`/r/${org.slug}`}>
                {t('home.openRider')}
              </Link>
              {canDrive(org) && (
                <Link className="button" to={`/w/${org.slug}/drive`}>
                  {t('home.openDrive')}
                </Link>
              )}
              {canManage(org) && (
                <Link className="button" to={`/w/${org.slug}`}>
                  {t('home.openManage')}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      <Link to="/signup">{t('home.create')}</Link>
    </div>
  );
}
