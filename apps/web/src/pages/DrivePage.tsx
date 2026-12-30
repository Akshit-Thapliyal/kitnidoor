import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { fetchRoutes } from '../api.ts';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { useLocationSharing } from '../useLocationSharing.ts';
import { useNow } from '../useNow.ts';

export function DrivePage() {
  const { t } = useI18n();
  const now = useNow();
  const routes = useQuery({ queryKey: ['routes'], queryFn: fetchRoutes });
  const [routeId, setRouteId] = useState('');
  const [code, setCode] = useState('');
  const [codeMissing, setCodeMissing] = useState(false);
  const sharing = useLocationSharing();

  if (routes.isPending) return <Loading />;
  if (routes.isError) {
    return <LoadError error={routes.error} onRetry={() => void routes.refetch()} />;
  }
  const selectedId = routeId || routes.data[0]?.id;

  const start = (event: FormEvent) => {
    event.preventDefault();
    setCodeMissing(!code.trim());
    if (code.trim() && selectedId) sharing.start(selectedId, code.trim());
  };

  return (
    <div className="page drive">
      <h1>{t('drive.title')}</h1>
      {!selectedId && <p className="notice">{t('home.empty')}</p>}
      {selectedId && sharing.status === 'idle' && (
        <form onSubmit={start} noValidate>
          <label>
            {t('drive.route')}
            <select value={selectedId} onChange={(event) => setRouteId(event.target.value)}>
              {routes.data.map((route) => (
                <option key={route.id} value={route.id}>
                  {route.code} · {route.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('drive.code')}
            <input
              type="password"
              autoComplete="off"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-invalid={codeMissing}
              aria-describedby={codeMissing ? 'code-error' : undefined}
            />
          </label>
          {codeMissing && (
            <p id="code-error" className="field-error" role="alert">
              {t('drive.codeMissing')}
            </p>
          )}
          {sharing.problem && (
            <p className="notice notice-error" role="alert">
              {typeof sharing.problem === 'string' ? t(sharing.problem) : sharing.problem.text}
            </p>
          )}
          <p>{t('drive.privacy')}</p>
          <button type="submit" className="primary big">
            {t('drive.start')}
          </button>
        </form>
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
          {sharing.problem && (
            <p className="notice notice-error" role="alert">
              {typeof sharing.problem === 'string' ? t(sharing.problem) : sharing.problem.text}
            </p>
          )}
          <p>{t('drive.keepOpen')}</p>
          <button type="button" className="big" onClick={sharing.stop}>
            {t('drive.stop')}
          </button>
        </>
      )}
    </div>
  );
}
