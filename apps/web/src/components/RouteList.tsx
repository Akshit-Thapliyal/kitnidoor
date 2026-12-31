import type { RiderHome } from '@kitnidoor/shared';
import { type CSSProperties } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { RouteBadge } from './RouteBadge.tsx';

export function RouteList({ slug, routes }: { slug: string; routes: RiderHome['routes'] }) {
  const { t } = useI18n();
  return (
    <ul className="route-list route-cards">
      {routes.map((route) => (
        <li key={route.id}>
          <Link
            to={`/r/${slug}/routes/${route.id}`}
            style={{ '--route': route.color } as CSSProperties}
            viewTransition
          >
            <RouteBadge code={route.code} color={route.color} />
            <span className="route-name">{route.name}</span>
            {route.isLive && <span className="live-tag">{t('home.live')}</span>}
            <span className="muted">
              {t('route.length', { km: (route.lengthM / 1000).toFixed(1) })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
