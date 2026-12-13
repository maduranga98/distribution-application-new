import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createChequeDeposit,
  depositOffenders,
  financeErrorMessage,
  type DepositOffender,
} from '../../data/paymentsApi';
import { DEPOSITS_PATH, depositSummary, normaliseLast4 } from '../../lib/cheques';
import { todayColombo } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Payment } from '../../lib/payments';
import { Button, FormField, Input, Modal, useToast } from '../../ui';

type Props = {
  open: boolean;
  cheques: readonly Payment[];
  /** The bank most of these cheques are drawn on, offered as the default. */
  nameOf: (payment: Payment) => string;
  onClose: () => void;
  onDone: () => void;
};

/** Confirms a deposit slip: bank, date, count and total, then banks the cheques. */
export function DepositModal(props: Props) {
  // Mounted only while open, so every opening gets its own request id.
  return props.open ? <Body {...props} /> : null;
}

const REASON_KEYS: Record<string, MessageKey> = {
  not_found: 'deposit.reason.not_found',
  not_yours: 'deposit.reason.not_yours',
  not_a_cheque: 'deposit.reason.not_a_cheque',
  post_dated: 'deposit.reason.post_dated',
  banked: 'deposit.reason.banked',
  bounced: 'deposit.reason.bounced',
  cancelled: 'deposit.reason.cancelled',
  on_a_slip: 'deposit.reason.on_a_slip',
  other_distributor: 'deposit.reason.other_distributor',
};

function Body({ cheques, nameOf, onClose, onDone }: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayColombo();
  const [requestId] = useState(() => globalThis.crypto.randomUUID());
  const [bankName, setBankName] = useState(() => cheques[0]?.bank ?? '');
  const [last4, setLast4] = useState('');
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offenders, setOffenders] = useState<DepositOffender[]>([]);
  const summary = useMemo(() => depositSummary(cheques), [cheques]);
  const byId = useMemo(() => new Map(cheques.map((cheque) => [cheque.id, cheque])), [cheques]);

  const submit = async () => {
    const digits = normaliseLast4(last4);
    if (bankName.trim() === '') return setError(t('deposit.error.bank'));
    if (digits === null) return setError(t('deposit.error.last4'));
    if (date === '' || date > today) return setError(t('deposit.error.date'));
    if (summary.distributorIds.length > 1) return setError(t('deposit.error.mixed'));
    setBusy(true);
    setError(null);
    setOffenders([]);
    try {
      const result = await createChequeDeposit({
        paymentIds: cheques.map((cheque) => cheque.id),
        bankName: bankName.trim(),
        accountLast4: digits,
        date,
        requestId,
      });
      toast.show(t('deposit.toast.created', { number: result.depositNo }), { tone: 'success' });
      onDone();
      navigate(`${DEPOSITS_PATH}/${result.depositId}`);
    } catch (caught) {
      setOffenders(depositOffenders(caught));
      setError(financeErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('deposit.confirm.title')}
      description={t('deposit.confirm.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('deposit.confirm.action', { count: summary.count })}
          </Button>
        </>
      }
    >
      <dl className="mb-4 grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-neutral-500">{t('deposit.confirm.count')}</dt>
          <dd className="font-medium tabular-nums">{summary.count}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('deposit.confirm.total')}</dt>
          <dd className="font-medium tabular-nums">{formatLkr(summary.total)}</dd>
        </div>
      </dl>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('deposit.field.bank')} required>
          <Input
            value={bankName}
            maxLength={80}
            onChange={(event) => setBankName(event.target.value)}
          />
        </FormField>
        <FormField label={t('deposit.field.last4')} hint={t('deposit.field.last4Hint')}>
          <Input
            value={last4}
            inputMode="numeric"
            maxLength={4}
            placeholder="1234"
            onChange={(event) => setLast4(event.target.value.replace(/\D/g, ''))}
          />
        </FormField>
        <FormField label={t('deposit.field.date')} required>
          <Input
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
      </div>
      {error && (
        <div role="alert" className="mt-4 text-sm text-red-600">
          <p>{error}</p>
          {offenders.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {offenders.map((offender) => {
                const cheque = byId.get(offender.paymentId);
                return (
                  <li key={offender.paymentId}>
                    {cheque
                      ? `${cheque.chequeNo || cheque.id} · ${nameOf(cheque)}`
                      : offender.paymentId}
                    {' — '}
                    {t(REASON_KEYS[offender.reason] ?? 'error.generic')}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
