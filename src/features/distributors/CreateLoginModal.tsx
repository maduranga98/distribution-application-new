import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  createDistributorLogin,
  LoginExistsError,
  type DistributorLogin,
} from '../../data/createDistributorLogin';
import {
  parseLkMobile,
  toLocalMobile,
  type Distributor,
  type LoginFormValues,
} from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { signInName } from '../../lib/signInName';
import { Button, ConfirmDialog, FormField, Input, Modal, useToast } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { loginResolver } from './loginResolver';

type Props = {
  open: boolean;
  onClose: () => void;
  distributor: Distributor;
};

export function CreateLoginModal(props: Props) {
  // Mounted only while open: a closed dialog never keeps a password in memory.
  return props.open ? <LoginModal {...props} /> : null;
}

function LoginModal({ onClose, distributor }: Props) {
  const formId = useId();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<DistributorLogin | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const form = useForm<LoginFormValues>({
    resolver: loginResolver,
    defaultValues: {
      displayName: distributor.ownerName,
      email: distributor.email,
      phone: toLocalMobile(distributor.phone),
    },
    mode: 'onTouched',
  });
  const {
    register,
    setError: setFieldError,
    formState: { errors },
  } = form;

  const submit = form.handleSubmit(async (values) => {
    setSaving(true);
    setError(null);
    try {
      const login = await createDistributorLogin({
        distributorId: distributor.id,
        signInName: values.email,
        displayName: values.displayName,
        phone: values.phone === '' ? null : parseLkMobile(values.phone),
      });
      setCreated(login);
    } catch (caught) {
      if (caught instanceof LoginExistsError) {
        setFieldError('email', { message: 'distributors.login.exists' });
      } else {
        setError(t('distributors.login.failed'));
      }
    } finally {
      setSaving(false);
    }
  });

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      setCopied(true);
    } catch {
      toast.show(t('distributors.login.copyFailed'), { tone: 'error' });
    }
  };

  const requestClose = () => {
    if (created && !copied) setConfirmClose(true);
    else onClose();
  };

  if (created) {
    return (
      <>
        <Modal
          open
          onClose={requestClose}
          title={t('distributors.login.doneTitle')}
          description={t('distributors.login.doneBody', { email: signInName(created.email) })}
          footer={<Button onClick={requestClose}>{t('distributors.login.done')}</Button>}
        >
          <div className="flex flex-col gap-1.5 pb-2">
            <label htmlFor={`${formId}-password`} className="text-sm font-medium text-neutral-700">
              {t('distributors.login.password')}
            </label>
            <div className="flex gap-2">
              <input
                id={`${formId}-password`}
                readOnly
                value={created.temporaryPassword}
                onFocus={(event) => event.currentTarget.select()}
                className="h-10 min-w-0 flex-1 rounded-lg border border-neutral-300 bg-neutral-50 px-3 font-mono text-sm"
              />
              <Button variant="secondary" onClick={() => void copy()}>
                {copied ? t('distributors.login.copied') : t('distributors.login.copy')}
              </Button>
            </div>
          </div>
        </Modal>
        <ConfirmDialog
          open={confirmClose}
          title={t('distributors.login.closeTitle')}
          message={t('distributors.login.closeBody')}
          confirmLabel={t('distributors.login.closeConfirm')}
          destructive
          onConfirm={onClose}
          onCancel={() => setConfirmClose(false)}
        />
      </>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('distributors.login.title')}
      description={t('distributors.login.description', { name: distributor.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('distributors.login.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <FormField
          label={t('distributors.login.displayName')}
          error={fieldError(errors.displayName)}
          required
        >
          <Input autoComplete="off" {...register('displayName')} />
        </FormField>
        <FormField label={t('distributors.login.email')} error={fieldError(errors.email)} required>
          <Input autoComplete="off" autoCapitalize="none" {...register('email')} />
        </FormField>
        <FormField label={t('distributors.login.phone')} error={fieldError(errors.phone)}>
          <Input type="tel" inputMode="tel" placeholder="07XXXXXXXX" {...register('phone')} />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
