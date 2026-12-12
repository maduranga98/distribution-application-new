import type { UseFormReturn } from 'react-hook-form';
import { t } from '../../../lib/i18n';
import type { WizardValues } from '../../../lib/platform';
import { FormField, Input, Textarea } from '../../../ui';
import { fieldError } from '../../settings/fieldError';
import { LogoPicker } from './LogoPicker';

type Props = {
  form: UseFormReturn<WizardValues>;
  logoPreview: string | null;
  logoBusy: boolean;
  logoError: string | null;
  onPickLogo: (file: File) => void;
  onRemoveLogo: () => void;
};

/** Step 1: who the company is. */
export function CompanyStep({
  form,
  logoPreview,
  logoBusy,
  logoError,
  onPickLogo,
  onRemoveLogo,
}: Props) {
  const {
    register,
    watch,
    formState: { errors },
  } = form;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        label={t('platform.field.name')}
        error={fieldError(errors.name)}
        required
        className="sm:col-span-2"
      >
        <Input autoComplete="off" autoFocus {...register('name')} />
      </FormField>
      <FormField
        label={t('platform.field.legalName')}
        error={fieldError(errors.legalName)}
        className="sm:col-span-2"
      >
        <Input autoComplete="off" {...register('legalName')} />
      </FormField>
      <FormField label={t('platform.field.phone')} error={fieldError(errors.phone)}>
        <Input type="tel" autoComplete="off" {...register('phone')} />
      </FormField>
      <FormField label={t('platform.field.email')} error={fieldError(errors.email)}>
        <Input type="email" autoComplete="off" {...register('email')} />
      </FormField>
      <FormField
        label={t('platform.field.address')}
        error={fieldError(errors.address)}
        className="sm:col-span-2"
      >
        <Textarea rows={2} autoComplete="off" {...register('address')} />
      </FormField>
      <FormField label={t('platform.field.vatRegNo')} error={fieldError(errors.vatRegNo)}>
        <Input autoComplete="off" {...register('vatRegNo')} />
      </FormField>
      <div className="sm:col-span-2">
        <LogoPicker
          previewUrl={logoPreview}
          companyName={watch('name')}
          busy={logoBusy}
          error={logoError}
          onPick={onPickLogo}
          onRemove={onRemoveLogo}
        />
      </div>
    </div>
  );
}
