import type { MapView } from '@kitnidoor/map/view';
import type { ReactNode, RefObject } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';

interface Props {
  map: RefObject<MapView | null>;
  needle: RefObject<HTMLSpanElement | null>;
  isTurned: boolean;
  /** More buttons of a page. */
  children?: ReactNode;
}
/** The buttons at the edge of a map. */
export function MapTools({ map, needle, isTurned, children }: Props) {
  const { t } = useI18n();
  return (
    <div className="city-tools" data-panel>
      {isTurned && (
        <button
          type="button"
          aria-label={t('city.north')}
          onClick={() => map.current?.flyTo({ bearingDeg: 0 })}
        >
          <span ref={needle} className="city-needle" aria-hidden="true" />
        </button>
      )}
      {children}
      <button type="button" aria-label={t('city.closer')} onClick={() => map.current?.zoomBy(0.55)}>
        <Icon name="plus" />
      </button>
      <button
        type="button"
        aria-label={t('city.further')}
        onClick={() => map.current?.zoomBy(1 / 0.55)}
      >
        <Icon name="minus" />
      </button>
    </div>
  );
}
