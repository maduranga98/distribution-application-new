import { t } from '../../lib/i18n';
import type { CompanyDoc } from '../../lib/settings';
import { Card, FormField, Input } from '../../ui';
import { SectionFooter } from './SectionFooter';
import { ToggleRow } from './ToggleRow';
import { fieldError } from './fieldError';
import type { SectionTabProps } from './types';
import { useSectionForm } from './useSectionForm';

export function StockTab({ doc, canEdit, onDirtyChange }: SectionTabProps<CompanyDoc>) {
  const { form, onSubmit, discard, saving, dirty, savedAt, error, readOnly } = useSectionForm({
    section: 'stock',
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
      <Card title={t('settings.stock.title')}>
        <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-6">
          <ToggleRow
            control={control}
            name="allowNegativeStock"
            label={t('settings.stock.allowNegative')}
            description={t('settings.stock.allowNegativeHint')}
          />
          <FormField
            label={t('settings.stock.lowThreshold')}
            hint={t('settings.stock.lowThresholdHint')}
            error={fieldError(errors.lowStockThreshold)}
            className="max-w-xs"
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              {...register('lowStockThreshold', { valueAsNumber: true })}
            />
          </FormField>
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
