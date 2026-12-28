import { useId, useRef, useState } from 'react';
import { inspectMarketReturn, marketReturnErrorMessage } from '../../data/marketReturnsApi';
import { uploadStockPhoto } from '../../data/stockWrite';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  OUTCOMES,
  OUTCOME_KEYS,
  defaultCredit,
  inspectInput,
  maxCredit,
  type InspectDraft,
  type MarketReturn,
  type Outcome,
} from '../../lib/marketReturns';
import { Button, FormField, Modal, MoneyInput, Select, useToast } from '../../ui';
import type { ReturnNames } from './useReturnNames';

type Props = {
  row: MarketReturn | null;
  companyId: string;
  distributorId: string;
  /** Destroying goods above this value at cost needs a photo; 0 means never. */
  approvalValue: number;
  names: ReturnNames;
  onClose: () => void;
};

/**
 * Decides every received line (resell, claim, destroy, back to supplier) and the
 * credit given to the shop. Only received quantities are inspected. Mounted only
 * while open.
 */
export function InspectReturnModal(props: Props) {
  return props.row ? <InspectForm {...props} row={props.row} /> : null;
}

const OUTCOME_OPTIONS = OUTCOMES.map((outcome) => ({
  value: outcome,
  label: t(OUTCOME_KEYS[outcome]),
}));

function InspectForm({
  row,
  companyId,
  distributorId,
  approvalValue,
  names,
  onClose,
}: Props & { row: MarketReturn }) {
  const formId = useId();
  const toast = useToast();
  const [drafts, setDrafts] = useState<Map<number, InspectDraft>>(
    () =>
      new Map(
        row.lines.map((line, index) => [
          index,
          { outcome: '', creditAmount: defaultCredit(line), photoPath: '' },
        ]),
      ),
  );
  const [uploading, setUploading] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoFor = useRef(0);

  const received = row.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => (line.receivedQty ?? 0) > 0);

  const patch = (index: number, change: Partial<InspectDraft>) =>
    setDrafts((current) => {
      const next = new Map(current);
      const draft = next.get(index);
      if (draft) next.set(index, { ...draft, ...change });
      return next;
    });

  const creditTotal = received.reduce(
    (sum, { index }) => sum + (drafts.get(index)?.creditAmount ?? 0),
    0,
  );

  const upload = async (file: File) => {
    const index = photoFor.current;
    setUploading(index);
    setError(null);
    try {
      const path = await uploadStockPhoto({ companyId, scope: distributorId, file });
      patch(index, { photoPath: path });
    } catch {
      setError(t('marketReturns.inspect.photoError'));
    } finally {
      setUploading(null);
    }
  };

  const submit = async () => {
    const input = inspectInput(row.lines, drafts);
    if (!input.ok) {
      setError(
        t(
          input.reason === 'missing'
            ? 'marketReturns.error.missingLine'
            : 'marketReturns.error.badCredit',
        ),
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await inspectMarketReturn(row.id, input.lines);
      toast.show(
        result.credit > 0
          ? t('marketReturns.inspect.doneCredit', {
              value: formatLkr(result.credit),
              no: result.creditNoteNo,
            })
          : t('marketReturns.inspect.done'),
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
      title={t('marketReturns.inspect.title', { no: row.returnNo })}
      description={t('marketReturns.inspect.body')}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            loading={busy}
            disabled={received.length === 0 || uploading !== null}
          >
            {t('marketReturns.inspect.confirm')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void upload(file);
          }}
        />
        {received.length === 0 && (
          <p className="text-sm text-neutral-500">{t('marketReturns.inspect.noLines')}</p>
        )}
        {received.map(({ line, index }) => {
          const draft = drafts.get(index);
          if (!draft) return null;
          const destroyValue = (line.receivedQty ?? 0) * line.unitCost;
          const photoNeeded =
            draft.outcome === 'destroy' && approvalValue > 0 && destroyValue > approvalValue;
          return (
            <div key={index} className="rounded-lg border border-neutral-200 p-4">
              <p className="text-sm font-medium text-neutral-900">
                {line.name || names.products.get(line.productId)?.name || line.productId}
                <span className="ml-2 font-normal text-neutral-500">
                  {line.receivedQty} × {formatLkr(line.unitPrice)}
                </span>
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <FormField label={t('marketReturns.inspect.outcome')} required>
                  <Select
                    placeholder={t('marketReturns.inspect.choose')}
                    options={OUTCOME_OPTIONS}
                    value={draft.outcome}
                    onChange={(event) =>
                      patch(index, { outcome: event.target.value as Outcome | '' })
                    }
                  />
                </FormField>
                {row.billNo === '' && (
                  <FormField
                    label={t('marketReturns.inspect.credit')}
                    hint={t('marketReturns.inspect.creditHint', { max: formatLkr(maxCredit(line)) })}
                  >
                    <MoneyInput
                      value={draft.creditAmount}
                      onChange={(cents) => patch(index, { creditAmount: cents ?? 0 })}
                    />
                  </FormField>
                )}
              </div>
              {draft.outcome === 'destroy' && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={uploading === index}
                    onClick={() => {
                      photoFor.current = index;
                      fileInput.current?.click();
                    }}
                  >
                    {t(
                      draft.photoPath
                        ? 'marketReturns.inspect.photoDone'
                        : 'marketReturns.inspect.photoAdd',
                    )}
                  </Button>
                  {photoNeeded && !draft.photoPath && (
                    <span className="text-amber-700">
                      {t('marketReturns.inspect.photoNeeded', { value: formatLkr(approvalValue) })}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {row.billNo !== '' && (
          <p className="text-sm text-neutral-500">
            {t('marketReturns.inspect.onBill', { no: row.billNo })}
          </p>
        )}
        {row.billNo === '' && received.length > 0 && (
          <p className="text-sm font-medium text-neutral-900 tabular-nums">
            {t('marketReturns.inspect.creditTotal', { value: formatLkr(creditTotal) })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
