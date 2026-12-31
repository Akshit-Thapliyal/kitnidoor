import type { MapName } from '@kitnidoor/map';
import { useId, useState, type KeyboardEvent } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { findPlaces } from './places.ts';

interface Props {
  names: MapName[];
  onPick: (name: MapName) => void;
}

export function PlaceSearch({ names, onPick }: Props) {
  const { t, language } = useI18n();
  const id = useId();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  const results = isOpen ? findPlaces(names, query) : [];
  const isEmpty = isOpen && query.trim() !== '' && results.length === 0;

  const pick = (name: MapName | undefined) => {
    if (!name) return;
    setQuery(name.name);
    setIsOpen(false);
    onPick(name);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setIsOpen(false);
    if (event.key === 'Enter') pick(results[marked]);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined || results.length === 0) return;
    event.preventDefault();
    setMarked((marked + step + results.length) % results.length);
  };

  return (
    <div className="city-search">
      <Icon name="search" />
      <input
        type="text"
        role="combobox"
        aria-label={t('city.search')}
        aria-expanded={results.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={results.length > 0 ? `${id}-${marked}` : undefined}
        placeholder={t('city.search')}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setMarked(0);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onKeyDown={onKeyDown}
      />
      <ul id={`${id}-list`} role="listbox" aria-label={t('city.search')} hidden={!results.length}>
        {results.map((name, index) => (
          // The input keeps the focus and handles the keys, as the combobox pattern asks.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li
            key={`${name.kind} ${name.name}`}
            id={`${id}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === marked}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => pick(name)}
          >
            <span>{language === 'hi' && name.nameHi ? name.nameHi : name.name}</span>
            <small>{t(`kind.${name.kind}`)}</small>
          </li>
        ))}
      </ul>
      <p className={isEmpty ? 'city-search-empty' : 'visually-hidden'} role="status">
        {isEmpty && t('city.nothing')}
        {results.length > 0 && t('city.found', { n: results.length })}
      </p>
    </div>
  );
}
