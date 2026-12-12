import { useReadySession } from '../../app/session-context';
import { useCounters, type CountersState } from '../../data/useCounters';
import { t, type MessageKey } from '../../lib/i18n';
import {
  COUNTER_KEYS,
  FIXED_NUMBERING,
  formatDocumentNumber,
  type CompanyDoc,
  type SectionValues,
} from '../../lib/settings';
import { Card, FormField, Input } from '../../ui';
import { SectionFooter } from './SectionFooter';
import { fieldError } from './fieldError';
import type { SectionTabProps } from './types';
import { useSectionForm } from './useSectionForm';

type PrefixField = keyof SectionValues['numbering'];

const ROWS: readonly { field: PrefixField; labelKey: MessageKey; hintKey: MessageKey }[] = [
  {
    field: 'orderPrefix',
    labelKey: 'settings.numbering.order',
    hintKey: 'settings.numbering.orderHint',
  },
  {
    field: 'billPrefix',
    labelKey: 'settings.numbering.bill',
    hintKey: 'settings.numbering.billHint',
  },
  { field: 'grnPrefix', labelKey: 'settings.numbering.grn', hintKey: 'settings.numbering.grnHint' },
];

function nextNumber(counters: CountersState, counter: string, prefix: string): string {
  if (counters.status === 'loading') return t('common.loading');
  if (counters.status === 'error') return t('settings.numbering.nextUnavailable');
  const last = counters.last[counter] ?? 0;
  return formatDocumentNumber(prefix, last + 1);
}

export function NumberingTab({ doc, canEdit, onDirtyChange }: SectionTabProps<CompanyDoc>) {
  const { companyId } = useReadySession();
  const counters = useCounters(companyId);
  const { form, onSubmit, discard, saving, dirty, savedAt, error, readOnly } = useSectionForm({
    section: 'numbering',
    doc,
    canEdit,
    onDirtyChange,
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-2xl">
      <Card title={t('settings.numbering.title')}>
        <p className="mb-5 text-sm text-neutral-500">{t('settings.numbering.intro')}</p>
        <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-5">
          {ROWS.map(({ field, labelKey, hintKey }) => {
            const prefix = watch(field).trim().toUpperCase() || doc.settings[field];
            return (
              <div key={field} className="grid items-start gap-3 sm:grid-cols-[1fr_auto]">
                <FormField
                  label={t(labelKey)}
                  hint={t(hintKey)}
                  error={fieldError(errors[field])}
                  className="max-w-xs"
                >
                  <Input
                    maxLength={5}
                    autoComplete="off"
                    spellCheck={false}
                    className="uppercase"
                    {...register(field)}
                  />
                </FormField>
                <div className="sm:pt-[1.625rem]">
                  <p className="text-xs text-neutral-500">{t('settings.numbering.next')}</p>
                  <p className="font-mono text-sm text-neutral-900">
                    {nextNumber(counters, COUNTER_KEYS[field], prefix)}
                  </p>
                </div>
              </div>
            );
          })}
        </fieldset>
        <div className="mt-5 grid items-start gap-3 border-t border-neutral-100 pt-5 sm:grid-cols-[1fr_auto]">
          <div>
            <p className="text-sm font-medium text-neutral-700">
              {t('settings.numbering.invoice')}
            </p>
            <p className="mt-1.5 font-mono text-sm text-neutral-900">{doc.invoicePrefix}</p>
            <p className="mt-1 text-sm text-neutral-500">{t('settings.numbering.invoiceHint')}</p>
          </div>
          <div>
            <p className="text-xs text-neutral-500">{t('settings.numbering.next')}</p>
            <p className="font-mono text-sm text-neutral-900">
              {nextNumber(counters, COUNTER_KEYS.invoicePrefix, doc.invoicePrefix)}
            </p>
          </div>
        </div>
        <div className="mt-5 border-t border-neutral-100 pt-5">
          <p className="text-sm font-medium text-neutral-700">
            {t('settings.numbering.fixedTitle')}
          </p>
          <p className="mt-1 text-sm text-neutral-500">{t('settings.numbering.fixedHint')}</p>
          <dl className="mt-4 flex flex-col gap-3">
            {FIXED_NUMBERING.map(({ counter, prefix, labelKey }) => (
              <div key={counter} className="grid items-baseline gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <dt className="text-sm text-neutral-700">{t(labelKey)}</dt>
                  <dd className="font-mono text-sm text-neutral-900">{prefix}</dd>
                </div>
                <div>
                  <p className="text-xs text-neutral-500">{t('settings.numbering.next')}</p>
                  <p className="font-mono text-sm text-neutral-900">
                    {nextNumber(counters, counter, prefix)}
                  </p>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </Card>
      <SectionFooter
        saving={saving}
        dirty={dirty}
        savedAt={savedAt}
        error={error}
        readOnly={readOnly}
        onDiscard={discard}
      />
    </form>
  );
}
