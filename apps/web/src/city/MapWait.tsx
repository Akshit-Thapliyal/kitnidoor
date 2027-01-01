import { useI18n } from '../i18n/index.tsx';
import type { Progress } from './useMap.ts';

/** Lies over the page until the map is there, or says that it cannot come. */
export function MapWait({ progress, onRetry }: { progress: Progress; onRetry: () => void }) {
  const { t } = useI18n();
  if (progress === 'loading') {
    return (
      <div className="city-wait" role="status">
        <Contours />
        <p>{t('city.drawing')}</p>
      </div>
    );
  }
  if (progress === 'ready') return null;
  return (
    <div className="city-wait" role="alert">
      <strong>{t('city.failed')}</strong>
      <p>{t('city.failedHint')}</p>
      <button type="button" className="city-main" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  );
}

/** Height lines that draw themselves while the real ones load. */
function Contours() {
  return (
    <svg viewBox="0 0 200 120" aria-hidden="true" className="city-contours">
      {[0, 1, 2, 3, 4].map((ring) => (
        <path
          key={ring}
          pathLength={1}
          style={{ animationDelay: `${ring * 160}ms` }}
          d={`M${20 + ring * 14} ${84 - ring * 4}C${40 + ring * 10} ${20 + ring * 11} ${88 + ring * 3} ${40 + ring * 5} ${108} ${26 + ring * 8}S${178 - ring * 13} ${30 + ring * 8} ${180 - ring * 14} ${74 - ring * 2} ${110} ${108 - ring * 9} ${20 + ring * 14} ${84 - ring * 4}`}
        />
      ))}
    </svg>
  );
}
