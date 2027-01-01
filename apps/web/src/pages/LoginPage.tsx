import { useMutation } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router';
import { logIn } from '../api.ts';
import { Field } from '../components/Field.tsx';
import { ActionError } from '../components/QueryState.tsx';
import { formText } from '../formText.ts';
import { useI18n } from '../i18n/index.tsx';
import { useSetMe } from '../session.ts';

export function LoginPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  // Set only by our own pages, never from the address, so nobody can craft a redirect link.
  const { next = '/workspaces', notice } = (useLocation().state ?? {}) as {
    next?: string;
    notice?: 'reset';
  };

  const login = useMutation({
    mutationFn: (form: HTMLFormElement) =>
      logIn({ email: formText(form, 'email'), password: formText(form, 'password') }),
    onSuccess: (me) => {
      setMe(me);
      void navigate(next, { replace: true });
    },
  });

  return (
    <div className="page narrow">
      <h1>{t('login.title')}</h1>
      {notice === 'reset' && (
        <p className="notice" role="status">
          {t('reset.done')}
        </p>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate(event.currentTarget);
        }}
      >
        <Field
          name="email"
          type="email"
          label={t('field.email')}
          autoComplete="username"
          error={login.error}
        />
        <Field
          name="password"
          type="password"
          label={t('field.password')}
          autoComplete="current-password"
          error={login.error}
        />
        <ActionError error={login.error} />
        <button type="submit" className="primary" disabled={login.isPending}>
          {t('login.submit')}
        </button>
      </form>
      <p className="muted">{t('login.forgot')}</p>
      <Link to="/signup">{t('login.new')}</Link>
    </div>
  );
}
