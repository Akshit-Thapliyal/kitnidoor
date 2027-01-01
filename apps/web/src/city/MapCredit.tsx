import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';

/** Who made the data of the map. The licences ask for it on every page with a map. */
export function MapCredit({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <footer className="city-credit">
      <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>
      <details>
        <summary>{t('city.about')}</summary>
        <div>
          <p>{t('city.aboutText')}</p>
          <p>{t('city.livelyText')}</p>
          <p lang="en">
            Pictures: contains modified Copernicus Sentinel data 2026. Houses: Microsoft Building
            Footprints and OpenStreetMap, both under the{' '}
            <a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>.
          </p>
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
      {children}
    </footer>
  );
}
