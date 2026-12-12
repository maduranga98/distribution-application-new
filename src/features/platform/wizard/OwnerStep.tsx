import type { UseFormReturn } from 'react-hook-form';
import { t } from '../../../lib/i18n';
import type { WizardValues } from '../../../lib/platform';
import { FormField, Input } from '../../../ui';
import { fieldError } from '../../settings/fieldError';
import { OptionCard } from './OptionCard';

/** Step 3: who owns the company and how they first sign in. */
export function OwnerStep({ form }: { form: UseFormReturn<WizardValues> }) {
  const {
    register,
    watch,
    formState: { errors },
  } = form;
  const credentialMode = watch('credentialMode');

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={t('platform.field.ownerName')}
          error={fieldError(errors.ownerName)}
          required
        >
          <Input autoComplete="off" autoFocus {...register('ownerName')} />
        </FormField>
        <FormField
          label={t('platform.field.ownerEmail')}
          error={fieldError(errors.ownerEmail)}
          required
        >
          <Input type="email" autoComplete="off" {...register('ownerEmail')} />
        </FormField>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-neutral-700">
          {t('platform.field.credentials')}
        </legend>
        <div className="mt-1.5 grid gap-3 md:grid-cols-2">
          <OptionCard
            title={t('platform.credentials.password.title')}
            selected={credentialMode === 'password'}
            value="password"
            {...register('credentialMode')}
          >
            {t('platform.credentials.password.body')}
          </OptionCard>
          <OptionCard
            title={t('platform.credentials.invite.title')}
            selected={credentialMode === 'invite'}
            value="invite"
            {...register('credentialMode')}
          >
            {t('platform.credentials.invite.body')}
          </OptionCard>
        </div>
      </fieldset>
    </div>
  );
}
