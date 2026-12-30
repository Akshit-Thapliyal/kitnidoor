import type { DepartureInput } from '@kitnidoor/shared';
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function describeDays(weekdays: number[]): string {
  const days = [...weekdays].sort((a, b) => a - b).join('');
  if (days === '1234567') return 'Every day';
  if (days === '12345') return 'Monday to Friday';
  if (days === '123456') return 'Monday to Saturday';
  return [...days].map((day) => DAYS[Number(day) - 1]).join(', ');
}

interface Props {
  departures: DepartureInput[];
  onChange: (departures: DepartureInput[]) => void;
}

export function Departures({ departures, onChange }: Props) {
  const [localTime, setLocalTime] = useState('07:30');
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]);
  const toggle = (day: number) =>
    setWeekdays(weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day]);
  const add = () =>
    onChange(
      [...departures, { localTime, weekdays: [...weekdays].sort((a, b) => a - b) }].sort((a, b) =>
        a.localTime.localeCompare(b.localTime),
      ),
    );
  return (
    <>
      {departures.length === 0 && (
        <p className="muted">No departures yet. Riders will not see when the next bus leaves.</p>
      )}
      <ul className="departures">
        {departures.map((departure, index) => (
          <li key={`${departure.localTime}-${index}`}>
            <strong>{departure.localTime}</strong>
            <span>{describeDays(departure.weekdays)}</span>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove the ${departure.localTime} departure`}
              onClick={() => onChange(departures.filter((_, other) => other !== index))}
            >
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
      <div className="departure-form">
        <label>
          Leaves the first stop at
          <input
            type="time"
            value={localTime}
            onChange={({ target }) => setLocalTime(target.value)}
          />
        </label>
        <fieldset className="days">
          <legend className="visually-hidden">Days</legend>
          {DAYS.map((name, index) => (
            <label key={name} className="day">
              <input
                type="checkbox"
                checked={weekdays.includes(index + 1)}
                onChange={() => toggle(index + 1)}
              />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={!localTime || weekdays.length === 0} onClick={add}>
          Add departure
        </button>
      </div>
    </>
  );
}
