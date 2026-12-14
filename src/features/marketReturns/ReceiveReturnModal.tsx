import { useId, useState } from 'react';
import { marketReturnErrorMessage, receiveMarketReturn } from '../../data/marketReturnsApi';
import { t } from '../../lib/i18n';
import type { MarketReturn } from '../../lib/marketReturns';
import { Button, FormField, Input, Modal, useToast } from '../../ui';
import type { ReturnNames } from './useReturnNames';

type Props = { row: MarketReturn | null; names: ReturnNames; onClose: () => void };

/**
 * Confirms the goods arrived. Every line starts at the collected quantity; lower a
 * quantity when less came, and the difference is recorded and flagged. Mounted
 * only while open.
 */
export function ReceiveReturnModal({ row, names, onClose }: Props) {
  return row ? <ReceiveForm row={row} names={names} onClose={onClose} /> : null;
}

function ReceiveForm({ row, names, onClose }: Props & { row: MarketReturn }) {
  const formId = useId();
  const toast = useToast();
  const [counts, setCounts] = useState<string[]>(() => row.lines.map((line) => String(line.qty)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const differing: { index: number; receivedQty: number }[] = [];
    for (const [index, line] of row.lines.entries()) {
      const text = counts[index] ?? '';
      const value = Number(text);
      if (text === '' || !Number.isSafeInteger(value) || value < 0 || value > line.qty) {
        setError(t('marketReturns.error.invalidReceived'));
        return;
      }
      if (value !== line.qty) differing.push({ index, receivedQty: value });
    }
    setBusy(true);
    setError(null);
    try {
      await receiveMarketReturn(row.id, differing);
      toast.show(
        differing.length > 0
          ? t('marketReturns.receive.doneShort', { count: differing.length })
          : t('marketReturns.receive.done'),
        { tone: 'success' },
      );
      onClose();
    } catch (caught) {
      setError(marketReturnErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('marketReturns.receive.title', { no: row.returnNo })}
      description={t('marketReturns.receive.body')}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('marketReturns.receive.confirm')}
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
        {row.lines.map((line, index) => (
          <FormField
            key={index}
            label={`${line.name || names.products.get(line.productId)?.name || line.productId} (${t('marketReturns.line.collected')}: ${line.qty})`}
            error={index === 0 ? (error ?? undefined) : undefined}
          >
            <Input
              inputMode="numeric"
              aria-label={t('marketReturns.receive.qty')}
              value={counts[index] ?? ''}
              onChange={(event) =>
                setCounts(counts.map((value, at) => (at === index ? event.target.value : value)))
              }
            />
          </FormField>
        ))}
      </form>
    </Modal>
  );
}
