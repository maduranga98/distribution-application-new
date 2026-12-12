import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { createPlatformUser } from '../../data/platformApi';
import { t } from '../../lib/i18n';
import { platformUserSchema, type PlatformUserValues } from '../../lib/platform';
import { Button, FormField, Input, Modal } from '../../ui';
import { fieldError } from '../settings/fieldError';
import { platformErrorMessage } from './errors';
import { zodFormResolver } from './resolver';
import { SecretReveal } from './SecretReveal';

type Props = { open: boolean; onClose: () => void };

type Created = { email: string; password: string };

/** Adds a platform admin. The temporary password is shown once, after creating. */
export function PlatformUserModal({ open, onClose }: Props) {
  // Mounted only while open, so the form starts empty every time.
  return open ? <Content onClose={onClose} /> : null;
}

function Content({ onClose }: { onClose: () => void }) {
  const formId = useId();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<PlatformUserValues>({
    resolver: zodFormResolver(platformUserSchema),
    defaultValues: { displayName: '', email: '' },
    mode: 'onTouched',
  });

  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      const result = await createPlatformUser(
        values.email.trim().toLowerCase(),
        values.displayName.trim(),
      );
      setCreated({ email: result.email, password: result.temporaryPassword });
    } catch (failure) {
      const message = platformErrorMessage(failure, 'error.generic');
      setError(message);
      if (/email/i.test(message)) {
        setFieldError('email', { type: 'validate', message: 'platform.error.emailTaken' });
      }
    }
  });

  if (created) {
    return (
      <Modal
        open
        onClose={onClose}
        title={t('platform.users.created.title')}
        description={t('platform.users.created.body', { email: created.email })}
        size="sm"
        footer={<Button onClick={onClose}>{t('platform.owner.done')}</Button>}
      >
        <div className="pb-2">
          <SecretReveal
            label={t('platform.result.password')}
            value={created.password}
            note={t('platform.result.passwordOnce')}
          />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('platform.users.form.title')}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            {t('platform.users.form.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => void submit(event)}
        noValidate
        className="flex flex-col gap-4 pb-2"
      >
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <FormField
          label={t('platform.users.form.name')}
          error={fieldError(errors.displayName)}
          required
        >
          <Input autoComplete="off" autoFocus {...register('displayName')} />
        </FormField>
        <FormField label={t('platform.users.form.email')} error={fieldError(errors.email)} required>
          <Input type="email" autoComplete="off" {...register('email')} />
        </FormField>
      </form>
    </Modal>
  );
}
