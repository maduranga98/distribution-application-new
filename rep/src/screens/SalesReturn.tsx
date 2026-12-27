import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { NoNumbersError, saveInvoice } from '../../../src/data/rep/repWrite';
import type { Customer } from '../../../src/lib/customers';
import { formatDate } from '../../../src/lib/dates';
import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import { cartTotal, priceLine, shopPrice, type CartLine } from '../../../src/lib/repBilling';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { Select } from '../../../src/ui/Select';
import { useToast } from '../../../src/ui/toast-context';
import { useRep } from '../context';
import { CartRow } from '../ui/CartRow';
import { ProductPicker } from '../ui/ProductPicker';
import { Confirm, Header } from '../ui/kit';
import { useEntryBlock, useShop } from '../useShop';

export function SalesReturn() {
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
  return <ReturnForm shop={shop} />;
}

function ReturnForm({ shop }: { shop: Customer }) {
  const { rep, data } = useRep();
  const navigate = useNavigate();
  const toast = useToast();
  const [billId, setBillId] = useState('');
  const [lines, setLines] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const free = data.company.settings.allowFreeReturns;

  const bills = data.sales.filter((s) => s.type === 'sale' && s.customerId === shop.id);
  const bill = bills.find((s) => s.id === billId);

  /** Base units of a product still returnable against the chosen bill. */
  const returnable = (productId: string) => {
    if (!bill) return Number.MAX_SAFE_INTEGER;
    const count = (list: { productId: string; qty: number }[]) =>
      list.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.qty, 0);
    const back = data.sales
      .filter((s) => s.type === 'return' && s.refInvoiceId === bill.id)
      .flatMap((s) => s.lines);
    return count(bill.lines) - count(back);
  };

  const choose = (id: string) => {
    setBillId(id);
    const chosen = bills.find((s) => s.id === id);
    setLines(
      (chosen?.lines ?? []).map((l) => {
        const gross = l.qty * l.unitPrice;
        return {
          productId: l.productId,
          code: l.code,
          name: l.name,
          qty: 0,
          unitPrice: l.unitPrice,
          // What was taken off on the bill comes off the credit too.
          discountPercent: gross > 0 ? Math.round((l.lineDiscount * 100) / gross) : 0,
        };
      }),
    );
  };

  const returning = lines.filter((l) => l.qty > 0);
  const total = cartTotal(returning);
  const tooMany = returning.some((l) => l.qty > returnable(l.productId));
  const ready = returning.length > 0 && !tooMany && (bill !== undefined || free);

  const save = () => {
    setConfirming(false);
    try {
      const number = saveInvoice(rep, {
        kind: 'return',
        prefix: data.company.invoicePrefix,
        shop,
        lines: returning,
        payMode: 'credit',
        paidNow: 0,
        total,
        chequeNo: '',
        chequeDate: '',
        bank: '',
        reference: '',
        holdReason: '',
        ...(bill ? { refInvoiceId: bill.id } : {}),
      });
      navigate(`/bills/${number}`, { replace: true });
    } catch (error) {
      if (!(error instanceof NoNumbersError)) throw error;
      toast.show(t('repApp.home.noNumbers'), { tone: 'error' });
    }
  };

  const book = data.priceBook(shop.priceListId || data.distributorPriceListId);

  return (
    <div className="flex flex-col gap-3">
      <Header title={t('repApp.return.title', { shop: shop.name })} back />
      <p className="text-sm text-neutral-500">{t('repApp.return.hint')}</p>
      {bills.length === 0 && !free ? (
        <EmptyState title={t('repApp.return.none')} />
      ) : (
        <>
          <Select
            aria-label={t('repApp.return.pick')}
            placeholder={t('repApp.return.pick')}
            value={billId}
            onChange={(e) => choose(e.target.value)}
            options={bills.map((s) => ({
              value: s.id,
              label: `${s.number} · ${formatDate(s.date)} · ${formatLkr(s.total)}`,
            }))}
          />
          {lines.map((line) => (
            <CartRow
              key={line.productId}
              line={line}
              hint={bill ? t('repApp.return.sold', { qty: returnable(line.productId) }) : line.code}
              total={priceLine(line).lineTotal}
              maxDiscount={0}
              onChange={(next) =>
                setLines((all) => all.map((l) => (l.productId === next.productId ? next : l)))
              }
              onRemove={() => setLines((all) => all.filter((l) => l.productId !== line.productId))}
            />
          ))}
          {free && !bill && (
            <Button variant="secondary" onClick={() => setPicking(true)}>
              + {t('repApp.bill.add')}
            </Button>
          )}
          <p className="flex justify-between text-lg font-semibold">
            <span>{t('repApp.bill.total')}</span>
            <span>{formatLkr(total)}</span>
          </p>
          {tooMany && (
            <p role="alert" className="text-sm text-red-600">
              {t('repApp.return.tooMany')}
            </p>
          )}
          <Button className="h-12" disabled={!ready} onClick={() => setConfirming(true)}>
            {t('repApp.return.save')}
          </Button>
        </>
      )}
      <ProductPicker
        open={picking}
        products={data.products.filter((p) => !lines.some((l) => l.productId === p.id))}
        detail={(p) => formatLkr(shopPrice(p, book, data.today))}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setLines((all) => [
            ...all,
            {
              productId: p.id,
              code: p.code,
              name: p.name,
              qty: 1,
              unitPrice: shopPrice(p, book, data.today),
              discountPercent: 0,
            },
          ]);
          setPicking(false);
        }}
      />
      <Confirm
        open={confirming}
        message={t('repApp.return.confirm', { amount: formatLkr(total) })}
        onCancel={() => setConfirming(false)}
        onConfirm={save}
      />
    </div>
  );
}
