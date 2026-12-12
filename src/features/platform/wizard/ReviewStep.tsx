import type { ReactNode } from 'react';
import { t } from '../../../lib/i18n';
import type { WizardStep, WizardValues } from '../../../lib/platform';
import { Button, Card } from '../../../ui';

type Props = {
  values: WizardValues;
  logoPreview: string | null;
  onEdit: (step: WizardStep) => void;
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-neutral-900 sm:col-span-2">
        {children === '' ? '–' : children}
      </dd>
    </div>
  );
}

function Section({
  title,
  step,
  onEdit,
  children,
}: {
  title: string;
  step: WizardStep;
  onEdit: (step: WizardStep) => void;
  children: ReactNode;
}) {
  return (
    <Card
      title={title}
      actions={
        <Button variant="ghost" size="sm" onClick={() => onEdit(step)}>
          {t('platform.wizard.edit')}
        </Button>
      }
    >
      <dl className="divide-y divide-neutral-100">{children}</dl>
    </Card>
  );
}

/** The last step: everything that was entered, and exactly what will be created. */
export function ReviewStep({ values, logoPreview, onEdit }: Props) {
  const direct = values.mode === 'direct';
  const mode = values.mode === '' ? 'principal' : values.mode;
  const distributorName = values.distributorName.trim();

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('platform.review.company')} step="company" onEdit={onEdit}>
        <Row label={t('platform.field.name')}>{values.name}</Row>
        <Row label={t('platform.field.legalName')}>{values.legalName}</Row>
        <Row label={t('platform.field.phone')}>{values.phone}</Row>
        <Row label={t('platform.field.email')}>{values.email}</Row>
        <Row label={t('platform.field.address')}>{values.address}</Row>
        <Row label={t('platform.field.vatRegNo')}>{values.vatRegNo}</Row>
        <Row label={t('platform.field.logo')}>
          {logoPreview ? (
            <span className="flex items-center gap-3">
              <img
                src={logoPreview}
                alt={t('platform.logo.alt')}
                className="size-10 rounded border border-neutral-200 object-contain"
              />
              {t('platform.review.logo.set')}
            </span>
          ) : (
            t('platform.review.logo.none')
          )}
        </Row>
      </Section>

      <Section title={t('platform.review.setup')} step="setup" onEdit={onEdit}>
        <Row label={t('platform.field.mode')}>{t(`mode.${mode}`)}</Row>
        {direct && <Row label={t('platform.field.distributorName')}>{distributorName}</Row>}
        <Row label={t('platform.field.invoicePrefix')}>{values.invoicePrefix.toUpperCase()}</Row>
        <Row label={t('platform.field.plan')}>{t(`platform.plan.${values.plan}`)}</Row>
        <Row label={t('platform.field.timezone')}>{values.timezone}</Row>
        <Row label={t('platform.field.vatRate')}>
          {t('platform.review.vat', { rate: values.vatRate })}
        </Row>
        <Row label={t('platform.field.paymentTerms')}>
          {t('platform.review.days', { days: values.defaultPaymentTermsDays })}
        </Row>
        <Row label={t('platform.field.smsEnabled')}>
          {values.smsEnabled ? t('platform.yes') : t('platform.no')}
        </Row>
      </Section>

      <Section title={t('platform.review.owner')} step="owner" onEdit={onEdit}>
        <Row label={t('platform.field.ownerName')}>{values.ownerName}</Row>
        <Row label={t('platform.field.ownerEmail')}>{values.ownerEmail}</Row>
        <Row label={t('platform.field.credentials')}>
          {values.credentialMode === 'password'
            ? t('platform.review.login.password')
            : t('platform.review.login.invite')}
        </Row>
      </Section>

      <Card title={t('platform.review.willCreate')}>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-neutral-700">
          <li>
            {t('platform.review.created.company', {
              name: values.name.trim(),
              mode: t(`mode.${mode}`),
            })}
          </li>
          {direct ? (
            <li>{t('platform.review.created.self', { name: distributorName })}</li>
          ) : (
            <li>{t('platform.review.created.noDistributors')}</li>
          )}
          <li>{t('platform.review.created.store')}</li>
          <li>
            {t('platform.review.created.owner', { email: values.ownerEmail.trim().toLowerCase() })}
          </li>
        </ul>
      </Card>
    </div>
  );
}
