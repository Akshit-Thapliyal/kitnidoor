import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { logOut } from '../api.ts';
import { useI18n } from '../i18n/index.tsx';
import { useSetMe } from '../session.ts';
import { ActionError } from './QueryState.tsx';

export function LogOutButton() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const leave = useMutation({
    mutationFn: logOut,
    onSuccess: () => {
      setMe({ user: null, orgs: [] });
      void navigate('/');
    },
  });
  return (
    <>
      <button type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
        {t('nav.logout')}
      </button>
      <ActionError error={leave.error} />
    </>
  );
}
