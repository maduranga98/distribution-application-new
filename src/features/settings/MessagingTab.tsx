import { useMemo, useRef } from 'react';
import { useReadySession } from '../../app/session-context';
import { useWatch } from 'react-hook-form';
import { t } from '../../lib/i18n';
import {
  CREDIT_REMINDER_PLACEHOLDERS,
  findUnknownCreditPlaceholders,
  renderCreditReminder,
} from '../../lib/creditReminder';
import { formatLkr } from '../../lib/money';
import {
  SMS_PLACEHOLDERS,
  SMS_MULTIPART_LIMIT,
  SMS_SINGLE_LIMIT,
  findUnknownPlaceholders,
  renderSmsTemplate,
  sampleSmsValues,
  smsStats,
} from '../../lib/sms';
import type { CompanyDoc } from '../../lib/settings';
import { Card, FormField, Input, Textarea } from '../../ui';
import { SmsTestCard } from './SmsTestCard';
import { SectionFooter } from './SectionFooter';
import { ToggleRow } from './ToggleRow';
import { fieldError } from './fieldError';
import type { SectionTabProps } from './types';
import { useSectionForm } from './useSectionForm';

export function MessagingTab({ doc, canEdit, onDirtyChange }: SectionTabProps<CompanyDoc>) {
  const { role } = useReadySession();
  const { form, onSubmit, discard, saving, dirty, savedAt, error, readOnly } = useSectionForm({
    section: 'messaging',
    doc,
    canEdit,
    onDirtyChange,
  });
  const { register, control, setValue, formState } = form;
  const template = useWatch({ control, name: 'smsTemplate' });
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { ref: registerRef, ...templateField } = register('smsTemplate');

  const { orderPrefix, billPrefix } = doc.settings;
  const samples = useMemo(
    () => sampleSmsValues({ orderPrefix, billPrefix }),
    [orderPrefix, billPrefix],
  );
  const preview = renderSmsTemplate(template, samples);
  const previewStats = smsStats(preview);
  const unknown = findUnknownPlaceholders(template);
  const creditTemplate = useWatch({ control, name: 'smsCreditReminderTemplate' });
  const unknownCredit = findUnknownCreditPlaceholders(creditTemplate);
  const creditPreview = renderCreditReminder(creditTemplate, {
    customerName: 'Perera Stores',
    distributorName: 'Kandy Distributors',
    balance: 1_250_000,
  });

  const insertPlaceholder = (name: string) => {
    const field = textareaRef.current;
    const token = `{${name}}`;
    const start = field?.selectionStart ?? template.length;
    const end = field?.selectionEnd ?? template.length;
    const next = `${template.slice(0, start)}${token}${template.slice(end)}`;
    setValue('smsTemplate', next, { shouldDirty: true, shouldValidate: true });
    const caret = start + token.length;
    window.requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(caret, caret);
    });
  };

  const encodingLabel =
    previewStats.encoding === 'unicode'
      ? t('settings.messaging.encoding.unicode', { limit: SMS_SINGLE_LIMIT.unicode })
      : t('settings.messaging.encoding.english', { limit: SMS_SINGLE_LIMIT.gsm });

  return (
    <div className="max-w-2xl">
      {doc.settings.smsSenderId === '' && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <p className="font-medium">{t('settings.messaging.senderBanner.title')}</p>
          <p className="mt-0.5">{t('settings.messaging.senderBanner.body')}</p>
        </div>
      )}
      <form onSubmit={onSubmit} noValidate>
        <div className="flex flex-col gap-4">
          <Card title={t('settings.messaging.title')}>
            <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-6">
              <ToggleRow
                control={control}
                name="smsEnabled"
                label={t('settings.messaging.enabled')}
                description={t('settings.messaging.enabledHint')}
              />
              <ToggleRow
                control={control}
                name="smsGrnSent"
                label={t('settings.messaging.grnSent')}
                description={t('settings.messaging.grnSentHint')}
              />
              <ToggleRow
                control={control}
                name="orderEmailEnabled"
                label={t('settings.messaging.orderEmail')}
                description={t('settings.messaging.orderEmailHint')}
              />
              <ToggleRow
                control={control}
                name="dailySummaryEmail"
                label={t('settings.messaging.dailySummary')}
                description={t('settings.messaging.dailySummaryHint')}
              />
              <FormField
                label={t('settings.messaging.costPerPart')}
                hint={t('settings.messaging.costPerPartHint')}
                error={fieldError(formState.errors.smsCostPerPart)}
                className="max-w-xs"
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  {...register('smsCostPerPart', { valueAsNumber: true })}
                />
              </FormField>
              <FormField
                label={t('settings.messaging.senderId')}
                hint={t('settings.messaging.senderIdHint')}
                className="max-w-xs"
              >
                <Input
                  readOnly
                  disabled
                  value={doc.settings.smsSenderId || t('settings.messaging.senderIdNone')}
                />
              </FormField>
            </fieldset>
          </Card>

          <Card title={t('settings.messaging.template')}>
            <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
              <FormField
                label={t('settings.messaging.template')}
                error={
                  unknown.length > 0 && formState.errors.smsTemplate
                    ? t('settings.messaging.unknown', { names: unknown.join(', ') })
                    : fieldError(formState.errors.smsTemplate)
                }
              >
                <Textarea
                  rows={4}
                  spellCheck={false}
                  {...templateField}
                  ref={(node) => {
                    registerRef(node);
                    textareaRef.current = node;
                  }}
                />
              </FormField>

              <div>
                <p className="mb-2 text-sm text-neutral-500">{t('settings.messaging.insert')}</p>
                <div className="flex flex-wrap gap-2">
                  {SMS_PLACEHOLDERS.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => insertPlaceholder(name)}
                      className="rounded-md border border-neutral-300 bg-white px-2 py-1 font-mono text-xs text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {`{${name}}`}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>
          </Card>

          <Card title={t('settings.messaging.creditTemplate')}>
            <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
              <FormField
                label={t('settings.messaging.creditTemplate')}
                hint={t('settings.messaging.creditTemplateHint')}
                error={
                  unknownCredit.length > 0
                    ? t('settings.messaging.unknown', { names: unknownCredit.join(', ') })
                    : fieldError(formState.errors.smsCreditReminderTemplate)
                }
              >
                <Textarea rows={3} spellCheck={false} {...register('smsCreditReminderTemplate')} />
              </FormField>
              <p className="text-xs text-neutral-500">
                {CREDIT_REMINDER_PLACEHOLDERS.map((name) => `{${name}}`).join('  ')}
              </p>
            </fieldset>
            <p className="mt-3 text-sm text-neutral-500">{t('settings.messaging.creditPreview')}</p>
            <p className="mt-1 whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-neutral-100 px-4 py-3 text-sm text-neutral-900">
              {creditPreview}
            </p>
            <p className="mt-2 text-xs text-neutral-500">
              {smsStats(creditPreview).parts} × {formatLkr(doc.settings.smsCostPerPart)}
            </p>
          </Card>

          <Card title={t('settings.messaging.preview')}>
            {preview === '' ? (
              <p className="text-sm text-neutral-500">{t('settings.messaging.previewEmpty')}</p>
            ) : (
              <p className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-neutral-100 px-4 py-3 text-sm text-neutral-900">
                {preview}
              </p>
            )}
            <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-neutral-500">{t('settings.messaging.characters')}</dt>
                <dd className="font-medium tabular-nums">{previewStats.length}</dd>
              </div>
              <div>
                <dt className="text-neutral-500">{t('settings.messaging.parts')}</dt>
                <dd className="font-medium tabular-nums">{previewStats.parts}</dd>
              </div>
              <div>
                <dt className="text-neutral-500">{t('settings.messaging.encoding')}</dt>
                <dd className="font-medium">{encodingLabel}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-neutral-500">
              {t('settings.messaging.partsNote', {
                gsm: SMS_MULTIPART_LIMIT.gsm,
                unicode: SMS_MULTIPART_LIMIT.unicode,
              })}
            </p>
          </Card>
        </div>
        <SectionFooter
          saving={saving}
          dirty={dirty}
          savedAt={savedAt}
          error={error}
          readOnly={readOnly}
          onDiscard={discard}
        />
      </form>
      {role === 'owner' && <SmsTestCard />}
    </div>
  );
}
