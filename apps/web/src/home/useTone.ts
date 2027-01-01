import { useSyncExternalStore } from 'react';

const dark = () => matchMedia('(prefers-color-scheme: dark)');

/** Light or dark, as the device asks for it. */
export const useTone = (): 'light' | 'dark' =>
  useSyncExternalStore(
    (onChange) => {
      const query = dark();
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => (dark().matches ? 'dark' : 'light'),
  );
