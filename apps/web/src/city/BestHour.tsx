import { useState } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { formatHour } from './places.ts';
import { formatDuration } from './wording.ts';

/** Few people leave outside these hours, and few rides show them. */
const [FIRST_HOUR, LAST_HOUR] = [5, 22];
const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, index) => FIRST_HOUR + index);

/** How long the same way usually takes when leaving at each hour. */
export function BestHour({ byHour, now }: { byHour: readonly number[]; now: number }) {
  const { t, language } = useI18n();
  const [hour, setHour] = useState(Math.min(LAST_HOUR, Math.max(FIRST_HOUR, Math.floor(now))));
  const shown = HOURS.map((each) => byHour[each] ?? 0);
  const most = Math.max(...shown, 1);
  const say = (each: number) =>
    t('busy.leaving', {
      time: formatHour(each, language),
      long: formatDuration(byHour[each] ?? 0, t),
    });
  return (
    <figure className="city-best">
      <figcaption>
        <b>{t('busy.when')}</b>
        <span aria-hidden="true">{say(hour)}</span>
      </figcaption>
      <div>
        <div className="city-bars" aria-hidden="true">
          {HOURS.map((each, index) => (
            <i
              key={each}
              data-chosen={each === hour}
              style={{ height: `${(100 * (shown[index] ?? 0)) / most}%` }}
            />
          ))}
        </div>
        {/* One slider over all bars works by finger, mouse and keyboard alike. */}
        <input
          type="range"
          min={FIRST_HOUR}
          max={LAST_HOUR}
          value={hour}
          aria-label={t('busy.when')}
          aria-valuetext={say(hour)}
          onChange={(event) => setHour(Number(event.target.value))}
          onPointerMove={(event) => {
            const { left, width } = event.currentTarget.getBoundingClientRect();
            const index = Math.floor(((event.clientX - left) / width) * HOURS.length);
            setHour(HOURS[Math.min(HOURS.length - 1, Math.max(0, index))] ?? hour);
          }}
        />
      </div>
      <p aria-hidden="true">
        {[FIRST_HOUR + 1, 12, 18].map((each) => (
          <span key={each} style={{ left: `${((each - FIRST_HOUR + 0.5) / HOURS.length) * 100}%` }}>
            {formatHour(each, language)}
          </span>
        ))}
      </p>
    </figure>
  );
}
