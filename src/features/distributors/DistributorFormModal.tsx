import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import {
  DeactivationBlockedError,
  DuplicateDistributorError,
  saveDistributor,
  updateOwnContact,
} from '../../data/distributorsWrite';
import {
  emptyDistributorValues,
  findConflicts,
  parseLkMobile,
  toFormValues,
  type DeactivationBlocker,
  type Distributor,
  type DistributorFormValues,
} from '../../lib/distributors';
import { t } from '../../lib/i18n';
import {
  Button,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  MoneyInput,
  Switch,
  Textarea,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { BlockerList } from './BlockerList';
import { contactResolver, distributorResolver } from './distributorResolver';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The distributor to edit, or null to create one. */
  distributor: Distributor | null;
  /** Every distributor, for instant duplicate checks (the server re-checks on save). */
  distributors: readonly Distributor[];
  /** Used for new distributors' payment terms. */
  defaultPaymentTermsDays: number;
  onSaved?: (id: string) => void;
  /**
   * 'full' (the default) is the staff form. 'contact' is the distributor's own,
   * limited form: only phone, SMS number, email, address and notes are shown (the
   * rest is not rendered at all) and only those are saved. It needs `distributor`.
   */
  mode?: 'full' | 'contact';
};

export function DistributorFormModal(props: Props) {
  // Mounted only while open, so the form starts fresh every time.
  return props.open ? <FormModal {...props} /> : null;
}

function FormModal({
  onClose,
  distributor,
  distributors,
  defaultPaymentTermsDays,
  onSaved,
  mode = 'full',
}: Props) {
  const limited = mode === 'contact' && distributor !== null;
  const session = useReadySession();
  const toast = useToast();
  const formId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<DeactivationBlocker[]>([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const form = useForm<DistributorFormValues>({
    resolver: limited ? contactResolver : distributorResolver,
    defaultValues: distributor
      ? toFormValues(distributor)
      : emptyDistributorValues(defaultPaymentTermsDays),
    mode: 'onTouched',
  });
  const {
    register,
    control,
    setError: setFieldError,
    formState: { errors, isDirty },
  } = form;

  const close = () => {
    if (isDirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setBlockers([]);

    if (limited) {
      setSaving(true);
      try {
        const result = await updateOwnContact({
          companyId: session.companyId,
          actor: {
            uid: session.user.uid,
            email: session.user.email,
            displayName: session.user.displayName,
            role: session.role,
          },
          distributorId: distributor.id,
          previous: distributor,
          values,
        });
        toast.show(
          result.changed ? t('distributors.contact.saved') : t('distributors.form.nothingChanged'),
          { tone: 'success' },
        );
        onSaved?.(distributor.id);
        onClose();
      } catch {
        setError(t('distributors.error.save'));
      } finally {
        setSaving(false);
      }
      return;
    }

    const phone = parseLkMobile(values.phone) ?? values.phone;
    const conflicts = findConflicts(
      { code: values.code, phone },
      distributors,
      distributor?.id ?? null,
    );
    if (conflicts.code) setFieldError('code', { message: 'distributors.error.codeUsed' });
    if (conflicts.phone) setFieldError('phone', { message: 'distributors.error.phoneUsed' });
    if (conflicts.code || conflicts.phone) return;

    setSaving(true);
    try {
      const result = await saveDistributor({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        previous: distributor,
        values,
      });
      toast.show(
        distributor
          ? result.changed
            ? t('distributors.form.saved')
            : t('distributors.form.nothingChanged')
          : t('distributors.form.created'),
        { tone: 'success' },
      );
      onSaved?.(result.id);
      onClose();
    } catch (caught) {
      if (caught instanceof DuplicateDistributorError) {
        if (caught.conflicts.code)
          setFieldError('code', { message: 'distributors.error.codeUsed' });
        if (caught.conflicts.phone) {
          setFieldError('phone', { message: 'distributors.error.phoneUsed' });
        }
      } else if (caught instanceof DeactivationBlockedError) {
        setBlockers(caught.blockers);
      } else {
        setError(t('distributors.error.save'));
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
        size="lg"
        title={
          limited
            ? t('distributors.contact.title')
            : distributor
              ? t('distributors.form.editTitle')
              : t('distributors.form.createTitle')
        }
        description={limited ? t('distributors.contact.hint') : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={formId} loading={saving}>
              {distributor ? t('distributors.form.save') : t('distributors.form.create')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
          <div className="grid gap-5 sm:grid-cols-2">
            {!limited && (
              <>
                <FormField
                  label={t('distributors.form.code')}
                  hint={t('distributors.form.codeHint')}
                  error={fieldError(errors.code)}
                  required
                >
                  <Input autoComplete="off" className="uppercase" {...register('code')} />
                </FormField>
                <FormField
                  label={t('distributors.form.name')}
                  error={fieldError(errors.name)}
                  required
                >
                  <Input autoComplete="organization" {...register('name')} />
                </FormField>
                <FormField
                  label={t('distributors.form.ownerName')}
                  error={fieldError(errors.ownerName)}
                  required
                >
                  <Input autoComplete="off" {...register('ownerName')} />
                </FormField>
              </>
            )}
            <FormField
              label={t('distributors.form.phone')}
              hint={t('distributors.form.phoneHint')}
              error={fieldError(errors.phone)}
              required
            >
              <Input type="tel" inputMode="tel" placeholder="07XXXXXXXX" {...register('phone')} />
            </FormField>
            <FormField
              label={t('distributors.form.smsNumber')}
              hint={t('distributors.form.smsNumberHint')}
              error={fieldError(errors.smsNumber)}
            >
              <Input
                type="tel"
                inputMode="tel"
                placeholder="07XXXXXXXX"
                {...register('smsNumber')}
              />
            </FormField>
            <FormField label={t('distributors.form.email')} error={fieldError(errors.email)}>
              <Input type="email" autoComplete="off" {...register('email')} />
            </FormField>
            <FormField
              label={t('distributors.form.address')}
              error={fieldError(errors.address)}
              className="sm:col-span-2"
            >
              <Input autoComplete="off" {...register('address')} />
            </FormField>
            {!limited && (
              <>
                <FormField label={t('distributors.form.area')} error={fieldError(errors.area)}>
                  <Input autoComplete="off" {...register('area')} />
                </FormField>
                <FormField
                  label={t('distributors.form.vatNumber')}
                  error={fieldError(errors.vatNumber)}
                >
                  <Input autoComplete="off" {...register('vatNumber')} />
                </FormField>
                <FormField
                  label={t('distributors.form.creditLimit')}
                  hint={t('distributors.form.creditLimitHint')}
                  error={fieldError(errors.creditLimit)}
                >
                  <Controller
                    control={control}
                    name="creditLimit"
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
                <FormField
                  label={t('distributors.form.discount')}
                  hint={t('distributors.form.discountHint')}
                  error={fieldError(errors.tradeDiscountPercent)}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    step={1}
                    {...register('tradeDiscountPercent', { valueAsNumber: true })}
                  />
                </FormField>
                <FormField
                  label={t('distributors.form.terms')}
                  hint={t('distributors.form.termsHint')}
                  error={fieldError(errors.paymentTermsDays)}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={365}
                    step={1}
                    {...register('paymentTermsDays', { valueAsNumber: true })}
                  />
                </FormField>
              </>
            )}
            <FormField
              label={t('distributors.form.notes')}
              error={fieldError(errors.notes)}
              className="sm:col-span-2"
            >
              <Textarea {...register('notes')} />
            </FormField>
          </div>

          {!limited && (
            <div className="flex flex-col gap-1">
              <Controller
                control={control}
                name="active"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onChange={field.onChange}
                    label={t('distributors.form.active')}
                  />
                )}
              />
              <p className="pl-14 text-sm text-neutral-500">{t('distributors.form.activeHint')}</p>
            </div>
          )}

          {blockers.length > 0 && (
            <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="mb-2 text-sm font-medium text-amber-900">
                {t('distributors.deactivate.blockedTitle')}
              </p>
              <BlockerList blockers={blockers} />
            </div>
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
        title={t('distributors.discard.title')}
        message={t('distributors.discard.body')}
        confirmLabel={t('distributors.discard.confirm')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
