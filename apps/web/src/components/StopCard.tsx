import type { Stop } from '@kitnidoor/shared';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  stop: Stop;
  /** What is known about the next bus here. */
  children: ReactNode;
  /** Only a public page can be opened by the person who gets the link. */
  canShare: boolean;
  onClose: () => void;
}

// Ordinary links to Google Maps. They need no key and cost nothing.
const walkLink = ([lng, lat]: Stop['location']) =>
  `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${lat},${lng}`;
const streetLink = ([lng, lat]: Stop['location']) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;

export function StopCard({ stop, children, canShare, onClose }: Props) {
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
      {children}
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
