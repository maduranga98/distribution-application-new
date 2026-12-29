import { Controller, useFieldArray, type Control } from 'react-hook-form';
import { COST_KINDS, MAX_COST_LINES, type CostingValues } from '../../lib/costing';
import { t } from '../../lib/i18n';
import { Button, Card, FormField, IconButton, Input, MoneyInput, Select } from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { fieldError } from '../settings/fieldError';

export function ExtraLines({ control }: { control: Control<CostingValues> }) {
  const { fields, append, remove } = useFieldArray({ control, name: 'extras' });

  return (
    <Card title={t('costing.extras.title')}>
      <div className="flex flex-col gap-4">
        {fields.map((field, index) => (
          <div key={field.id} className="flex flex-wrap items-start gap-3">
            <Controller
              control={control}
              name={`extras.${index}.kind`}
              render={({ field: input }) => (
                <FormField label={t('costing.extras.kind')} className="w-32">
                  <Select
                    {...input}
                    options={COST_KINDS.map((kind) => ({
                      value: kind,
                      label: t(`costing.kind.${kind}`),
                    }))}
                  />
                </FormField>
              )}
            />
            <Controller
              control={control}
              name={`extras.${index}.label`}
              render={({ field: input, fieldState }) => (
                <FormField
                  label={t('costing.extras.label')}
                  error={fieldError(fieldState.error)}
                  className="min-w-40 flex-1"
                >
                  <Input autoComplete="off" {...input} />
                </FormField>
              )}
            />
            <Controller
              control={control}
              name={`extras.${index}.amount`}
              render={({ field: input, fieldState }) => (
                <FormField
                  label={t('costing.extras.amount')}
                  error={fieldError(fieldState.error)}
                  className="w-40"
                >
                  <MoneyInput
                    value={Number.isFinite(input.value) ? input.value : null}
                    onChange={(cents) => input.onChange(cents ?? Number.NaN)}
                    onBlur={input.onBlur}
                  />
                </FormField>
              )}
            />
            <div className="pt-7">
              <IconButton
                label={t('costing.removeLine')}
                icon={<CloseIcon />}
                onClick={() => remove(index)}
              />
            </div>
          </div>
        ))}
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={fields.length >= MAX_COST_LINES}
            onClick={() => append({ kind: 'packing', label: '', amount: Number.NaN })}
          >
            {t('costing.extras.add')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
