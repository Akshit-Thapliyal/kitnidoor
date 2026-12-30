import type { DraftStop } from '@kitnidoor/shared';
import { Icon } from '../components/Icon.tsx';
import { moveItem } from './draft.ts';

interface Props {
  stops: DraftStop[];
  problemIndex: number | undefined;
  onChange: (stops: DraftStop[], tag?: string) => void;
}

export function StopRows({ stops, problemIndex, onChange }: Props) {
  const change = (index: number, update: Partial<DraftStop>, tag: string) =>
    onChange(
      stops.map((stop, other) => (other === index ? { ...stop, ...update } : stop)),
      `${tag}-${index}`,
    );
  return (
    <ol className="stop-rows">
      {stops.map((stop, index) => {
        const name = stop.name || `stop ${index + 1}`;
        return (
          <li key={index} className={index === problemIndex ? 'has-problem' : undefined}>
            <span className="stop-handle" aria-hidden="true">
              {index + 1}
            </span>
            <input
              className="stop-row-name"
              value={stop.name}
              maxLength={80}
              aria-label={`Name of stop ${index + 1}`}
              aria-invalid={stop.name.trim() === ''}
              onChange={({ target }) => change(index, { name: target.value }, 'name')}
            />
            <label className="minutes">
              <input
                type="number"
                min={0}
                max={1440}
                inputMode="numeric"
                aria-label={`Minutes from the start to ${name}`}
                value={stop.plannedOffsetS === null ? '' : Math.round(stop.plannedOffsetS / 60)}
                onChange={({ target }) => {
                  const minutes = Math.min(1440, Math.max(0, Math.round(Number(target.value))));
                  const plannedOffsetS = target.value === '' ? null : minutes * 60;
                  change(index, { plannedOffsetS }, 'time');
                }}
              />
              min
            </label>
            <span className="row-buttons">
              <button
                type="button"
                className="icon-button"
                disabled={index === 0}
                aria-label={`Move ${name} earlier`}
                onClick={() => onChange(moveItem(stops, index, index - 1))}
              >
                <Icon name="up" />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={index === stops.length - 1}
                aria-label={`Move ${name} later`}
                onClick={() => onChange(moveItem(stops, index, index + 1))}
              >
                <Icon name="down" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(stops.filter((_, other) => other !== index))}
              >
                <Icon name="close" />
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
