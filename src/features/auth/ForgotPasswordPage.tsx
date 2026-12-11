import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { requestPasswordReset } from '../../data/authApi';
import { authErrorKey, errorCode } from '../../lib/authErrors';
import { t } from '../../lib/i18n';
import { Button } from '../../ui/Button';
import { FormField } from '../../ui/FormField';
import { Input } from '../../ui/Input';
import { AuthLayout, FormError } from './AuthLayout';

type ResetValues = { email: string };

function createSchema() {
  return z.object({
    email: z
      .string()
      .trim()
      .min(1, t('auth.validation.emailRequired'))
      .pipe(z.email(t('auth.validation.emailInvalid'))),
  });
}

const BACK_LINK_CLASS = 'text-center text-sm text-accent-700 hover:underline';

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const schema = useMemo(() => createSchema(), []);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = handleSubmit(async ({ email }) => {
    setSubmitError(null);
    try {
      await requestPasswordReset(email);
      setSentTo(email);
    } catch (error) {
      const code = errorCode(error);
      // Do not reveal whether an account exists for this email.
      if (code === 'auth/user-not-found' || code === 'auth/invalid-email') {
        setSentTo(email);
        return;
      }
      setSubmitError(t(authErrorKey(code)));
    }
  });

  if (sentTo) {
    return (
      <AuthLayout title={t('auth.reset.sentTitle')}>
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm text-neutral-600">
            {t('auth.reset.sentBody', { email: sentTo })}
          </p>
          <Link to="/login" className={BACK_LINK_CLASS}>
            {t('auth.backToSignIn')}
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('auth.reset.title')} subtitle={t('auth.reset.body')}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
        {submitError && <FormError message={submitError} />}
        <FormField label={t('auth.email')} error={errors.email?.message} required>
          <Input type="email" autoComplete="username" autoFocus {...register('email')} />
        </FormField>
        <Button type="submit" loading={isSubmitting} className="mt-2 w-full">
          {t('auth.reset.send')}
        </Button>
        <Link to="/login" className={BACK_LINK_CLASS}>
          {t('auth.backToSignIn')}
        </Link>
      </form>
    </AuthLayout>
  );
}
