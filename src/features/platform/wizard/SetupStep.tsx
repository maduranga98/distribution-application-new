import { useMemo } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { t } from '../../../lib/i18n';
import { PLANS, timeZoneOptions, type WizardValues } from '../../../lib/platform';
import { FormField, Input, Select, Switch } from '../../../ui';
import { fieldError } from '../../settings/fieldError';
import { OptionCard } from './OptionCard';

/** Step 2: how the company runs. */
export function SetupStep({ form }: { form: UseFormReturn<WizardValues> }) {
  const {
    register,
    control,
    watch,
    formState: { errors },
  } = form;
  const mode = watch('mode');
  const zones = useMemo(() => timeZoneOptions().map((zone) => ({ value: zone, label: zone })), []);

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="text-sm font-medium text-neutral-700">
          {t('platform.field.mode')}
          <span className="ml-0.5 text-red-600" aria-hidden="true">
            *
          </span>
        </legend>
        <div className="mt-1.5 grid gap-3 md:grid-cols-2">
          <OptionCard
            title={t('platform.mode.principal.title')}
            selected={mode === 'principal'}
            value="principal"
            {...register('mode')}
          >
            {t('platform.mode.principal.body')}
          </OptionCard>
          <OptionCard
            title={t('platform.mode.direct.title')}
            selected={mode === 'direct'}
            value="direct"
            {...register('mode')}
          >
            {t('platform.mode.direct.body')}
          </OptionCard>
        </div>
        {errors.mode && (
          <p role="alert" className="mt-1.5 text-sm text-red-600">
            {fieldError(errors.mode)}
          </p>
        )}
        <p
          role="note"
          className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          {t('platform.mode.warning')}
        </p>
      </fieldset>

      {mode === 'direct' && (
        <FormField
          label={t('platform.field.distributorName')}
          hint={t('platform.field.distributorName.hint')}
          error={fieldError(errors.distributorName)}
          required
        >
          <Input autoComplete="off" {...register('distributorName')} />
        </FormField>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={t('platform.field.invoicePrefix')}
          hint={t('platform.field.invoicePrefix.hint')}
          error={fieldError(errors.invoicePrefix)}
          required
        >
          <Input
            autoComplete="off"
            maxLength={6}
            className="uppercase"
            {...register('invoicePrefix')}
          />
        </FormField>
        <FormField label={t('platform.field.plan')} error={fieldError(errors.plan)} required>
          <Select
            options={PLANS.map((plan) => ({ value: plan, label: t(`platform.plan.${plan}`) }))}
            {...register('plan')}
          />
        </FormField>
        <FormField
          label={t('platform.field.timezone')}
          error={fieldError(errors.timezone)}
          required
        >
          <Select options={zones} {...register('timezone')} />
        </FormField>
        <FormField
          label={t('platform.field.vatRate')}
          hint={t('platform.field.vatRate.hint')}
          error={fieldError(errors.vatRate)}
          required
        >
          <Input inputMode="numeric" autoComplete="off" {...register('vatRate')} />
        </FormField>
        <FormField
          label={t('platform.field.paymentTerms')}
          error={fieldError(errors.defaultPaymentTermsDays)}
          required
        >
          <Input inputMode="numeric" autoComplete="off" {...register('defaultPaymentTermsDays')} />
        </FormField>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-neutral-700">{t('platform.field.sms')}</span>
          <Controller
            control={control}
            name="smsEnabled"
            render={({ field }) => (
              <Switch
                checked={field.value}
                onChange={field.onChange}
                label={t('platform.field.smsEnabled')}
                className="h-10"
              />
            )}
          />
          <p className="text-sm text-neutral-500">{t('platform.field.sms.hint')}</p>
        </div>
      </div>
    </div>
  );
}
