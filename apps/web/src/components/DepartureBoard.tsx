import { boardSchema, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { DEMO_BOARD } from '../api.ts';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import { minutesOf } from '../live/buses.ts';
import { useLive } from '../live/useLive.ts';
import { useNow } from '../useNow.ts';
import { Rolling } from './Rolling.tsx';
import { RouteBadge } from './RouteBadge.tsx';

/** The product itself in place of a picture of it: a station sign, fed by the replay. */
export function DepartureBoard() {
  const { t, language } = useI18n();
  const now = useNow();
  const board = useLive(DEMO_BOARD, boardSchema);
  const sinceS = Math.max(0, (now - board.dataUpdatedAt) / 1000);

  const due = (etaS: number | null, plannedAt: string, timeZone: string) => {
    if (etaS === null) return formatTime(new Date(plannedAt), timeZone, language);
    const minutes = minutesOf(Math.max(0, etaS - sinceS));
    return minutes < 1 ? t('eta.now') : t('eta.minutes', { n: minutes });
  };

  return (
    <section className="board" aria-label={t('demo.next')} aria-busy={board.isPending}>
      <header>
        <h2>{board.data?.stop ?? t('demo.next')}</h2>
        <span className="muted">{t('demo.simulated')}</span>
      </header>
      <ol>
        {board.data?.rows.map(({ tripId, lineId, stopId, code, color, to, etaS, plannedAt }) => (
          <li key={tripId}>
            <Link to={`/r/${DEMO_SLUG}/routes/${lineId}?stop=${stopId}`} viewTransition>
              <RouteBadge code={code} color={color} />
              <span className="to">{to}</span>
              <span className={etaS === null ? 'due' : 'due due-live'}>
                <Rolling text={due(etaS, plannedAt, board.data.timeZone)} />
                {etaS !== null && <span className="visually-hidden"> {t('home.live')}</span>}
              </span>
            </Link>
          </li>
        ))}
        {board.isError && !board.data && (
          <li>
            <p className="notice">{t('demo.boardFailed')}</p>
          </li>
        )}
      </ol>
      <footer>
        {t('demo.credit.simulated')}. {t('demo.notOfficial')}
      </footer>
    </section>
  );
}
