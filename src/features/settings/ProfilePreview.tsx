import { t } from '../../lib/i18n';
import type { SectionValues } from '../../lib/settings';
import { Card } from '../../ui';

type ProfilePreviewProps = {
  /** The form as typed, so the preview follows the edits before they are saved. */
  values: SectionValues['company'];
  logoUrl: string;
};

/** How the company appears at the top of its bills, and what is still missing. */
export function ProfilePreview({ values, logoUrl }: ProfilePreviewProps) {
  const contact = [values.phone, values.email].filter(Boolean).join(' · ');
  const bank = [values.bankName, values.bankBranch, values.bankAccountNo]
    .filter(Boolean)
    .join(' · ');
  const missing = [
    !logoUrl && t('settings.company.logo'),
    !values.address && t('settings.company.address'),
    !values.phone && t('settings.company.phone'),
    !values.vatRegNo && t('settings.company.vatRegNo'),
    !values.bankAccountNo && t('settings.company.bank'),
  ].filter((label): label is string => Boolean(label));

  return (
    <Card title={t('settings.company.preview')}>
      <div className="flex flex-col gap-3 text-sm">
        {logoUrl && <img src={logoUrl} alt="" className="h-12 w-auto self-start object-contain" />}
        <div className="min-w-0 break-words">
          <p className="text-base font-semibold">{values.legalName || values.name}</p>
          {values.address && (
            <p className="whitespace-pre-line text-neutral-600">{values.address}</p>
          )}
          {contact && <p className="text-neutral-600">{contact}</p>}
          {values.vatRegNo && (
            <p className="text-neutral-600">
              {t('settings.company.previewVat', { number: values.vatRegNo })}
            </p>
          )}
        </div>
        {bank && (
          <p className="break-words border-t border-neutral-100 pt-3 text-neutral-600">{bank}</p>
        )}
        <p className="border-t border-neutral-100 pt-3 text-neutral-500">
          {missing.length === 0
            ? t('settings.company.previewComplete')
            : t('settings.company.previewMissing', { fields: missing.join(', ') })}
        </p>
      </div>
    </Card>
  );
}
