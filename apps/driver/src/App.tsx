import { BackgroundGeolocation } from '@capgo/background-geolocation';
import { useMutation } from '@tanstack/react-query';
import { useMemo, useRef, useEffect, useState, type FormEvent } from 'react';
import { linkDevice, setServer } from '../../web/src/api.ts';
import { ActionError } from '../../web/src/components/QueryState.tsx';
import { APP_NAME } from '../../web/src/config.ts';
import { DriverScreen } from '../../web/src/driving/DriverScreen.tsx';
import { formText } from '../../web/src/formText.ts';
import { useI18n } from '../../web/src/i18n/index.tsx';
import { readLink, saveLink, type Link } from './link.ts';
import { createNativeLocation } from './nativeLocation.ts';

const SERVER =
  (import.meta.env.VITE_SERVER as string | undefined) ?? 'https://kitnidoor.onrender.com';

const remember = (link: Link | null) => {
  saveLink(link);
  setServer(SERVER, link?.token ?? null);
};
setServer(SERVER, readLink()?.token ?? null);

export function App() {
  const { t, language, setLanguage } = useI18n();
  const [link, setLink] = useState(readLink);
  const change = (next: Link | null) => {
    remember(next);
    setLink(next);
  };
  return (
    <>
      <header className="site-header">
        <span className="brand">{APP_NAME}</span>
        <button
          type="button"
          className="language"
          lang={language === 'en' ? 'hi' : 'en'}
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
        >
          {t('nav.language')}
        </button>
      </header>
      <main>
        {link ? (
          <Linked key={link.token} link={link} onUnlink={() => change(null)} />
        ) : (
          <LinkForm onLinked={change} />
        )}
      </main>
    </>
  );
}

function LinkForm({ onLinked }: { onLinked: (link: Link) => void }) {
  const { t } = useI18n();
  const link = useMutation({
    mutationFn: (code: string) => linkDevice({ code, label: 'Android phone' }),
    onSuccess: onLinked,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    link.mutate(formText(event.currentTarget, 'code'));
  };
  return (
    <div className="page drive">
      <h1>{t('app.linkTitle')}</h1>
      <p>{t('app.linkHint')}</p>
      <form onSubmit={submit}>
        <label>
          {t('app.code')}
          <input
            name="code"
            className="code"
            required
            minLength={8}
            maxLength={12}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="ABCD-2345"
          />
        </label>
        <ActionError error={link.error} />
        {link.isPending && <p role="status">{t('app.linking')}</p>}
        <button type="submit" className="primary big" disabled={link.isPending}>
          {t('app.link')}
        </button>
      </form>
    </div>
  );
}

function Linked({ link, onUnlink }: { link: Link; onUnlink: () => void }) {
  const { t } = useI18n();
  const { slug, token } = link;
  const words = useRef({ title: '', text: '' });
  useEffect(() => {
    words.current = { title: t('app.notificationTitle'), text: t('app.notificationText') };
  });
  const source = useMemo(
    () =>
      createNativeLocation({
        plugin: BackgroundGeolocation,
        token,
        addressOf: (tripId) =>
          `${SERVER}/api/orgs/${encodeURIComponent(slug)}/trips/${tripId}/native-point`,
        notification: () => words.current,
      }),
    [slug, token],
  );
  return (
    <>
      <DriverScreen slug={slug} source={source} />
      <details className="link-phone">
        <summary>{t('app.battery')}</summary>
        <p>{t('app.batteryHint')}</p>
        <div className="actions">
          <button type="button" onClick={() => void BackgroundGeolocation.openSettings()}>
            {t('app.settings')}
          </button>
          <button
            type="button"
            onClick={() => {
              source.clean?.();
              onUnlink();
            }}
          >
            {t('app.unlink')}
          </button>
        </div>
      </details>
    </>
  );
}
