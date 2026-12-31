import type { MapName } from '@kitnidoor/map';
import { useEffect, useId, useState, type KeyboardEvent, type Ref } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { findPlaces } from './places.ts';
import { inLanguage } from './wording.ts';

interface Props {
  label: string;
  placeholder: string;
  names: readonly MapName[];
  /** The words of the place that is chosen now. */
  value: string;
  onPick: (name: MapName) => void;
  onClear?: () => void;
  /** Offers the position of the device as the first choice. */
  onSelf?: () => void;
  ref?: Ref<HTMLInputElement>;
}

/** Finds a place while the reader types. The results come from the map file, not from a server. */
export function PlaceField(props: Props) {
  const { label, placeholder, names, value, onPick, onClear, onSelf, ref } = props;
  const { t, language } = useI18n();
  const id = useId();
  const [query, setQuery] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const [marked, setMarked] = useState(0);
  useEffect(() => setQuery(value), [value]);

  const isTyped = query !== value;
  const results = isOpen && isTyped ? findPlaces(names, query) : [];
  const hasSelf = isOpen && onSelf !== undefined && (!isTyped || query === '');
  const count = results.length + (hasSelf ? 1 : 0);
  const isEmpty = isOpen && isTyped && query.trim() !== '' && results.length === 0;

  const pick = (index: number) => {
    const name = results[index - (hasSelf ? 1 : 0)];
    if (hasSelf && index === 0) onSelf();
    else if (name) {
      setQuery(inLanguage(language, name));
      onPick(name);
    } else return;
    setIsOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setIsOpen(false);
      setQuery(value);
    }
    if (event.key === 'Enter') pick(marked);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined || count === 0) return;
    event.preventDefault();
    setMarked((marked + step + count) % count);
  };
  const option = (index: number) => ({
    id: `${id}-${index}`,
    role: 'option',
    tabIndex: -1,
    'aria-selected': index === marked,
    onPointerDown: (event: { preventDefault(): void }) => event.preventDefault(),
    onClick: () => pick(index),
  });

  return (
    <div className="city-field" data-open={count > 0 || isEmpty}>
      <input
        ref={ref}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={count > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={count > 0 ? `${id}-${marked}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setMarked(0);
          setIsOpen(true);
        }}
        onFocus={(event) => {
          event.target.select();
          setMarked(0);
          setIsOpen(true);
        }}
        onBlur={() => {
          setIsOpen(false);
          setQuery(value);
        }}
        onKeyDown={onKeyDown}
      />
      {query !== '' && onClear && (
        <button
          type="button"
          className="city-field-clear"
          aria-label={t('city.clear')}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setQuery('');
            onClear();
          }}
        >
          <Icon name="close" />
        </button>
      )}
      <ul id={`${id}-list`} role="listbox" aria-label={label} hidden={count === 0}>
        {hasSelf && (
          <li key="self" {...option(0)} className="city-field-self">
            <Icon name="locate" />
            <span>{t('way.self')}</span>
          </li>
        )}
        {results.map((name, index) => (
          <li key={`${name.kind} ${name.name}`} {...option(index + (hasSelf ? 1 : 0))}>
            <span>{inLanguage(language, name)}</span>
            <small>{t(`kind.${name.kind}`)}</small>
          </li>
        ))}
      </ul>
      <p className={isEmpty ? 'city-field-empty' : 'visually-hidden'} role="status">
        {isEmpty && t('city.nothing')}
        {results.length > 0 && t('city.found', { n: results.length })}
      </p>
    </div>
  );
}
