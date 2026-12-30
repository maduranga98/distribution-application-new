import { useId, useState } from 'react';
import { decideClaim, marketReturnErrorMessage } from '../../data/marketReturnsApi';
import { useCompanySettings } from '../../data/useCompanySettings';
import {
  decisionDrafts,
  decisionInput,
  draftFor,
  type DecisionDraft,
} from '../../lib/claimDecision';
import { maxClaimCredit, type ClaimPricing } from '../../lib/claimValue';
import type { Distributor } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { MAX_NOTE_LENGTH, REASON_KEYS, type MarketClaim } from '../../lib/marketReturns';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { Button, FormField, Input, Modal, MoneyInput, Spinner, Textarea, useToast } from '../../ui';

type Props = {
  claim: MarketClaim;
  distributor: Distributor;
  companyId: string;
  products: ReadonlyMap<string, Product>;
  onClose: () => void;
};

/** Waits for the VAT rate, which the default credits are worked out from. */
export function DecideClaimModal(props: Props) {
  const settings = useCompanySettings(props.companyId);
  if (settings.status !== 'ready') {
    return (
      <Modal
        open
        onClose={props.onClose}
        title={t('marketReturns.decide.title', { no: props.claim.claimNo })}
      >
        <div className="flex justify-center py-8">
          {settings.status === 'loading' ? (
            <Spinner />
          ) : (
            <p role="alert" className="text-sm text-red-700">
              {settings.message}
            </p>
          )}
        </div>
      </Modal>
    );
  }
  return <DecideForm {...props} vatRate={settings.doc.settings.vatRate} />;
}

/** Per claimed line: how many units the company takes back and what it credits for them. */
function DecideForm({
  claim,
  distributor,
  products,
  vatRate,
  onClose,
}: Props & { vatRate: number }) {
  const formId = useId();
  const toast = useToast();
  const pricing = (productId: string): ClaimPricing => ({
    companyPrice: products.get(productId)?.companyPrice ?? 0,
    vatApplicable: products.get(productId)?.vatApplicable ?? true,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    vatRate,
  });
  const [drafts, setDrafts] = useState<DecisionDraft[]>(() => decisionDrafts(claim.lines, pricing));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const replace = (index: number, draft: DecisionDraft) =>
    setDrafts((current) => current.map((item, at) => (at === index ? draft : item)));

  const setAll = (approve: boolean) =>
    setDrafts(
      claim.lines.map((line) => draftFor(line, approve ? line.qty : 0, pricing(line.productId))),
    );

  const total = drafts.reduce((sum, draft) => sum + draft.credit, 0);

  const submit = async () => {
    const input = decisionInput(claim.lines, drafts, note, pricing);
    if (!input.ok) {
      setError(t(input.error));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await decideClaim(claim.id, input.lines, note.trim());
      const no = result.claimNo;
      toast.show(
        result.alreadyDone
          ? t('marketReturns.decide.already', { no })
          : result.creditNoteNo
            ? t('marketReturns.decide.done', {
                no,
                value: formatLkr(result.approvedValue),
                note: result.creditNoteNo,
              })
            : t('marketReturns.decide.doneNoCredit', { no }),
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
      title={t('marketReturns.decide.title', { no: claim.claimNo })}
      description={t('marketReturns.decide.body', { name: distributor.name })}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('marketReturns.decide.confirm')}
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
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setAll(true)}>
            {t('marketReturns.decide.approveAll')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setAll(false)}>
            {t('marketReturns.decide.rejectAll')}
          </Button>
        </div>
        {claim.lines.map((line, index) => {
          const draft = drafts[index];
          if (!draft) return null;
          const price = pricing(line.productId);
          return (
            <fieldset key={index} className="rounded-lg border border-neutral-200 p-4">
              <legend className="px-1 text-sm font-medium text-neutral-900">
                {products.get(line.productId)?.name ?? line.productId}
                <span className="ml-2 font-normal text-neutral-500">
                  {t('marketReturns.decide.claimed', { qty: line.qty })} ·{' '}
                  {t(REASON_KEYS[line.reason])}
                </span>
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t('marketReturns.decide.approvedQty')}>
                  <Input
                    inputMode="numeric"
                    value={draft.qtyText}
                    onChange={(event) => {
                      const text = event.target.value.trim();
                      if (/^\d{0,9}$/.test(text)) {
                        replace(index, { ...draftFor(line, Number(text), price), qtyText: text });
                      }
                    }}
                  />
                </FormField>
                <FormField
                  label={t('marketReturns.decide.credit')}
                  hint={t('marketReturns.decide.creditHint', {
                    max: formatLkr(
                      maxClaimCredit(Math.min(draft.qty, line.qty), line.unitCost, price),
                    ),
                  })}
                >
                  <MoneyInput
                    value={draft.credit}
                    onChange={(cents) => replace(index, { ...draft, credit: cents ?? 0 })}
                  />
                </FormField>
              </div>
            </fieldset>
          );
        })}
        <FormField label={t('marketReturns.decide.note')} hint={t('marketReturns.decide.noteHint')}>
          <Textarea
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        <p className="text-sm font-medium text-neutral-900 tabular-nums">
          {t('marketReturns.decide.total', { value: formatLkr(total) })}
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
