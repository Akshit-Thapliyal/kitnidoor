import type { Stop } from '@kitnidoor/shared';
import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  stop: Stop;
  /** How far the bus still has to go. Negative once it has passed, null if it is not known. */
  busAwayM: number | null;
  /** Only a public page can be opened by the person who gets the link. */
  canShare: boolean;
  onClose: () => void;
}

/** Closer than this, the bus is at the stop as far as GPS can tell. */
const AT_STOP_M = 40;

// Ordinary links to Google Maps. They need no key and cost nothing.
const walkLink = ([lng, lat]: Stop['location']) =>
  `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${lat},${lng}`;
const streetLink = ([lng, lat]: Stop['location']) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;

export function StopCard({ stop, busAwayM, canShare, onClose }: Props) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const url = window.location.href;
    try {
      if ('share' in navigator) {
        await navigator.share({ title: stop.name, url });
      } else {
        await (navigator as Navigator).clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // Closing the share menu also ends up here, and that needs no message.
    }
  };

  return (
    <section className="stop-card" aria-label={t('stop.yours')}>
      <button type="button" className="icon-button" onClick={onClose} aria-label={t('stop.close')}>
        <Icon name="close" />
      </button>
      <p className="muted">{t('stop.yours')}</p>
      <h2>{stop.name}</h2>
      {busAwayM !== null && (
        <p className="big-fact" role="status">
          {busAwayM > AT_STOP_M
            ? t('stop.away', { km: (busAwayM / 1000).toFixed(1) })
            : t(busAwayM > -AT_STOP_M ? 'stop.here' : 'stop.passed')}
        </p>
      )}
      <div className="actions">
        <a className="button" href={walkLink(stop.location)} target="_blank" rel="noreferrer">
          <Icon name="walk" />
          {t('stop.walk')}
        </a>
        <a className="button" href={streetLink(stop.location)} target="_blank" rel="noreferrer">
          <Icon name="view" />
          {t('stop.street')}
        </a>
        {canShare && (
          <button type="button" onClick={() => void share()}>
            <Icon name="share" />
            <span aria-live="polite">{t(copied ? 'stop.copied' : 'stop.share')}</span>
          </button>
        )}
      </div>
    </section>
  );
}
