const PATHS = {
  bus: 'M5 4h14v12H5zM5 11h14M8 16v3M16 16v3M8.5 13.5h.01M15.5 13.5h.01',
  walk: 'M12.5 3.5a1.5 1.5 0 1 0 .01 0M8.5 21l2.5-5.5-2-3 1-5 3 .5 1.5 3 3 1M11 15.5l3 1.5 1 4M10 7.5L7 9.5v3',
  view: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M5 12v8h14v-8',
  up: 'M12 19V6M6 11l6-6 6 6',
  down: 'M12 5v13M6 13l6 6 6-6',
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
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
} as const;

/** Decorative. The button or link around it must have its own words. */
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
