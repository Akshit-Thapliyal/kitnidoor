import { Link, useLocation } from 'react-router';
import { ApiRequestError } from '../api.ts';
import { useI18n } from '../i18n/index.tsx';
import { useMe } from '../session.ts';
import { Loading, LoadError } from './QueryState.tsx';

/**
 * For pages that may be private. The server says "not found" for those, so that nobody can find
 * out which schools exist. A parent whose login has expired still has to know what to do.
 */
export function AccessError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { t } = useI18n();
  const me = useMe();
  const { pathname, search } = useLocation();
  const isMissing = error instanceof ApiRequestError && error.status === 404;
  if (isMissing && me.isPending) return <Loading />;
  if (!isMissing || me.data?.user !== null) return <LoadError error={error} onRetry={onRetry} />;
  return (
    <div className="notice notice-login" role="alert">
      <h2>{t('private.title')}</h2>
      <p>{t('private.hint')}</p>
      <Link className="button primary" to="/login" state={{ next: pathname + search }}>
        {t('private.login')}
      </Link>
    </div>
  );
}
