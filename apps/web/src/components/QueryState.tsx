import { errorText } from '../errorText.ts';
import { useI18n } from '../i18n/index.tsx';

export function Loading() {
  const { t } = useI18n();
  return (
    <p className="notice" role="status">
      {t('common.loading')}
    </p>
  );
}

export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="notice notice-error" role="alert">
      <p>{errorText(error, t)}</p>
      <button type="button" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  );
}

/** For an action the person just tried. Trying again means pressing the same button. */
export function ActionError({ error }: { error: Error | null }) {
  const { t } = useI18n();
  return (
    error && (
      <p className="notice notice-error" role="alert">
        {errorText(error, t)}
      </p>
    )
  );
}
