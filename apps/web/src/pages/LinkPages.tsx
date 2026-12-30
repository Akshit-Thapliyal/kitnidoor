import type { LinkInfo } from '@kitnidoor/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { acceptInvite, inspectLink, resetPassword } from '../api.ts';
import { AccountFields, Field } from '../components/Field.tsx';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { formText, readAccount } from '../formText.ts';
import { useI18n } from '../i18n/index.tsx';
import { roleName } from '../roles.ts';
import { newWorkspacePage, useMe, useSetMe } from '../session.ts';

/** The secret is after the # in the address. Browsers never send that part to any server. */
const useLinkToken = () => useLocation().hash.slice(1);

function OneTimeLink({ children }: { children: (token: string, info: LinkInfo) => ReactNode }) {
  const { t } = useI18n();
  const token = useLinkToken();
  const link = useQuery({
    queryKey: ['link', token],
    queryFn: () => inspectLink(token),
    enabled: token !== '',
    // The answer changes once the link is used, and that must not replace the page in use.
    staleTime: Infinity,
  });
  if (!token) return <p className="notice notice-error">{t('join.noToken')}</p>;
  if (link.isPending) return <Loading />;
  if (link.isError) return <LoadError error={link.error} onRetry={() => void link.refetch()} />;
  return children(token, link.data);
}

export function JoinPage() {
  return (
    <div className="page narrow">
      <OneTimeLink>
        {(token, info) =>
          info.purpose === 'invite' ? <JoinForm token={token} info={info} /> : <WrongKind />
        }
      </OneTimeLink>
    </div>
  );
}

function WrongKind() {
  const { t } = useI18n();
  return <p className="notice notice-error">{t('join.noToken')}</p>;
}

interface JoinProps {
  token: string;
  info: Extract<LinkInfo, { purpose: 'invite' }>;
}

function JoinForm({ token, info }: JoinProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const me = useMe();
  const join = useMutation({
    mutationFn: (form: HTMLFormElement | null) =>
      acceptInvite({ token, ...(form && { account: readAccount(form) }) }),
    onSuccess: (updated) => {
      const next = newWorkspacePage(me.data, updated);
      setMe(updated);
      void navigate(next, { replace: true, viewTransition: true });
    },
  });
  if (me.isPending) return <Loading />;

  const user = me.data?.user;
  return (
    <>
      <h1>{t('join.title', { org: info.orgName })}</h1>
      <p>{t('join.role', { role: t(roleName(info.role)) })}</p>
      {user ? (
        <>
          <ActionError error={join.error} />
          <button
            type="button"
            className="primary"
            disabled={join.isPending}
            onClick={() => join.mutate(null)}
          >
            {t('join.as', { name: user.name })}
          </button>
        </>
      ) : (
        <>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              join.mutate(event.currentTarget);
            }}
          >
            <AccountFields error={join.error} />
            <ActionError error={join.error} />
            <button type="submit" className="primary" disabled={join.isPending}>
              {t('join.submit')}
            </button>
          </form>
          <Link to="/login" state={{ next: `/join#${token}` }}>
            {t('signup.haveAccount')}
          </Link>
        </>
      )}
    </>
  );
}

export function ResetPage() {
  return (
    <div className="page narrow">
      <OneTimeLink>
        {(token, info) => (info.purpose === 'reset' ? <ResetForm token={token} /> : <WrongKind />)}
      </OneTimeLink>
    </div>
  );
}

function ResetForm({ token }: { token: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const reset = useMutation({
    mutationFn: (form: HTMLFormElement) => resetPassword(token, formText(form, 'password')),
    onSuccess: () => {
      // The server ended every session of this account.
      setMe({ user: null, orgs: [] });
      void navigate('/login', { replace: true, state: { notice: 'reset' } });
    },
  });
  return (
    <>
      <h1>{t('reset.title')}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          reset.mutate(event.currentTarget);
        }}
      >
        <Field
          name="password"
          type="password"
          label={t('field.newPassword')}
          hint={t('field.passwordHint')}
          autoComplete="new-password"
          error={reset.error}
        />
        <ActionError error={reset.error} />
        <button type="submit" className="primary" disabled={reset.isPending}>
          {t('reset.submit')}
        </button>
      </form>
    </>
  );
}
