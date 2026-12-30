import { useMutation } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { createDeviceCode } from '../api.ts';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { DriverScreen } from '../driving/DriverScreen.tsx';
import { browserLocation } from '../driving/location.ts';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import { canDrive, useMe } from '../session.ts';

export function DrivePage() {
  const { t } = useI18n();
  const { slug = '' } = useParams();
  const me = useMe();
  if (me.isPending) return <Loading />;
  if (me.isError) return <LoadError error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data.user) return <Navigate to="/login" replace state={{ next: `/w/${slug}/drive` }} />;
  const membership = me.data.orgs.find((org) => org.slug === slug);
  if (!membership || !canDrive(membership)) {
    return <p className="notice notice-error">{t('error.not_allowed')}</p>;
  }
  return (
    <>
      <DriverScreen slug={slug} source={browserLocation} />
      <LinkPhone slug={slug} />
    </>
  );
}

function LinkPhone({ slug }: { slug: string }) {
  const { t, language } = useI18n();
  const code = useMutation({ mutationFn: () => createDeviceCode(slug) });
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  return (
    <details className="link-phone">
      <summary>{t('drive.app')}</summary>
      <p>{t('drive.appHint')}</p>
      {code.data && (
        <div role="status">
          <p className="code">{code.data.code}</p>
          <p className="muted">
            {t('drive.appExpires', {
              when: formatTime(new Date(code.data.expiresAt), timeZone, language),
            })}
          </p>
        </div>
      )}
      <ActionError error={code.error} />
      <button type="button" disabled={code.isPending} onClick={() => code.mutate()}>
        {t('drive.appCode')}
      </button>
    </details>
  );
}
