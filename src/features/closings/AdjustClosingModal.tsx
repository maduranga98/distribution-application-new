import { useId, useMemo, useState } from 'react';
import { adjustClosing, closingErrorMessage } from '../../data/closingApi';
import { MAX_NOTE_LENGTH, stockRows, type Closing } from '../../lib/closings';
import { t } from '../../lib/i18n';
import {
  Button,
  FormField,
  Input,
  Modal,
  MoneyInput,
  QuantityInput,
  Textarea,
  useToast,
} from '../../ui';
import { productName, type ClosingNames } from './useClosingNames';

type Props = {
  closing: Closing | null;
  names: ClosingNames;
  onClose: () => void;
};

/**
 * The distributor corrects the counts before approving. Both the declared and the
 * corrected figures are kept in the closing's history. Mounted only while open.
 */
export function AdjustClosingModal(props: Props) {
  return props.closing ? <AdjustForm {...props} closing={props.closing} /> : null;
}

const MAX_CHEQUES = 1000;

function AdjustForm({ closing, names, onClose }: Props & { closing: Closing }) {
  const formId = useId();
  const toast = useToast();
  const rows = useMemo(() => stockRows(closing.expected, closing.declared), [closing]);
  const [qtys, setQtys] = useState<Record<string, number>>(() =>
    Object.fromEntries(rows.map((row) => [row.productId, row.declared])),
  );
  const [cash, setCash] = useState<number | null>(closing.declared.cash);
  const [cheques, setCheques] = useState<number | null>(closing.declared.cheques);
  const [chequeCount, setChequeCount] = useState(String(closing.declared.chequeCount));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const count = Number(chequeCount);
    if (note.trim() === '') {
      setError(t('closings.error.noteRequired'));
      return;
    }
    if (!Number.isInteger(count) || count < 0 || count > MAX_CHEQUES) {
      setError(t('closings.error.invalidCounts'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adjustClosing({
        closingId: closing.id,
        stock: rows.map((row) => ({ productId: row.productId, qty: qtys[row.productId] ?? 0 })),
        cash: cash ?? 0,
        cheques: cheques ?? 0,
        chequeCount: count,
        note: note.trim(),
      });
      toast.show(t('closings.adjusted'), { tone: 'success' });
      onClose();
    } catch (caught) {
      setError(closingErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('closings.adjust.title')}
      description={t('closings.adjust.body')}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('closings.adjust.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-4"
      >
        {rows.length > 0 && (
          <ul className="flex flex-col divide-y divide-neutral-100 rounded-lg border border-neutral-200">
            {rows.map((row) => {
              const product = names.products.get(row.productId);
              return (
                <li
                  key={row.productId}
                  className="flex items-center justify-between gap-4 px-4 py-3"
                >
                  <span className="text-sm font-medium">{productName(names, row.productId)}</span>
                  <QuantityInput
                    value={qtys[row.productId] ?? 0}
                    onChange={(qty) => setQtys((current) => ({ ...current, [row.productId]: qty }))}
                    packSize={product?.packSize ?? 1}
                    unit={product?.baseUnit ?? 'pcs'}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label={t('closings.adjust.cash')}>
            <MoneyInput value={cash} onChange={setCash} />
          </FormField>
          <FormField label={t('closings.adjust.cheques')}>
            <MoneyInput value={cheques} onChange={setCheques} />
          </FormField>
          <FormField label={t('closings.adjust.chequeCount')}>
            <Input
              inputMode="numeric"
              value={chequeCount}
              onChange={(event) =>
                setChequeCount(event.target.value.replace(/\D/g, '').slice(0, 4))
              }
            />
          </FormField>
        </div>
        <FormField label={t('closings.adjust.note')} required error={error ?? undefined}>
          <Textarea
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
      </form>
    </Modal>
  );
}
