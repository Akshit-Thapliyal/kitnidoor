import type { Me } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { createWorkspace, fetchMe, signUp } from '../api.ts';
import { AccountFields, Field } from '../components/Field.tsx';
import { ActionError, Loading } from '../components/QueryState.tsx';
import { formText, readAccount } from '../formText.ts';
import { useI18n } from '../i18n/index.tsx';
import { newWorkspacePage, useMe, useSetMe } from '../session.ts';

/** Creates an account with its first workspace, or another workspace for someone signed in. */
export function SignupPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const me = useMe();
  const isSignedIn = Boolean(me.data?.user);

  const create = useMutation({
    mutationFn: async (form: HTMLFormElement): Promise<Me> => {
      const org = {
        orgName: formText(form, 'orgName'),
        kind: formText(form, 'kind') === 'school' ? ('school' as const) : ('other' as const),
      };
      if (!isSignedIn) return signUp({ ...readAccount(form), ...org });
      await createWorkspace(org);
      return fetchMe();
    },
    onSuccess: (updated) => {
      const next = newWorkspacePage(me.data, updated);
      setMe(updated);
      void navigate(next, { viewTransition: true });
    },
  });

  if (me.isPending) return <Loading />;
  return (
    <div className="page narrow">
      <h1>{t('signup.title')}</h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(event.currentTarget);
        }}
      >
        <Field name="orgName" label={t('field.orgName')} error={create.error} />
        <fieldset>
          <legend>{t('field.kind')}</legend>
          <label className="choice">
            <input type="radio" name="kind" value="other" defaultChecked />
            {t('field.kindOther')}
          </label>
          <label className="choice">
            <input type="radio" name="kind" value="school" />
            {t('field.kindSchool')}
          </label>
        </fieldset>
        {!isSignedIn && <AccountFields error={create.error} />}
        <ActionError error={create.error} />
        <button type="submit" className="primary" disabled={create.isPending}>
          {t('signup.submit')}
        </button>
      </form>
      {!isSignedIn && <Link to="/login">{t('signup.haveAccount')}</Link>}
    </div>
  );
}
