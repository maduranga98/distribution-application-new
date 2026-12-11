import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { DuplicateStoreError, StoreBlockedError, saveStore } from '../../data/storesWrite';
import { staffLabel, useStaffUsers } from '../../data/useStaffUsers';
import { t } from '../../lib/i18n';
import {
  emptyStoreValues,
  toStoreFormValues,
  type Store,
  type StoreFormValues,
} from '../../lib/stores';
import {
  Button,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { storeResolver } from './storeResolver';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The store to edit, or null to create one. */
  store: Store | null;
};

export function StoreFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

function FormModal({ onClose, store }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const staff = useStaffUsers(session.companyId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const form = useForm<StoreFormValues>({
    resolver: storeResolver,
    defaultValues: store ? toStoreFormValues(store) : emptyStoreValues(),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;

  const people = staff.status === 'ready' ? staff.rows : [];
  const options = people
    .filter((user) => user.active || user.uid === store?.managerUid)
    .map((user) => ({ value: user.uid, label: staffLabel(user) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  // Keep a manager who is no longer listed (for example removed) visible.
  if (store?.managerUid && !options.some((option) => option.value === store.managerUid)) {
    options.push({ value: store.managerUid, label: store.managerName || store.managerUid });
  }

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSaving(true);
    try {
      const manager = people.find((user) => user.uid === values.managerUid);
      const managerName =
        values.managerUid === ''
          ? ''
          : manager
            ? staffLabel(manager)
            : values.managerUid === store?.managerUid
              ? store.managerName
              : '';
      const result = await saveStore({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        mode: session.company.mode,
        previous: store,
        values,
        managerName,
      });
      toast.show(
        store
          ? result.changed
            ? t('stores.form.saved')
            : t('stores.form.nothingChanged')
          : t('stores.form.created'),
        { tone: 'success' },
      );
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateStoreError) {
        if (caught.conflicts.code) setFieldError('code', { message: 'stores.error.codeUsed' });
        if (caught.conflicts.name) setFieldError('name', { message: 'stores.error.nameUsed' });
      } else if (caught instanceof StoreBlockedError) {
        setError(
          t(caught.blocker === 'default' ? 'stores.blocked.default' : 'stores.blocked.hasStock'),
        );
      } else {
        setError(t('stores.error.save'));
      }
    } finally {
      setSaving(false);
    }
  });

  return (
    <>
      <Modal
        open
        onClose={close}
        title={store ? t('stores.form.editTitle') : t('stores.form.createTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {store ? t('stores.form.save') : t('stores.form.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label={t('stores.form.name')} error={fieldError(errors.name)} required>
              <Input autoComplete="off" {...register('name')} />
            </FormField>
            <FormField
              label={t('stores.form.code')}
              hint={t('stores.form.codeHint')}
              error={fieldError(errors.code)}
              required
            >
              <Input autoComplete="off" className="uppercase" {...register('code')} />
            </FormField>
          </div>
          <FormField label={t('stores.form.address')} error={fieldError(errors.address)}>
            <Textarea rows={2} {...register('address')} />
          </FormField>
          <FormField
            label={t('stores.form.manager')}
            hint={
              staff.status === 'error'
                ? t('stores.form.managerError')
                : t('stores.form.managerHint')
            }
            error={fieldError(errors.managerUid)}
          >
            <Controller
              control={control}
              name="managerUid"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                  onBlur={field.onBlur}
                  placeholder={t('stores.form.noManager')}
                  options={options}
                />
              )}
            />
          </FormField>
          <Controller
            control={control}
            name="active"
            render={({ field }) => (
              <div className="flex flex-col gap-1">
                <Switch
                  checked={field.value}
                  onChange={field.onChange}
                  label={t('stores.form.active')}
                  disabled={store?.isDefault === true}
                />
                {store?.isDefault && (
                  <p className="text-sm text-neutral-500">{t('stores.form.defaultHint')}</p>
                )}
              </div>
            )}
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
        title={t('stores.form.discardTitle')}
        message={t('stores.form.discardBody')}
        confirmLabel={t('stores.form.discard')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
