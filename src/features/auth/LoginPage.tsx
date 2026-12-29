import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { signInWithEmail } from '../../data/authApi';
import { authErrorKey, errorCode, safeRedirectPath } from '../../lib/authErrors';
import { t } from '../../lib/i18n';
import { toAuthEmail } from '../../lib/signInName';
import { Button } from '../../ui/Button';
import { FormField } from '../../ui/FormField';
import { Input } from '../../ui/Input';
import { AuthLayout, FormError } from './AuthLayout';
import { PasswordInput } from './PasswordInput';

type LoginValues = { email: string; password: string };

function createSchema() {
  return z.object({
    // A username or an email; a wrong one gets the same answer as a wrong password.
    email: z.string().trim().min(1, t('auth.validation.nameRequired')),
    password: z.string().min(1, t('auth.validation.passwordRequired')),
  });
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const schema = useMemo(() => createSchema(), []);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const from = safeRedirectPath((location.state as { from?: unknown } | null)?.from);

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setSubmitError(null);
    try {
      await signInWithEmail(toAuthEmail(email), password);
      navigate(from, { replace: true });
    } catch (error) {
      setSubmitError(t(authErrorKey(errorCode(error))));
    }
  });

  return (
    <AuthLayout title={t('auth.title')} subtitle={t('auth.subtitle')}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-4">
        {submitError && <FormError message={submitError} />}
        <FormField label={t('auth.signInName')} error={errors.email?.message} required>
          <Input
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="username"
            autoFocus
            className="h-11"
            {...register('email')}
          />
        </FormField>
        <FormField label={t('auth.password')} error={errors.password?.message} required>
          <PasswordInput
            visible={showPassword}
            onToggle={() => setShowPassword((current) => !current)}
            {...register('password')}
          />
        </FormField>
        <Link
          to="/forgot-password"
          className="-mt-1 self-end text-sm font-medium text-accent-700 hover:underline"
        >
          {t('auth.forgot')}
        </Link>
        <Button type="submit" loading={isSubmitting} className="mt-2 h-11 w-full">
          {t('auth.signIn')}
        </Button>
      </form>
    </AuthLayout>
  );
}
