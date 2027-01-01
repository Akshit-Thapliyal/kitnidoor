import { useState, type CSSProperties } from 'react';
import files from '../city/map-version.json';
import { useI18n } from '../i18n/index.tsx';

/** From the top of the pile to the bottom. */
const SHEETS = ['houses', 'roads', 'land', 'heights'] as const;

/** A piece of the map, taken apart. The pictures are made from our own map files. */
export function Sheets() {
  const { t, language } = useI18n();
  const [lifted, setLifted] = useState<(typeof SHEETS)[number] | null>(null);
  const n = files.houses.toLocaleString(language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN');
  return (
    <section className="sheets" aria-labelledby="sheets">
      <div>
        <header>
          <h2 id="sheets">{t('home.sheets')}</h2>
          <p>{t('home.sheetsText')}</p>
        </header>
        <div className="sheets-pile" aria-hidden="true">
          {SHEETS.map((sheet, at) => (
            <img
              key={sheet}
              src={`/pictures/sheets/${sheet}.webp`}
              alt=""
              width="900"
              height="900"
              loading="lazy"
              data-quiet={lifted !== null && lifted !== sheet}
              style={{ '--up': SHEETS.length - 1 - at } as CSSProperties}
            />
          ))}
        </div>
        <dl>
          {SHEETS.map((sheet) => (
            <div
              key={sheet}
              onPointerEnter={() => setLifted(sheet)}
              onPointerLeave={() => setLifted(null)}
            >
              <dt>{t(`home.${sheet}`)}</dt>
              <dd>{t(`home.${sheet}Text`, { n })}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
