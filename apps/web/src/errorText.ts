import { ApiRequestError } from './api.ts';
import { en, type MessageKey } from './i18n/en.ts';
import type { Translate } from './i18n/index.tsx';

const isMessageKey = (key: string): key is MessageKey => Object.hasOwn(en, key);

/** A message for the person, in their language if we have one for this error code. */
export function errorText(error: Error, t: Translate): string {
  if (!(error instanceof ApiRequestError)) return t('common.offline');
  const key = `error.${error.code}`;
  return isMessageKey(key) ? t(key) : error.message;
}
