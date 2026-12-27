import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { signInWithEmail } from '../../../src/data/authApi';
import { authErrorKey, errorCode } from '../../../src/lib/authErrors';
import { t } from '../../../src/lib/i18n';
import { repLoginEmail } from '../../../src/lib/teamUsers';
import { Button } from '../../../src/ui/Button';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';

const COMPANY_KEY = 'rep.companyId';

const schema = z.object({
  companyId: z.string().trim().min(1, 'repApp.required'),
  repCode: z.string().trim().min(1, 'repApp.required'),
  password: z.string().min(1, 'repApp.required'),
});

type Values = z.infer<typeof schema>;

export function Login() {
  // A link such as https://rep.example/?c=COMPANY_ID fills the company in.
  const [companyId] = useState(
    () =>
      new URLSearchParams(window.location.search).get('c') ??
      localStorage.getItem(COMPANY_KEY) ??
      '',
  );
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { companyId, repCode: '', password: '' },
  });
  const required = (message: string | undefined) => (message ? t('repApp.required') : undefined);

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      await signInWithEmail(repLoginEmail(values.companyId, values.repCode), values.password);
      localStorage.setItem(COMPANY_KEY, values.companyId);
    } catch (error) {
      setFailure(t(authErrorKey(errorCode(error))));
    }
  });

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="mb-6 text-2xl font-semibold">{t('repApp.login.title')}</h1>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        {failure && (
          <p role="alert" className="text-sm text-red-600">
            {failure}
          </p>
        )}
        <FormField
          label={t('repApp.login.company')}
          hint={t('repApp.login.companyHint')}
          error={required(errors.companyId?.message)}
        >
          <Input autoCapitalize="off" autoCorrect="off" {...register('companyId')} />
        </FormField>
        <FormField label={t('repApp.login.code')} error={required(errors.repCode?.message)}>
          <Input autoCapitalize="characters" autoComplete="username" {...register('repCode')} />
        </FormField>
        <FormField label={t('repApp.login.password')} error={required(errors.password?.message)}>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </FormField>
        <Button type="submit" loading={isSubmitting} className="h-12 w-full">
          {t('repApp.login.submit')}
        </Button>
      </form>
    </main>
  );
}
