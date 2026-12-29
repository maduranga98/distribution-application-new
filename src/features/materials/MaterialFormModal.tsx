import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { DuplicateMaterialError, saveMaterial } from '../../data/materialsWrite';
import { t, type MessageKey } from '../../lib/i18n';
import {
  MATERIAL_UNITS,
  materialQtyToText,
  parseMaterialQty,
  toMaterialValues,
  type Material,
  type MaterialUnit,
  type MaterialValues,
} from '../../lib/materials';
import { Button, FormField, Input, Modal, MoneyInput, Select, Switch, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { materialResolver } from './materialResolver';

type Props = {
  /** The material to edit, or null to create one. */
  material: Material | null;
  onClose: () => void;
};

export function MaterialFormModal({ material, onClose }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const form = useForm<MaterialValues>({
    resolver: materialResolver,
    defaultValues: toMaterialValues(material),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    formState: { errors },
  } = form;
  const unit = useWatch({ control, name: 'unit' });

  const submit = form.handleSubmit(async (values) => {
    setFailed(false);
    setSaving(true);
    try {
      await saveMaterial({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        previous: material,
        values,
      });
      toast.show(t('materials.form.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateMaterialError) {
        form.setError('code', { message: 'materials.error.codeUsed' });
      } else {
        setFailed(true);
      }
      setSaving(false);
    }
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t(material ? 'materials.form.editTitle' : 'materials.form.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('materials.form.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
          <FormField label={t('materials.form.name')} error={fieldError(errors.name)} required>
            <Input autoComplete="off" {...register('name')} />
          </FormField>
          <FormField label={t('materials.form.code')} error={fieldError(errors.code)} required>
            <Input autoComplete="off" className="uppercase" {...register('code')} />
          </FormField>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('materials.form.unit')} hint={t('materials.form.unitHint')} required>
            <Select
              {...register('unit')}
              disabled={material !== null}
              options={MATERIAL_UNITS.map((value) => ({
                value,
                label: t(`materials.unit.${value}` as MessageKey),
              }))}
            />
          </FormField>
          <FormField label={t('materials.form.cost')} error={fieldError(errors.cost)}>
            <Controller
              control={control}
              name="cost"
              render={({ field }) => (
                <MoneyInput value={field.value} onChange={(cents) => field.onChange(cents ?? 0)} />
              )}
            />
          </FormField>
        </div>
        <FormField
          label={t('materials.form.reorder')}
          hint={t('materials.form.reorderHint')}
          error={fieldError(errors.reorderLevel)}
        >
          <Controller
            control={control}
            name="reorderLevel"
            render={({ field }) => (
              <LevelInput key={unit} unit={unit} value={field.value} onChange={field.onChange} />
            )}
          />
        </FormField>
        <FormField label={t('materials.form.supplier')} error={fieldError(errors.supplier)}>
          <Input autoComplete="off" {...register('supplier')} />
        </FormField>
        <Controller
          control={control}
          name="active"
          render={({ field }) => (
            <Switch
              checked={field.value}
              onChange={field.onChange}
              label={t('materials.form.active')}
            />
          )}
        />
        {failed && (
          <p role="alert" className="text-sm text-red-600">
            {t('materials.error.save')}
          </p>
        )}
      </form>
    </Modal>
  );
}

/** Typed in the display unit, kept in base units. An unreadable entry becomes -1, which the form refuses. */
function LevelInput({
  unit,
  value,
  onChange,
}: {
  unit: MaterialUnit;
  value: number;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(() => (value > 0 ? materialQtyToText(value, unit) : ''));
  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const next = event.target.value.trim();
        onChange(next === '' ? 0 : (parseMaterialQty(next, unit) ?? -1));
      }}
    />
  );
}
