import { t } from '../../lib/i18n';
import type { CompanyDoc } from '../../lib/settings';
import { Card, FormField, Input, Select } from '../../ui';
import { SectionFooter } from './SectionFooter';
import { ToggleRow } from './ToggleRow';
import { fieldError } from './fieldError';
import type { SectionTabProps } from './types';
import { useSectionForm } from './useSectionForm';

export function SalesTab({ doc, canEdit, onDirtyChange }: SectionTabProps<CompanyDoc>) {
  const { form, onSubmit, discard, saving, dirty, savedAt, error, readOnly } = useSectionForm({
    section: 'sales',
    doc,
    canEdit,
    onDirtyChange,
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-2xl">
      <Card title={t('settings.sales.title')}>
        <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label={t('settings.sales.vatRate')}
              hint={t('settings.sales.vatRateHint')}
              error={fieldError(errors.vatRate)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                {...register('vatRate', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('settings.sales.paymentTerms')}
              hint={t('settings.sales.paymentTermsHint')}
              error={fieldError(errors.defaultPaymentTermsDays)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                {...register('defaultPaymentTermsDays', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('settings.sales.graceDays')}
              hint={t('settings.sales.graceDaysHint')}
              error={fieldError(errors.creditGraceDays)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                {...register('creditGraceDays', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('settings.sales.maxDiscount')}
              hint={t('settings.sales.maxDiscountHint')}
              error={fieldError(errors.maxRepDiscountPercent)}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                {...register('maxRepDiscountPercent', { valueAsNumber: true })}
              />
            </FormField>
            <FormField
              label={t('settings.sales.creditMode')}
              hint={t('settings.sales.creditModeHint')}
              error={fieldError(errors.creditLimitMode)}
            >
              <Select
                options={[
                  { value: 'warn', label: t('settings.sales.creditMode.warn') },
                  { value: 'block', label: t('settings.sales.creditMode.block') },
                ]}
                {...register('creditLimitMode')}
              />
            </FormField>
          </div>
          <ToggleRow
            control={control}
            name="allowFreeReturns"
            label={t('settings.sales.freeReturns')}
            description={t('settings.sales.freeReturnsHint')}
          />
          <ToggleRow
            control={control}
            name="attendanceRequired"
            label={t('settings.sales.attendance')}
            description={t('settings.sales.attendanceHint')}
          />
          <ToggleRow
            control={control}
            name="companySeesShopData"
            label={t('settings.sales.shopData')}
            description={t('settings.sales.shopDataHint')}
          />
        </fieldset>
      </Card>
      <SectionFooter
        saving={saving}
        dirty={dirty}
        savedAt={savedAt}
        error={error}
        readOnly={readOnly}
        onDiscard={discard}
      />
    </form>
  );
}
