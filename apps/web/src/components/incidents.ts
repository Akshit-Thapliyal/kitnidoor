import type { Incident } from '@kitnidoor/shared';

/** Staff screens are in English only. Each text is followed by a time. */
export const INCIDENTS: Record<Incident['kind'], string> = {
  silent: 'No signal, noticed',
  off_route: 'Off the route, noticed',
  stalled: 'Not moving, noticed',
  late: 'More than 5 minutes late, noticed',
};
