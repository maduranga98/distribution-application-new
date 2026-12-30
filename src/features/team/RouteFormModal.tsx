import { useId, useState } from 'react';
import { Controller, useForm, useWatch, type FieldError } from 'react-hook-form';
import { createRoute, updateRoute } from '../../data/routesWrite';
import { t } from '../../lib/i18n';
import {
  WEEKDAYS,
  emptyRouteValues,
  findRouteCodeConflict,
  nextRouteCode,
  routeFormSchema,
  routeToFormValues,
  type Route,
  type RouteFormValues,
} from '../../lib/routes';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { teamErrorMessage } from './errors';
import { weekdayLabel } from './labels';
import { schemaResolver } from './schemaResolver';
import { readyRows, type TeamData } from './useTeamData';
import { useTeamContext } from './useTeamContext';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The route to edit, or null to create one. */
  route: Route | null;
  data: TeamData;
};

export function RouteFormModal(props: Props) {
  return props.open ? <FormModal {...props} /> : null;
}

function FormModal({ onClose, route, data }: Props) {
  const { companyId, actor } = useTeamContext();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const routes = readyRows(data.routes);
  const reps = readyRows(data.users).filter((user) => user.role === 'rep');
  const { distributors } = data;

  const form = useForm<RouteFormValues>({
    resolver: schemaResolver<RouteFormValues>(routeFormSchema),
    defaultValues: route
      ? routeToFormValues(route)
      : { ...emptyRouteValues(distributors.fixedId ?? ''), code: nextRouteCode(routes) },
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

  const repOptions = reps.filter(
    (rep) => rep.distributorId === distributorId && (rep.active || route?.repIds.includes(rep.uid)),
  );

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    // A new route's code is worked out when saving, from the routes there are now.
    if (!route) values = { ...values, code: nextRouteCode(routes) };
    if (findRouteCodeConflict(values.code, routes, route?.id ?? null)) {
      setFieldError('code', { message: 'team.error.routeCodeUsed' });
      return;
    }
    setSaving(true);
    try {
      if (route) await updateRoute(companyId, actor.uid, route.id, values);
      else await createRoute(companyId, actor.uid, values);
      toast.show(route ? t('team.form.saved') : t('team.routes.created'), { tone: 'success' });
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
        size="lg"
        title={route ? t('team.routes.editTitle') : t('team.routes.createTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form={formId}
              loading={saving}
              disabled={data.routes.status !== 'ready'}
            >
              {route ? t('team.form.save') : t('team.routes.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label={t('team.routes.name')} error={fieldError(errors.name)} required>
              <Input autoComplete="off" {...register('name')} />
            </FormField>
            {route && (
              <FormField
                label={t('team.routes.code')}
                hint={t('team.routes.codeHint')}
                error={fieldError(errors.code)}
                required
              >
                <Input autoComplete="off" className="font-mono uppercase" {...register('code')} />
              </FormField>
            )}
            {distributors.fixedId === null && (
              <FormField
                label={t('team.form.distributor')}
                hint={route ? t('team.form.distributorFixed') : undefined}
                error={fieldError(errors.distributorId)}
                required
              >
                <Select
                  options={distributors.options}
                  placeholder={t('team.form.chooseDistributor')}
                  disabled={Boolean(route)}
                  {...register('distributorId', { onChange: () => setValue('repIds', []) })}
                />
              </FormField>
            )}
            <FormField label={t('team.routes.area')} error={fieldError(errors.area)}>
              <Input autoComplete="off" {...register('area')} />
            </FormField>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-neutral-700">
              {t('team.routes.visitDays')}
              <span className="ml-0.5 text-red-600" aria-hidden="true">
                *
              </span>
            </legend>
            <Controller
              control={control}
              name="visitDays"
              render={({ field }) => (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {WEEKDAYS.map((day) => (
                    <Checkbox
                      key={day}
                      label={weekdayLabel(day)}
                      checked={field.value.includes(day)}
                      onChange={(event) =>
                        field.onChange(
                          event.target.checked
                            ? WEEKDAYS.filter((d) => d === day || field.value.includes(d))
                            : field.value.filter((d) => d !== day),
                        )
                      }
                    />
                  ))}
                </div>
              )}
            />
            {errors.visitDays && (
              <p role="alert" className="mt-1 text-sm text-red-600">
                {fieldError(errors.visitDays as FieldError | undefined)}
              </p>
            )}
          </fieldset>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-neutral-700">
              {t('team.routes.reps')}
            </legend>
            {repOptions.length === 0 ? (
              <p className="text-sm text-neutral-500">
                {distributorId === ''
                  ? t('team.form.routesChooseDistributor')
                  : t('team.routes.noReps')}
              </p>
            ) : (
              <Controller
                control={control}
                name="repIds"
                render={({ field }) => (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {repOptions.map((rep) => (
                      <Checkbox
                        key={rep.uid}
                        label={rep.displayName}
                        description={rep.repCode}
                        checked={field.value.includes(rep.uid)}
                        onChange={(event) =>
                          field.onChange(
                            event.target.checked
                              ? [...field.value, rep.uid]
                              : field.value.filter((id) => id !== rep.uid),
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              />
            )}
          </fieldset>

          <Switch
            checked={active}
            onChange={(next) => setValue('active', next, { shouldDirty: true })}
            label={t('team.routes.active')}
          />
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
