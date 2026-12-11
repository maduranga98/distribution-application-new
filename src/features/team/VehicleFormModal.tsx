import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { createVehicle, updateVehicle } from '../../data/vehiclesWrite';
import { assignVehicle } from '../../data/teamApi';
import { t } from '../../lib/i18n';
import {
  VEHICLE_TYPES,
  emptyVehicleValues,
  findRegistrationConflict,
  toVehicleWrite,
  vehicleFormSchema,
  vehicleToFormValues,
  type Vehicle,
  type VehicleFormValues,
} from '../../lib/vehicles';
import { Button, ConfirmDialog, FormField, Input, Modal, Select, Switch, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { teamErrorMessage } from './errors';
import { vehicleTypeLabel } from './labels';
import { schemaResolver } from './schemaResolver';
import { readyRows, type TeamData } from './useTeamData';
import { useTeamContext } from './useTeamContext';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The vehicle to edit, or null to create one. */
  vehicle: Vehicle | null;
  data: TeamData;
};

export function VehicleFormModal(props: Props) {
  return props.open ? <FormModal {...props} /> : null;
}

function FormModal({ onClose, vehicle, data }: Props) {
  const { companyId, actor } = useTeamContext();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const vehicles = readyRows(data.vehicles);
  const reps = readyRows(data.users).filter((user) => user.role === 'rep');
  const { distributors } = data;

  const form = useForm<VehicleFormValues>({
    resolver: schemaResolver<VehicleFormValues>(vehicleFormSchema),
    defaultValues: vehicle
      ? vehicleToFormValues(vehicle)
      : emptyVehicleValues(distributors.fixedId ?? ''),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setValue,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;
  const distributorId = useWatch({ control, name: 'distributorId' });
  const active = useWatch({ control, name: 'active' });

  const repOptions = reps
    .filter((rep) => rep.active && rep.distributorId === distributorId)
    .map((rep) => ({ value: rep.uid, label: `${rep.displayName} (${rep.repCode})` }));

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    if (findRegistrationConflict(values.registrationNo, vehicles, vehicle?.id ?? null)) {
      setFieldError('registrationNo', { message: 'team.error.registrationUsed' });
      return;
    }
    if (!values.active && values.repId !== '') {
      setFieldError('active', { message: 'team.error.unassignFirst' });
      return;
    }

    setSaving(true);
    try {
      const write = toVehicleWrite({ ...values, capacityKg: values.capacityKg ?? 0 });
      let id: string;
      if (vehicle) {
        id = vehicle.id;
        const { distributorId: unchanged, ...editable } = write;
        void unchanged;
        await updateVehicle(companyId, actor.uid, id, editable);
      } else {
        id = await createVehicle(companyId, actor.uid, write);
      }
      const previousRep = vehicle?.repId ?? '';
      if (values.repId !== previousRep) {
        try {
          await assignVehicle(id, values.repId === '' ? null : values.repId);
        } catch (caught) {
          toast.show(teamErrorMessage(caught, t('team.vehicles.assignFailed')), { tone: 'error' });
          if (!vehicle) {
            onClose();
            return;
          }
          setError(teamErrorMessage(caught, t('team.vehicles.assignFailed')));
          return;
        }
      }
      toast.show(vehicle ? t('team.form.saved') : t('team.vehicles.created'), { tone: 'success' });
      onClose();
    } catch (caught) {
      setError(teamErrorMessage(caught, t('team.error.save')));
    } finally {
      setSaving(false);
    }
  });

  return (
    <>
      <Modal
        open
        onClose={close}
        size="md"
        title={vehicle ? t('team.vehicles.editTitle') : t('team.vehicles.createTitle')}
        description={t('team.vehicles.locationNote')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {vehicle ? t('team.form.save') : t('team.vehicles.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label={t('team.vehicles.registration')}
              error={fieldError(errors.registrationNo)}
              required
            >
              <Input autoComplete="off" className="uppercase" {...register('registrationNo')} />
            </FormField>
            <FormField label={t('team.vehicles.type')} required>
              <Select
                options={VEHICLE_TYPES.map((type) => ({
                  value: type,
                  label: vehicleTypeLabel(type),
                }))}
                {...register('type')}
              />
            </FormField>
            <FormField
              label={t('team.vehicles.capacity')}
              hint={t('team.vehicles.capacityHint')}
              error={fieldError(errors.capacityKg)}
              required
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                {...register('capacityKg', { valueAsNumber: true })}
              />
            </FormField>
            {distributors.fixedId === null && (
              <FormField
                label={t('team.form.distributor')}
                hint={vehicle ? t('team.form.distributorFixed') : undefined}
                error={fieldError(errors.distributorId)}
                required
              >
                <Select
                  options={distributors.options}
                  placeholder={t('team.form.chooseDistributor')}
                  disabled={Boolean(vehicle)}
                  {...register('distributorId', { onChange: () => setValue('repId', '') })}
                />
              </FormField>
            )}
            <FormField
              label={t('team.vehicles.rep')}
              hint={t('team.vehicles.repHint')}
              error={fieldError(errors.repId)}
            >
              <Select
                options={repOptions}
                placeholder={t('team.vehicles.noRep')}
                disabled={distributorId === ''}
                {...register('repId')}
              />
            </FormField>
          </div>
          <div>
            <Switch
              checked={active}
              onChange={(next) => setValue('active', next, { shouldDirty: true })}
              label={t('team.vehicles.active')}
            />
            {errors.active && (
              <p role="alert" className="mt-1 text-sm text-red-600">
                {fieldError(errors.active)}
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('team.discard.title')}
        message={t('team.discard.body')}
        confirmLabel={t('team.discard.confirm')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
