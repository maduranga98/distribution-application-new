import { useState } from 'react';
import { saveClosing } from '../../../src/data/rep/repWrite';
import { t, type MessageKey } from '../../../src/lib/i18n';
import { toCents } from '../../../src/lib/money';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';
import { useRep } from '../context';
import { ProductPicker } from '../ui/ProductPicker';
import { Confirm, Header } from '../ui/kit';

const STATUS_TEXT: Record<string, MessageKey> = {
  submitted: 'repApp.day.submitted',
  approved: 'repApp.day.approved',
  adjusted: 'repApp.day.adjusted',
};

function whole(text: string): number | null {
  return /^\d{1,7}$/.test(text.trim()) ? Number(text.trim()) : null;
}

function money(text: string): number | null {
  try {
    const value = toCents(text);
    return value >= 0 && value <= 100_000_000_000 ? value : null;
  } catch {
    return null;
  }
}

export function DayClose() {
  const { rep, data, online, outbox } = useRep();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<string[]>([]);
  const [cash, setCash] = useState('');
  const [cheques, setCheques] = useState('');
  const [chequeCount, setChequeCount] = useState('');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const { closing } = data;
  if (!rep.vehicleId) return <EmptyState title={t('repApp.bill.needVehicle')} />;
  if (closing && closing.status !== 'rejected') {
    return (
      <>
        <Header title={t('repApp.day.title')} />
        <EmptyState title={t(STATUS_TEXT[closing.status] ?? 'repApp.day.submitted')} />
      </>
    );
  }

  const listed = data.products.filter(
    (p) => (data.stock.get(p.id) ?? 0) > 0 || extra.includes(p.id),
  );
  const stock = listed.map((p) => ({ productId: p.id, qty: whole(counts[p.id] ?? '') }));
  const declared = {
    cash: money(cash),
    cheques: money(cheques),
    chequeCount: whole(chequeCount),
  };
  const complete =
    stock.every((l) => l.qty !== null) &&
    declared.cash !== null &&
    declared.cheques !== null &&
    declared.chequeCount !== null &&
    declared.chequeCount <= 1000;
  // The office works out what you should hold from what it has received.
  const allSent = online && data.pendingCount === 0 && !outbox.some((e) => e.status === 'pending');

  const submit = () => {
    setConfirming(false);
    if (!complete) return;
    saveClosing(
      rep,
      {
        stock: stock.map((l) => ({ productId: l.productId, qty: l.qty ?? 0 })),
        cash: declared.cash ?? 0,
        cheques: declared.cheques ?? 0,
        chequeCount: declared.chequeCount ?? 0,
      },
      note,
      closing ? closing.version : null,
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <Header title={t('repApp.day.title')} />
      {closing && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {t('repApp.day.rejected', { note: closing.note })}
        </p>
      )}
      <p className="text-sm text-neutral-500">{t('repApp.day.hint')}</p>

      <h2 className="text-sm font-semibold">{t('repApp.day.stock')}</h2>
      {listed.map((p) => (
        <FormField key={p.id} label={p.name}>
          <Input
            inputMode="numeric"
            value={counts[p.id] ?? ''}
            onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })}
          />
        </FormField>
      ))}
      <Button variant="secondary" onClick={() => setPicking(true)}>
        + {t('repApp.day.addProduct')}
      </Button>

      <FormField label={t('repApp.day.cash')}>
        <Input inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} />
      </FormField>
      <FormField label={t('repApp.day.cheques')}>
        <Input inputMode="decimal" value={cheques} onChange={(e) => setCheques(e.target.value)} />
      </FormField>
      <FormField label={t('repApp.day.chequeCount')}>
        <Input
          inputMode="numeric"
          value={chequeCount}
          onChange={(e) => setChequeCount(e.target.value)}
        />
      </FormField>
      <FormField label={t('repApp.day.note')}>
        <Input value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} />
      </FormField>

      {!allSent && <p className="text-sm text-neutral-500">{t('repApp.day.needOnline')}</p>}
      {!complete && <p className="text-sm text-neutral-500">{t('repApp.day.invalid')}</p>}
      <Button className="h-12" disabled={!complete || !allSent} onClick={() => setConfirming(true)}>
        {t('repApp.day.submit')}
      </Button>

      <ProductPicker
        open={picking}
        products={data.products.filter((p) => !listed.includes(p))}
        detail={(p) => p.code}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setExtra([...extra, p.id]);
          setPicking(false);
        }}
      />
      <Confirm
        open={confirming}
        message={t('repApp.day.confirm')}
        onCancel={() => setConfirming(false)}
        onConfirm={submit}
      />
    </div>
  );
}
