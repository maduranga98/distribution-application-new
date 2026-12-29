import { useId, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useCan } from '../../app/useCan';
import { setUserAccess } from '../../data/accessApi';
import { useAccessProfiles } from '../../data/useAccessProfiles';
import type { Role } from '../../lib/access';
import { setRepRoutes } from '../../data/routesWrite';
import { apiErrorCode, createTeamUser, updateTeamUser } from '../../data/teamApi';
import { t } from '../../lib/i18n';
import { routeIdsForRep } from '../../lib/routes';
import {
  assignableRoles,
  buildCreatePayload,
  buildUpdatePayload,
  emptyUserValues,
  findRepCodeConflict,
  loginLabel,
  userFormSchema,
  userToFormValues,
  type CreatableRole,
  type TeamUser,
  type UserFormValues,
} from '../../lib/teamUsers';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  MoneyInput,
  Select,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { teamErrorMessage } from './errors';
import { roleLabel, weekdayLabel } from './labels';
import { schemaResolver } from './schemaResolver';
import type { Credentials } from './TemporaryPasswordModal';
import { readyRows, type TeamData } from './useTeamData';
import { useTeamContext } from './useTeamContext';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The user to edit, or null to create one. */
  user: TeamUser | null;
  data: TeamData;
  /** Limits the roles offered; defaults to every role the caller may create. */
  roles?: readonly Role[];
  /** Called with the temporary password of a newly created user. */
  onCreated: (credentials: Credentials) => void;
};

export function UserFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

function FormModal({ onClose, user, data, roles, onCreated }: Props) {
  const { companyId, actor } = useTeamContext();
  const canCreate = useCan('user.create');
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const users = readyRows(data.users);
  const vehicles = readyRows(data.vehicles);
  const routes = readyRows(data.routes);
  const { distributors } = data;
  const originalRoutes = useMemo(
    () => (user ? routeIdsForRep(routes, user.uid) : []),
    [routes, user],
  );

  const form = useForm<UserFormValues>({
    resolver: schemaResolver<UserFormValues>(userFormSchema),
    defaultValues: user
      ? userToFormValues(user, originalRoutes)
      : emptyUserValues(
          distributors.fixedId ?? '',
          assignableRoles(actor.role).filter((item) => roles?.includes(item) ?? true)[0],
        ),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setValue,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;
  const role = useWatch({ control, name: 'role' });
  const distributorId = useWatch({ control, name: 'distributorId' });
  const isRep = role === 'rep';
  const takesProfile = actor.role === 'owner' && (role === 'manager' || role === 'store');
  const profiles = useAccessProfiles(takesProfile ? companyId : null);
  const [profileId, setProfileId] = useState(user?.accessProfileId ?? '');
  const profileChanged = takesProfile && profileId !== (user?.accessProfileId ?? '');
  const editingRep = user?.role === 'rep';

  const roleOptions = useMemo(() => {
    const allowed: CreatableRole[] = assignableRoles(actor.role).filter(
      (item) => roles?.includes(item) ?? true,
    );
    const base = user
      ? editingRep
        ? ['rep' as const]
        : allowed.filter((r) => r !== 'rep')
      : allowed;
    const list: CreatableRole[] =
      user && !base.includes(user.role as CreatableRole)
        ? [...base, user.role as CreatableRole]
        : base;
    return list.map((value) => ({ value, label: roleLabel(value) }));
  }, [actor.role, user, editingRep, roles]);

  const vehicleOptions = vehicles
    .filter(
      (vehicle) =>
        vehicle.active &&
        vehicle.distributorId === distributorId &&
        (vehicle.repId === null || vehicle.repId === user?.uid),
    )
    .map((vehicle) => ({ value: vehicle.id, label: vehicle.registrationNo }));
  const routeOptions = routes.filter(
    (route) => route.active && route.distributorId === distributorId,
  );

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    const rep = values.role === 'rep';
    if (rep && findRepCodeConflict(values.repCode, users, user?.uid ?? null)) {
      setFieldError('repCode', { message: 'team.error.repCodeUsed' });
      return;
    }

    setSaving(true);
    try {
      if (user) {
        const payload = buildUpdatePayload(user, values);
        const routesChanged = rep && !sameSet(values.routeIds, originalRoutes);
        if (!payload && !routesChanged && !profileChanged) {
          toast.show(t('team.form.nothingChanged'));
          onClose();
          return;
        }
        if (payload) await updateTeamUser(payload);
        if (routesChanged) {
          await setRepRoutes(companyId, actor.uid, user.uid, routes, values.routeIds);
        }
        if (profileChanged) await setUserAccess(user.uid, profileId || null);
        toast.show(t('team.form.saved'), { tone: 'success' });
        onClose();
        return;
      }

      const created = await createTeamUser(buildCreatePayload(values));
      let routeWarning = false;
      if (rep && values.routeIds.length > 0) {
        try {
          await setRepRoutes(companyId, actor.uid, created.uid, routes, values.routeIds);
        } catch {
          routeWarning = true;
        }
      }
      if (profileChanged) {
        try {
          await setUserAccess(created.uid, profileId || null);
        } catch {
          toast.show(t('access.assignFailed'), { tone: 'error' });
        }
      }
      onClose();
      onCreated({
        login: loginLabel({
          role: values.role,
          repCode: created.repCode ?? '',
          email: created.email,
        }),
        name: values.displayName.trim(),
        temporaryPassword: created.temporaryPassword,
        routeWarning,
      });
    } catch (caught) {
      if (apiErrorCode(caught) === 'already-exists') {
        setFieldError(rep ? 'repCode' : 'email', {
          message: rep ? 'team.error.repCodeUsed' : 'team.error.emailUsed',
        });
      } else {
        setError(teamErrorMessage(caught, t('team.error.save')));
      }
    } finally {
      setSaving(false);
    }
  });

  const noDistributors = !distributors.loading && distributors.options.length === 0;

  return (
    <>
      <Modal
        open
        onClose={close}
        size="lg"
        title={user ? t('team.form.editTitle') : t('team.form.createTitle')}
        description={isRep ? t('team.form.repLoginNote') : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form={formId}
              loading={saving}
              disabled={(!user && !canCreate) || noDistributors}
            >
              {user ? t('team.form.save') : t('team.form.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label={t('team.form.role')} required>
              <Select
                options={roleOptions}
                disabled={Boolean(user) && (editingRep || roleOptions.length <= 1)}
                {...register('role')}
              />
            </FormField>
            <FormField label={t('team.form.name')} error={fieldError(errors.displayName)} required>
              <Input autoComplete="off" {...register('displayName')} />
            </FormField>

            {isRep ? (
              <FormField
                label={t('team.form.repCode')}
                hint={t('team.form.repCodeHint')}
                error={fieldError(errors.repCode)}
                required={editingRep}
              >
                <Input
                  autoComplete="off"
                  maxLength={4}
                  className="font-mono uppercase"
                  {...register('repCode')}
                />
              </FormField>
            ) : (
              <FormField
                label={t('team.form.email')}
                hint={user ? t('team.form.emailFixed') : undefined}
                error={fieldError(errors.email)}
                required
              >
                <Input
                  type="email"
                  autoComplete="off"
                  disabled={Boolean(user)}
                  {...register('email')}
                />
              </FormField>
            )}
            {takesProfile && (
              <FormField label={t('access.label')} hint={t('access.hint')}>
                <Select
                  value={profileId}
                  onChange={(event) => setProfileId(event.target.value)}
                  options={[
                    { value: '', label: t('access.full') },
                    ...readyRows(profiles).map((item) => ({ value: item.id, label: item.name })),
                  ]}
                />
              </FormField>
            )}
            <FormField
              label={t('team.form.phone')}
              hint={t('team.form.phoneHint')}
              error={fieldError(errors.phone)}
            >
              <Input type="tel" inputMode="tel" placeholder="07XXXXXXXX" {...register('phone')} />
            </FormField>

            {(isRep || role === 'distributor') && distributors.fixedId === null && (
              <FormField
                label={t('team.form.distributor')}
                hint={user ? t('team.form.distributorFixed') : undefined}
                error={fieldError(errors.distributorId)}
                required
              >
                <Select
                  options={distributors.options}
                  placeholder={t('team.form.chooseDistributor')}
                  disabled={Boolean(user)}
                  {...register('distributorId', {
                    onChange: () => {
                      setValue('vehicleId', '');
                      setValue('routeIds', []);
                    },
                  })}
                />
              </FormField>
            )}

            {isRep && (
              <>
                <FormField
                  label={t('team.form.cashLimit')}
                  hint={t('team.form.cashLimitHint')}
                  error={fieldError(errors.dailyCashLimit)}
                >
                  <Controller
                    control={control}
                    name="dailyCashLimit"
                    render={({ field }) => (
                      <MoneyInput
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      />
                    )}
                  />
                </FormField>
                <FormField label={t('team.form.vehicle')} error={fieldError(errors.vehicleId)}>
                  <Select
                    options={vehicleOptions}
                    placeholder={t('team.form.noVehicle')}
                    disabled={distributorId === ''}
                    {...register('vehicleId')}
                  />
                </FormField>
                <fieldset className="sm:col-span-2">
                  <legend className="mb-1.5 text-sm font-medium text-neutral-700">
                    {t('team.form.routes')}
                  </legend>
                  {routeOptions.length === 0 ? (
                    <p className="text-sm text-neutral-500">
                      {distributorId === ''
                        ? t('team.form.routesChooseDistributor')
                        : t('team.form.routesNone')}
                    </p>
                  ) : (
                    <Controller
                      control={control}
                      name="routeIds"
                      render={({ field }) => (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {routeOptions.map((route) => (
                            <Checkbox
                              key={route.id}
                              label={`${route.name} (${route.code})`}
                              description={route.visitDays.map(weekdayLabel).join(', ')}
                              checked={field.value.includes(route.id)}
                              onChange={(event) =>
                                field.onChange(
                                  event.target.checked
                                    ? [...field.value, route.id]
                                    : field.value.filter((id) => id !== route.id),
                                )
                              }
                            />
                          ))}
                        </div>
                      )}
                    />
                  )}
                </fieldset>
              </>
            )}
          </div>

          {noDistributors && (
            <p role="alert" className="text-sm text-amber-700">
              {t('team.form.noDistributors')}
            </p>
          )}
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
