import { useEffect, useRef, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { deleteLogo, uploadLogo } from '../../data/logo';
import {
  LOGO_MAX_SIZE,
  MAX_IMAGE_INPUT_BYTES,
  compressImage,
  isAcceptedImageType,
} from '../../lib/image';
import { t } from '../../lib/i18n';
import type { CompanyDoc, SectionValues } from '../../lib/settings';
import { Card, ConfirmDialog, FormField, Input, Textarea } from '../../ui';
import { LogoField } from './LogoField';
import { ModeCard } from './ModeCard';
import { ProfilePreview } from './ProfilePreview';
import { SectionFooter } from './SectionFooter';
import { fieldError } from './fieldError';
import type { SectionTabProps } from './types';
import { useSectionForm } from './useSectionForm';

/** A logo change waiting for Save: a compressed new file, or a removal. */
type PendingLogo = { kind: 'new'; blob: Blob; previewUrl: string } | { kind: 'remove' };

export function CompanyTab({ doc, canEdit, onDirtyChange }: SectionTabProps<CompanyDoc>) {
  const { companyId } = useReadySession();
  const [pending, setPending] = useState<PendingLogo | null>(null);
  const [processing, setProcessing] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const uploadedPath = useRef<string | null>(null);

  const { form, onSubmit, discard, saving, dirty, savedAt, error, readOnly } = useSectionForm({
    section: 'company',
    doc,
    canEdit,
    onDirtyChange,
    extraDirty: pending !== null,
    prepare: async (values): Promise<SectionValues['company']> => {
      if (!pending) return values;
      if (pending.kind === 'remove') return { ...values, logoUrl: '', logoPath: '' };
      const uploaded = await uploadLogo(companyId, pending.blob);
      uploadedPath.current = uploaded.path;
      return { ...values, logoUrl: uploaded.url, logoPath: uploaded.path };
    },
    onSaveFailed: async () => {
      // The new file was uploaded but the document was not updated: drop the orphan.
      if (uploadedPath.current) await deleteLogo(uploadedPath.current);
      uploadedPath.current = null;
    },
    onSaved: async (_saved, previous) => {
      uploadedPath.current = null;
      setPending(null);
      if (previous.logoPath) await deleteLogo(previous.logoPath);
    },
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;

  const previewUrl = pending?.kind === 'new' ? pending.previewUrl : null;
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handlePick = async (file: File) => {
    setLogoError(null);
    if (!isAcceptedImageType(file.type)) {
      setLogoError(t('settings.company.logoType'));
      return;
    }
    if (file.size > MAX_IMAGE_INPUT_BYTES) {
      setLogoError(t('settings.company.logoSize'));
      return;
    }
    setProcessing(true);
    try {
      const blob = await compressImage(file, LOGO_MAX_SIZE);
      setPending({ kind: 'new', blob, previewUrl: URL.createObjectURL(blob) });
    } catch {
      setLogoError(t('settings.company.logoFailed'));
    } finally {
      setProcessing(false);
    }
  };

  const handleDiscard = () => {
    discard();
    setPending(null);
    setLogoError(null);
  };

  const shownLogo =
    pending?.kind === 'new'
      ? pending.previewUrl
      : pending?.kind === 'remove'
        ? ''
        : doc.settings.logoUrl;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,48rem)_20rem] xl:items-start">
      <form onSubmit={onSubmit} noValidate className="min-w-0 max-w-3xl">
        <div className="flex flex-col gap-4">
          <Card title={t('settings.company.profile')}>
            <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-5">
              <LogoField
                src={shownLogo}
                companyName={watch('name')}
                disabled={readOnly}
                busy={processing}
                error={logoError}
                onPick={(file) => void handlePick(file)}
                onRemove={() => setConfirmRemove(true)}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  label={t('settings.company.name')}
                  required
                  error={fieldError(errors.name)}
                >
                  <Input autoComplete="organization" {...register('name')} />
                </FormField>
                <FormField
                  label={t('settings.company.legalName')}
                  error={fieldError(errors.legalName)}
                >
                  <Input {...register('legalName')} />
                </FormField>
              </div>
              <FormField label={t('settings.company.address')} error={fieldError(errors.address)}>
                <Textarea rows={3} autoComplete="street-address" {...register('address')} />
              </FormField>
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField label={t('settings.company.phone')} error={fieldError(errors.phone)}>
                  <Input type="tel" autoComplete="tel" {...register('phone')} />
                </FormField>
                <FormField label={t('settings.company.email')} error={fieldError(errors.email)}>
                  <Input type="email" autoComplete="email" {...register('email')} />
                </FormField>
              </div>
              <FormField
                label={t('settings.company.vatRegNo')}
                hint={t('settings.company.vatRegNoHint')}
                error={fieldError(errors.vatRegNo)}
                className="sm:max-w-xs"
              >
                <Input {...register('vatRegNo')} />
              </FormField>
            </fieldset>
          </Card>

          <Card title={t('settings.company.footers')}>
            <fieldset disabled={readOnly} className="grid min-w-0 gap-5 sm:grid-cols-2">
              <FormField
                label={t('settings.company.receiptFooter')}
                hint={t('settings.company.receiptFooterHint')}
                error={fieldError(errors.receiptFooter)}
              >
                <Textarea rows={3} {...register('receiptFooter')} />
              </FormField>
              <FormField
                label={t('settings.company.invoiceFooter')}
                hint={t('settings.company.invoiceFooterHint')}
                error={fieldError(errors.invoiceFooter)}
              >
                <Textarea rows={3} {...register('invoiceFooter')} />
              </FormField>
            </fieldset>
          </Card>

          <Card title={t('settings.company.bank')}>
            <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-5">
              <p className="text-sm text-neutral-500">{t('settings.company.bankHint')}</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  label={t('settings.company.bankName')}
                  error={fieldError(errors.bankName)}
                >
                  <Input {...register('bankName')} />
                </FormField>
                <FormField
                  label={t('settings.company.bankBranch')}
                  error={fieldError(errors.bankBranch)}
                >
                  <Input {...register('bankBranch')} />
                </FormField>
                <FormField
                  label={t('settings.company.bankAccountName')}
                  error={fieldError(errors.bankAccountName)}
                >
                  <Input {...register('bankAccountName')} />
                </FormField>
                <FormField
                  label={t('settings.company.bankAccountNo')}
                  error={fieldError(errors.bankAccountNo)}
                >
                  <Input inputMode="numeric" {...register('bankAccountNo')} />
                </FormField>
              </div>
            </fieldset>
          </Card>
        </div>
        <SectionFooter
          saving={saving}
          dirty={dirty}
          savedAt={savedAt}
          error={error}
          readOnly={readOnly}
          onDiscard={handleDiscard}
        />
      </form>

      <aside className="flex max-w-3xl flex-col gap-4 xl:sticky xl:top-0">
        <ProfilePreview values={watch()} logoUrl={shownLogo} />
        <ModeCard mode={doc.settings.mode} canEdit={canEdit} />
      </aside>

      <ConfirmDialog
        open={confirmRemove}
        title={t('settings.company.logoRemoveTitle')}
        message={t('settings.company.logoRemoveMessage')}
        confirmLabel={t('settings.company.logoRemove')}
        destructive
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          setPending(doc.settings.logoUrl ? { kind: 'remove' } : null);
        }}
      />
    </div>
  );
}
