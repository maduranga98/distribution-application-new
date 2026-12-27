import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { NoNumbersError, saveInvoice } from '../../../src/data/rep/repWrite';
import type { Customer } from '../../../src/lib/customers';
import { t } from '../../../src/lib/i18n';
import { formatLkr, toCents } from '../../../src/lib/money';
import {
  PAY_MODES,
  checkSale,
  priceLine,
  shopPrice,
  type CartLine,
  type PayMode,
} from '../../../src/lib/repBilling';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';
import { useToast } from '../../../src/ui/toast-context';
import { useRep } from '../context';
import { CartRow } from '../ui/CartRow';
import { ProductPicker } from '../ui/ProductPicker';
import { Confirm, Header } from '../ui/kit';
import { useEntryBlock, useShop } from '../useShop';

/** Cents typed so far; an empty or half-typed field counts as nothing. */
function centsOf(text: string): number {
  try {
    return Math.max(0, toCents(text));
  } catch {
    return 0;
  }
}

export function NewBill() {
  const shop = useShop();
  const block = useEntryBlock(true);
  if (!shop) return <EmptyState title={t('repApp.shops.missing')} />;
  if (block) {
    return (
      <>
        <Header title={shop.name} back />
        <EmptyState title={t(block)} />
      </>
    );
  }
  return <BillForm shop={shop} />;
}

function BillForm({ shop }: { shop: Customer }) {
  const { rep, data } = useRep();
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = data.company;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [payMode, setPayMode] = useState<PayMode>('cash');
  const [paid, setPaid] = useState('');
  const [cheque, setCheque] = useState({ no: '', date: data.today, bank: '', reference: '' });
  const [holdReason, setHoldReason] = useState('');

  const book = data.priceBook(shop.priceListId || data.distributorPriceListId);
  const priceOf = (id: string) => {
    const product = data.products.find((p) => p.id === id);
    return product ? shopPrice(product, book, data.today) : 0;
  };
  const paidNow = payMode === 'credit' ? 0 : centsOf(paid);
  const check = checkSale({
    lines,
    available: data.stock,
    allowNegativeStock: settings.allowNegativeStock,
    maxDiscountPercent: settings.maxRepDiscountPercent,
    payMode,
    paidNow,
    chequeNo: cheque.no,
    customer: shop,
    creditMode: settings.creditLimitMode,
    holdReason,
  });
  const needsReason = shop.creditHold && payMode !== 'cash' && settings.creditLimitMode === 'warn';

  const save = () => {
    setConfirming(false);
    try {
      const number = saveInvoice(rep, {
        kind: 'sale',
        prefix: data.company.invoicePrefix,
        shop,
        lines,
        payMode,
        paidNow,
        total: check.total,
        chequeNo: cheque.no,
        chequeDate: cheque.date,
        bank: cheque.bank,
        reference: cheque.reference,
        holdReason: needsReason ? holdReason : '',
      });
      navigate(`/bills/${number}`, { replace: true });
    } catch (error) {
      if (!(error instanceof NoNumbersError)) throw error;
      toast.show(t('repApp.home.noNumbers'), { tone: 'error' });
    }
  };

  const sellable = data.products.filter(
    (p) =>
      !lines.some((l) => l.productId === p.id) &&
      (settings.allowNegativeStock || (data.stock.get(p.id) ?? 0) > 0),
  );

  return (
    <div className="flex flex-col gap-3">
      <Header title={t('repApp.bill.title', { shop: shop.name })} back />
      {lines.map((line) => (
        <CartRow
          key={line.productId}
          line={line}
          hint={t('repApp.bill.available', { qty: data.stock.get(line.productId) ?? 0 })}
          total={priceLine(line).lineTotal}
          maxDiscount={settings.maxRepDiscountPercent}
          onChange={(next) =>
            setLines((all) => all.map((l) => (l.productId === next.productId ? next : l)))
          }
          onRemove={() => setLines((all) => all.filter((l) => l.productId !== line.productId))}
        />
      ))}
      <Button variant="secondary" className="h-12" onClick={() => setPicking(true)}>
        + {t('repApp.bill.add')}
      </Button>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t('repApp.bill.payment')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {PAY_MODES.map((mode) => (
            <Button
              key={mode}
              variant={payMode === mode ? 'primary' : 'secondary'}
              aria-pressed={payMode === mode}
              onClick={() => setPayMode(mode)}
            >
              {t(`repApp.bill.mode.${mode}`)}
            </Button>
          ))}
        </div>
        {(payMode === 'cheque' || payMode === 'bank_transfer') && (
          <FormField label={t('repApp.bill.paidNow')}>
            <Input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />
          </FormField>
        )}
        {payMode === 'cheque' && (
          <>
            <FormField label={t('repApp.collect.chequeNo')}>
              <Input
                value={cheque.no}
                onChange={(e) => setCheque({ ...cheque, no: e.target.value })}
              />
            </FormField>
            <FormField label={t('repApp.collect.chequeDate')}>
              <Input
                type="date"
                value={cheque.date}
                onChange={(e) => setCheque({ ...cheque, date: e.target.value })}
              />
            </FormField>
            <FormField label={t('repApp.collect.bank')}>
              <Input
                value={cheque.bank}
                onChange={(e) => setCheque({ ...cheque, bank: e.target.value })}
              />
            </FormField>
          </>
        )}
        {payMode === 'bank_transfer' && (
          <FormField label={t('repApp.collect.reference')}>
            <Input
              value={cheque.reference}
              onChange={(e) => setCheque({ ...cheque, reference: e.target.value })}
            />
          </FormField>
        )}
        {needsReason && (
          <FormField label={t('repApp.bill.holdReason')}>
            <Input value={holdReason} onChange={(e) => setHoldReason(e.target.value)} />
          </FormField>
        )}
      </fieldset>

      <p className="flex justify-between text-lg font-semibold">
        <span>{t('repApp.bill.total')}</span>
        <span>{formatLkr(check.total)}</span>
      </p>
      {lines.length > 0 &&
        [...check.errors, ...check.warnings].map((issue) => (
          <p key={issue} role="alert" className="text-sm text-red-600">
            {t(`repApp.bill.issue.${issue}`)}
          </p>
        ))}
      <Button
        className="h-12"
        disabled={check.errors.length > 0}
        onClick={() => setConfirming(true)}
      >
        {t('repApp.bill.save')}
      </Button>

      <ProductPicker
        open={picking}
        products={sellable}
        detail={(p) => `${formatLkr(priceOf(p.id))} · ${data.stock.get(p.id) ?? 0}`}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setLines((all) => [
            ...all,
            {
              productId: p.id,
              code: p.code,
              name: p.name,
              qty: 1,
              unitPrice: priceOf(p.id),
              discountPercent: 0,
            },
          ]);
          setPicking(false);
        }}
      />
      <Confirm
        open={confirming}
        message={t('repApp.bill.confirm', { amount: formatLkr(check.total) })}
        onCancel={() => setConfirming(false)}
        onConfirm={save}
      />
    </div>
  );
}
