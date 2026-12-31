import { useI18n } from '../i18n/index.tsx';

/** A road with two bends, in a grid of side streets. A drawing, not a real place. */
const ROAD = 'M10 92L70 92L104 58L150 58L176 30L230 30';
const STREETS =
  'M40 10V130M104 10V130M150 10V130M200 10V130M10 30H230M10 58H230M10 116H230M70 92L104 116';
/** Places from a phone, some metres beside the road. */
const DOTS = [
  [12, 87],
  [27, 98],
  [44, 86],
  [58, 97],
  [75, 82],
  [84, 83],
  [101, 66],
  [118, 53],
  [133, 64],
  [152, 50],
  [158, 53],
  [180, 34],
  [197, 25],
  [226, 34],
] as const;
const STOPS = [
  [10, 92],
  [87, 75],
  [150, 58],
  [230, 30],
] as const;

/** The four steps of the discovery, each as a small drawing. */
export function FoundNetwork() {
  const { t } = useI18n();
  const drawings = [
    <g key="dots" className="found-dots">
      {DOTS.map(([x, y], at) => (
        <circle key={at} cx={x} cy={y} r="4" style={{ animationDelay: `${at * 70}ms` }} />
      ))}
    </g>,
    <g key="road">
      <g className="found-dots found-old">
        {DOTS.map(([x, y], at) => (
          <circle key={at} cx={x} cy={y} r="3" />
        ))}
      </g>
      <path className="found-road" d={ROAD} pathLength="1" />
    </g>,
    <g key="line">
      {[-7, -3.5, 0, 3.5, 7].map((aside) => (
        <path key={aside} className="found-ride" d={ROAD} transform={`translate(0 ${aside})`} />
      ))}
      <path className="found-ride found-detour" d="M104 58V30H150V58" />
    </g>,
    <g key="stops">
      <path className="found-road" d={ROAD} pathLength="1" />
      {STOPS.map(([x, y]) => (
        <circle key={x} className="found-stop" cx={x} cy={y} r="6.5" />
      ))}
    </g>,
  ];
  return (
    <ol className="found">
      {drawings.map((drawing, at) => {
        const step = (at + 1) as 1 | 2 | 3 | 4;
        return (
          <li key={step}>
            <svg viewBox="0 0 240 140" aria-hidden="true">
              <path className="found-streets" d={STREETS} />
              {drawing}
            </svg>
            <h3>{t(`landing.step${step}`)}</h3>
            <p>{t(`landing.step${step}Text`)}</p>
          </li>
        );
      })}
    </ol>
  );
}
