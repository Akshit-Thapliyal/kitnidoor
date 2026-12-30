import { useId, type InputHTMLAttributes } from 'react';
import { ApiRequestError } from '../api.ts';
import { useI18n } from '../i18n/index.tsx';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  name: 'name' | 'email' | 'password' | 'orgName';
  label: string;
  hint?: string;
  /** The error from sending the form. The field finds out by itself whether it is about it. */
  error: Error | null;
}

export function Field({ name, label, hint, error, ...input }: Props) {
  const { t } = useI18n();
  const id = useId();
  const isWrong =
    error instanceof ApiRequestError &&
    error.fields.some((field) => field.split('.').at(-1) === name);
  const describedBy = [hint && `${id}-hint`, isWrong && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        required
        aria-invalid={isWrong}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      {hint && (
        <p id={`${id}-hint`} className="muted">
          {hint}
        </p>
      )}
      {isWrong && (
        <p id={`${id}-error`} className="field-error">
          {t(name === 'orgName' ? 'invalid.name' : `invalid.${name}`)}
        </p>
      )}
    </div>
  );
}

/** Name, email and new password, as asked for when signing up and when joining. */
export function AccountFields({ error }: { error: Error | null }) {
  const { t } = useI18n();
  return (
    <>
      <Field name="name" label={t('field.name')} autoComplete="name" error={error} />
      <Field
        name="email"
        type="email"
        label={t('field.email')}
        autoComplete="email"
        error={error}
      />
      <Field
        name="password"
        type="password"
        label={t('field.password')}
        hint={t('field.passwordHint')}
        autoComplete="new-password"
        error={error}
      />
    </>
  );
}
