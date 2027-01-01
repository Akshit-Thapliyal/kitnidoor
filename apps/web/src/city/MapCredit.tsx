import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';

/** The licence wants the source to be seen for this long. After that it may fold away. */
const SHOWN_MS = 6000;
let wasShown = false;

/**
 * Who made the data of the map. The source is written out on the first map of a visit, folds away
 * after a few seconds, and stays behind the button, as the licence of OpenStreetMap allows.
 */
export function MapCredit({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  const [isShown, setIsShown] = useState(!wasShown);
  useEffect(() => {
    if (!isShown) return;
    const timer = setTimeout(() => {
      wasShown = true;
      setIsShown(false);
    }, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [isShown]);
  return (
    <footer className="city-credit">
      <details>
        <summary aria-label={t('city.about')} title={t('city.about')}>
          i
        </summary>
        <div>
          <p>{t('city.aboutText')}</p>
          <p>{t('city.livelyText')}</p>
          <p lang="en">
            Roads, places and water:{' '}
            <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>.
            Houses: Microsoft Building Footprints and OpenStreetMap. Both are under the{' '}
            <a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>.
          </p>
          <p lang="en">Pictures: contains modified Copernicus Sentinel data 2026.</p>
          <p lang="en">
            Heights: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence
            and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all
            rights reserved.
          </p>
          <p lang="en">
            Woods and towns: © ESA WorldCover project 2021, contains modified Copernicus Sentinel
            data (2021) processed by the ESA WorldCover consortium,{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          </p>
        </div>
      </details>
      {isShown && <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>}
      {children}
    </footer>
  );
}
