import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { errorText } from '../errorText.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { canDrive, useMe } from '../session.ts';
import { useLocationSharing } from '../useLocationSharing.ts';
import { useNow } from '../useNow.ts';
import { riderQuery } from './RiderPage.tsx';

export function DrivePage() {
  const { t } = useI18n();
  const { slug = '' } = useParams();
  const now = useNow();
  const me = useMe();
  const home = useQuery(riderQuery(slug));
  const [routeId, setRouteId] = useState('');
  const sharing = useLocationSharing(slug);

  if (me.isPending || home.isPending) return <Loading />;
  if (me.data && !me.data.user) {
    return <Navigate to="/login" replace state={{ next: `/w/${slug}/drive` }} />;
  }
  if (home.isError) return <LoadError error={home.error} onRetry={() => void home.refetch()} />;
  const membership = me.data?.orgs.find((org) => org.slug === slug);
  if (!membership || !canDrive(membership)) {
    return <p className="notice notice-error">{t('error.not_allowed')}</p>;
  }

  const { routes } = home.data;
  const selectedId = routeId || routes[0]?.id;
  const problem = sharing.problem && (
    <p className="notice notice-error" role="alert">
      {typeof sharing.problem === 'string' ? t(sharing.problem) : errorText(sharing.problem, t)}
    </p>
  );
  return (
    <div className="page drive">
      <h1>{t('drive.title')}</h1>
      {!selectedId && <p className="notice">{t('home.empty')}</p>}
      {selectedId && sharing.status === 'idle' && (
        <>
          <label>
            {t('drive.route')}
            <select value={selectedId} onChange={(event) => setRouteId(event.target.value)}>
              {routes.map((route) => (
                <option key={route.id} value={route.id}>
                  {route.code} · {route.name}
                </option>
              ))}
            </select>
          </label>
          {problem}
          <p>{t('drive.privacy')}</p>
          <button type="button" className="primary big" onClick={() => sharing.start(selectedId)}>
            {t('drive.start')}
          </button>
        </>
      )}
      {sharing.status !== 'idle' && (
        <>
          <section
            className={`status status-${sharing.lastSentAt ? 'live' : 'none'}`}
            role="status"
          >
            <h2>{t(sharing.lastSentAt ? 'drive.sharing' : 'drive.waiting')}</h2>
          </section>
          {sharing.lastSentAt && (
            <p>
              {t('drive.sent', { ago: formatAgo(Math.max(0, now - sharing.lastSentAt) / 1000, t) })}
            </p>
          )}
          {problem}
          <p>{t('drive.keepOpen')}</p>
          <button type="button" className="big" onClick={sharing.stop}>
            {t('drive.stop')}
          </button>
        </>
      )}
    </div>
  );
}
