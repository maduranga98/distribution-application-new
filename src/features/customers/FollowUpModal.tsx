import { useId, useState } from 'react';
import { addFollowUp } from '../../data/followUpsWrite';
import { todayColombo } from '../../lib/dates';
import {
  FOLLOW_UP_TYPES,
  FOLLOW_UP_TYPE_KEYS,
  toStoredFollowUp,
  validateDraft,
  type DraftError,
  type FollowUpDraft,
  type FollowUpType,
} from '../../lib/followUps';
import { t } from '../../lib/i18n';
import type { Customer } from '../../lib/customers';
import { Button, FormField, Input, Modal, MoneyInput, Select, Textarea, useToast } from '../../ui';

type Props = { companyId: string; uid: string; customer: Customer | null; onClose: () => void };

/** Log a call, a visit or a promise to pay for a shop. */
export function FollowUpModal({ customer, ...rest }: Props) {
  // Mounted only while a shop is chosen, so the form starts empty every time.
  return customer ? <Form customer={customer} {...rest} /> : null;
}

function Form({ companyId, uid, customer, onClose }: Props & { customer: Customer }) {
  const toast = useToast();
  const formId = useId();
  const [draft, setDraft] = useState<FollowUpDraft>({
    type: 'call',
    dueDate: todayColombo(),
    note: '',
    promisedAmount: null,
    promisedDate: '',
  });
  const [errors, setErrors] = useState<DraftError[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const patch = (changes: Partial<FollowUpDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));
  const message = (field: DraftError, key: Parameters<typeof t>[0]) =>
    errors.includes(field) ? t(key) : undefined;

  const submit = async () => {
    const found = validateDraft(draft);
    setErrors(found);
    if (found.length > 0) return;
    setSaving(true);
    setFailed(false);
    try {
      await addFollowUp(
        companyId,
        uid,
        toStoredFollowUp(draft, {
          distributorId: customer.distributorId,
          customerId: customer.id,
          balance: customer.balance,
        }),
      );
      toast.show(t('followUps.added'), { tone: 'success' });
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('followUps.add.title', { name: customer.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t('followUps.add.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={t('followUps.field.type')}>
          <Select
            value={draft.type}
            options={FOLLOW_UP_TYPES.map((value) => ({
              value,
              label: t(FOLLOW_UP_TYPE_KEYS[value]),
            }))}
            onChange={(event) => patch({ type: event.target.value as FollowUpType })}
          />
        </FormField>
        <FormField
          label={t('followUps.field.dueDate')}
          error={message('dueDate', 'followUps.error.date')}
        >
          <Input
            type="date"
            value={draft.dueDate}
            onChange={(e) => patch({ dueDate: e.target.value })}
          />
        </FormField>
        {draft.type === 'promise' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('followUps.field.promisedDate')}
              error={message('promisedDate', 'followUps.error.date')}
              required
            >
              <Input
                type="date"
                value={draft.promisedDate}
                onChange={(e) => patch({ promisedDate: e.target.value })}
              />
            </FormField>
            <FormField
              label={t('followUps.field.promisedAmount')}
              error={message('promisedAmount', 'followUps.error.amount')}
            >
              <MoneyInput
                value={draft.promisedAmount}
                onChange={(cents) => patch({ promisedAmount: cents })}
              />
            </FormField>
          </div>
        )}
        <FormField
          label={t('followUps.field.note')}
          error={message('note', 'followUps.error.note')}
        >
          <Textarea
            value={draft.note}
            maxLength={500}
            onChange={(e) => patch({ note: e.target.value })}
          />
        </FormField>
        {failed && (
          <p role="alert" className="text-sm text-red-600">
            {t('followUps.error.save')}
          </p>
        )}
      </form>
    </Modal>
  );
}
