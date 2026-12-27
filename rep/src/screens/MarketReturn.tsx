import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { saveMarketReturn } from '../../../src/data/rep/repWrite';
import { t } from '../../../src/lib/i18n';
import { REASON_KEYS, RETURN_REASONS, type ReturnReason } from '../../../src/lib/marketReturns';
import { shopPrice } from '../../../src/lib/repBilling';
import type { MarketReturnLineInput } from '../../../src/lib/repDocs';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';
import { Select } from '../../../src/ui/Select';
import { useToast } from '../../../src/ui/toast-context';
import { useRep } from '../context';
import { ProductPicker } from '../ui/ProductPicker';
import { Confirm, Header } from '../ui/kit';
import { useEntryBlock, useShop } from '../useShop';

export function MarketReturn() {
  const { rep, data } = useRep();
  const shop = useShop();
  const block = useEntryBlock(false);
  const navigate = useNavigate();
  const toast = useToast();
  const [lines, setLines] = useState<MarketReturnLineInput[]>([]);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (!shop) return <EmptyState title={t('repApp.shops.missing')} />;
  if (block) {
    return (
      <>
        <Header title={shop.name} back />
        <EmptyState title={t(block)} />
      </>
    );
  }
  const change = (index: number, patch: Partial<MarketReturnLineInput>) =>
    setLines((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const book = data.priceBook(shop.priceListId || data.distributorPriceListId);

  const save = () => {
    setConfirming(false);
    const number = saveMarketReturn(rep, {
      customerId: shop.id,
      shopName: shop.name,
      note,
      lines,
    });
    toast.show(t('repApp.market.saved', { number }), { tone: 'success' });
    navigate(-1);
  };

  return (
    <div className="flex flex-col gap-3">
      <Header title={t('repApp.market.title', { shop: shop.name })} back />
      <p className="text-sm text-neutral-500">{t('repApp.market.hint')}</p>
      {lines.map((line, index) => (
        <div
          key={`${line.productId}-${index}`}
          className="grid grid-cols-2 gap-2 rounded-xl border border-neutral-200 bg-white p-3"
        >
          <p className="col-span-2 text-sm font-medium">{line.name}</p>
          <FormField label={t('repApp.bill.qty')}>
            <Input
              inputMode="numeric"
              value={line.qty === 0 ? '' : String(line.qty)}
              onChange={(e) =>
                change(index, { qty: Number(e.target.value.replace(/\D/g, '').slice(0, 6)) })
              }
            />
          </FormField>
          <FormField label={t('repApp.market.reason')}>
            <Select
              value={line.reason}
              onChange={(e) => change(index, { reason: e.target.value as ReturnReason })}
              options={RETURN_REASONS.map((r) => ({ value: r, label: t(REASON_KEYS[r]) }))}
            />
          </FormField>
          <FormField label={t('repApp.market.batch')}>
            <Input
              value={line.batchNo}
              onChange={(e) => change(index, { batchNo: e.target.value.slice(0, 40) })}
            />
          </FormField>
          <FormField label={t('repApp.market.expiry')}>
            <Input
              type="date"
              value={line.expiryDate}
              onChange={(e) => change(index, { expiryDate: e.target.value })}
            />
          </FormField>
          <Button
            variant="ghost"
            className="col-span-2"
            onClick={() => setLines((all) => all.filter((_, i) => i !== index))}
          >
            {t('repApp.bill.remove')}
          </Button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => setPicking(true)}>
        + {t('repApp.bill.add')}
      </Button>
      <FormField label={t('repApp.market.note')}>
        <Input value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} />
      </FormField>
      <Button
        className="h-12"
        disabled={lines.length === 0 || lines.some((l) => l.qty < 1)}
        onClick={() => setConfirming(true)}
      >
        {t('repApp.market.save')}
      </Button>
      <ProductPicker
        open={picking}
        products={data.products}
        detail={(p) => p.code}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setLines((all) => [
            ...all,
            {
              productId: p.id,
              name: p.name,
              qty: 1,
              reason: 'expired',
              batchNo: '',
              expiryDate: '',
              unitCost: p.cost,
              unitPrice: shopPrice(p, book, data.today),
            },
          ]);
          setPicking(false);
        }}
      />
      <Confirm
        open={confirming}
        message={t('repApp.market.confirm')}
        onCancel={() => setConfirming(false)}
        onConfirm={save}
      />
    </div>
  );
}
