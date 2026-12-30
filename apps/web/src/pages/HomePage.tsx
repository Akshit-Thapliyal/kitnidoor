import { Link } from 'react-router';
import { DepartureBoard } from '../components/DepartureBoard.tsx';
import { Icon } from '../components/Icon.tsx';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { useI18n } from '../i18n/index.tsx';
import { roleName } from '../roles.ts';
import { canDrive, canManage, useMe } from '../session.ts';

export function HomePage() {
  const { t } = useI18n();
  const me = useMe();
  if (me.isPending) return <Loading />;
  if (me.isError) return <LoadError error={me.error} onRetry={() => void me.refetch()} />;

  const { user, orgs } = me.data;
  if (!user) {
    return (
      <div className="page landing">
        <div className="hero">
          <h1>{t('landing.title')}</h1>
          <p className="lead">{t('home.intro')}</p>
          <div className="actions">
            <Link className="button primary" to="/demo" viewTransition>
              {t('demo.try')}
            </Link>
            <Link className="button" to="/signup" viewTransition>
              {t('home.create')}
            </Link>
            <Link className="button" to="/login" viewTransition>
              {t('nav.login')}
            </Link>
          </div>
        </div>
        <DepartureBoard />
        <p className="hint">{t('home.findBus')}</p>
        <p>
          <Link to="/accuracy" viewTransition>
            {t('accuracy.title')}
          </Link>
        </p>
        <ul className="points">
          <li>
            <Icon name="lock" />
            {t('landing.schools')}
          </li>
          <li>
            <Icon name="bus" />
            {t('landing.phone')}
          </li>
          <li>
            <Icon name="view" />
            {t('landing.language')}
          </li>
        </ul>
      </div>
    );
  }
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
