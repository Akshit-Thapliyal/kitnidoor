const PATHS = {
  bus: 'M5 4h14v12H5zM5 11h14M8 16v3M16 16v3M8.5 13.5h.01M15.5 13.5h.01',
  vikram:
    'M3 16V8.5L6 5h8l5 6v5h-2M3 12h16M12.5 5v7M9 16.5h4M6.5 14.8a1.8 1.8 0 1 0 .01 0M15 14.8a1.8 1.8 0 1 0 .01 0',
  trash: 'M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7M10.5 10.5v6M13.5 10.5v6',
  walk: 'M12.5 3.5a1.5 1.5 0 1 0 .01 0M8.5 21l2.5-5.5-2-3 1-5 3 .5 1.5 3 3 1M11 15.5l3 1.5 1 4M10 7.5L7 9.5v3',
  view: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M5 12v8h14v-8',
  up: 'M12 19V6M6 11l6-6 6 6',
  down: 'M12 5v13M6 13l6 6 6-6',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  direction: 'M12 4l6 15-6-4-6 4z',
  phone: 'M8 3h8v18H8zM11 18h2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  warning: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  forward: 'M5 12h14M13 6l6 6-6 6',
  chart: 'M4 19h16M7 15l4-5 3 3 5-7',
  back: 'M19 12H5M11 6l-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  locate: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2.5V7M12 17v4.5M2.5 12H7M17 12h4.5',
  turnLeft: 'M5 5v5h5M5.500 10A7.500 7.500 0 1 1 5 14',
  turnRight: 'M19 5v5h-5M18.500 10A7.500 7.500 0 1 0 19 14',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8.500 5v14M15.500 5v14',
  car: 'M4 16v-4l2-5.500h12l2 5.500v4zM4 12h16M6.500 16v2.500M17.500 16v2.500M7 14h.01M17 14h.01',
  scooter:
    'M6 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM18.500 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 17.500H13c0-4 1.500-5.500 4-6L15.500 5H13M4 12h6l2 5.500',
  directions:
    'M12 2.500l9.500 9.500-9.500 9.500L2.500 12zM9 15v-4h6M12.500 8.500L15 11l-2.500 2.500',
  swap: 'M8 4v15M4.500 15.500L8 19l3.500-3.500M16 20V5M12.500 8.500L16 5l3.500 3.500',
  pin: 'M12 21c-4-5-6.500-8-6.500-11.500a6.500 6.500 0 0 1 13 0C18.500 13 16 16 12 21zM12 7.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.500V5M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300L7 7M17 17l1.700 1.700M18.700 5.300L17 7M7 17l-1.700 1.700',
  go: 'M12 20V5M6 11l6-6 6 6',
  left: 'M18 20v-8a2 2 0 0 0-2-2H5M10 5l-5 5 5 5',
  right: 'M6 20v-8a2 2 0 0 1 2-2h11M14 5l5 5-5 5',
  slightLeft: 'M14 20v-7L6.500 5.500M6.500 11.500v-6h6',
  slightRight: 'M10 20v-7l7.500-7.500M17.500 11.500v-6h-6',
  turnBack: 'M17 20V9.500a4.500 4.500 0 0 0-9 0V17M4 13l4 4 4-4',
  roundabout: 'M12 20v-5M12 15a4 4 0 1 0-4-4M12 7V3M9.500 5.500L12 3l2.500 2.500',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
} as const;
export type IconName = keyof typeof PATHS;

/** Decorative. The button or link around it must have its own words. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
