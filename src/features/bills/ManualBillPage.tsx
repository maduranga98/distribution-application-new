import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { billErrorMessage, createManualBill, creditWarningOf } from '../../data/billApi';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributorPricing } from '../../data/useDistributorPricing';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { useProducts } from '../../data/useProducts';
import {
  MAX_BILL_LINES,
  checkCredit,
  computeBill,
  type BillCalcError,
  type BillInputLine,
} from '../../lib/billing';
import type { CreditWarning } from '../../lib/bills';
import { t, type MessageKey } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { selectableProducts } from '../../lib/stockProducts';
import {
  Button,
  Card,
  EmptyState,
  FormField,
  IconButton,
  MoneyInput,
  PageHeader,
  QuantityInput,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { OrderProductPicker } from '../orders/OrderProductPicker';
import { CreditOverrideModal } from './CreditOverrideModal';

type DraftLine = {
  productId: string;
  qty: number;
  /** Cents per base unit; null while the field is empty. */
  unitPrice: number | null;
  lineDiscount: number | null;
};

const CALC_ERRORS: Record<BillCalcError, MessageKey> = {
  no_lines: 'bills.form.error.noLines',
  too_many_lines: 'bills.form.error.tooMany',
  invalid_line: 'bills.form.error.invalidLine',
  invalid_percent: 'bills.error.invalidBill',
  invalid_vat_rate: 'bills.error.invalidBill',
  too_large: 'bills.form.error.tooLarge',
};

const backLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50';

/** A bill for goods sold to a distributor without an order (/bills/new). Owner and manager only. */
export function ManualBillPage() {
  const session = useReadySession();
  const allowed = session.role === 'owner' || session.role === 'manager';
  const distributors = useDistributors(allowed ? session.companyId : null);
  const [chosen, setChosen] = useState('');

  if (!allowed) {
    return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
  }

  return (
    <>
      <PageHeader
        title={t('bills.form.title')}
        description={t('bills.form.description')}
        actions={
          <Link to="/bills" className={backLink}>
            {t('common.back')}
          </Link>
        }
      />
      <Card className="mb-4">
        <div className="max-w-md">
          <FormField label={t('bills.form.distributor')} required>
            <Select
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              placeholder={t('bills.form.chooseDistributor')}
              options={
                distributors.status === 'ready'
                  ? distributors.distributors
                      .filter((item) => item.active && item.id !== 'self')
                      .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))
                  : []
              }
            />
          </FormField>
        </div>
      </Card>
      {chosen === '' ? (
        <Card>
          <EmptyState title={t('bills.form.pickDistributor')} />
        </Card>
      ) : (
        <ManualBillForm key={chosen} distributorId={chosen} />
      )}
    </>
  );
}

function ManualBillForm({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const navigate = useNavigate();
  const toast = useToast();
  const products = useProducts(session.companyId);
  const pricing = useDistributorPricing(session.companyId, distributorId);
  const distributor = useDistributor(session.companyId, distributorId);
  const company = useCompanySettings(session.companyId);

  const [lines, setLines] = useState<DraftLine[]>([]);
  const [note, setNote] = useState('');
  const [clientRef] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [credit, setCredit] = useState<CreditWarning | null>(null);

  const productMap = useMemo(
    () =>
      new Map<string, Product>(
        products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : [],
      ),
    [products],
  );
  const addable = useMemo(() => {
    if (products.status !== 'ready') return [];
    const taken = new Set(lines.map((line) => line.productId));
    return selectableProducts(products.rows).filter((product) => !taken.has(product.id));
  }, [products, lines]);
  const priceOf = useCallback((product: Product) => pricing.priceOf(product).unitPrice, [pricing]);

  const addLine = (productId: string) => {
    const product = productMap.get(productId);
    if (!product || lines.length >= MAX_BILL_LINES) return;
    setLines((current) => [
      ...current,
      { productId, qty: 1, unitPrice: pricing.priceOf(product).unitPrice, lineDiscount: 0 },
    ]);
  };
  const patch = (productId: string, change: Partial<DraftLine>) =>
    setLines((current) =>
      current.map((line) => (line.productId === productId ? { ...line, ...change } : line)),
    );

  const target = distributor.status === 'ready' ? distributor.distributor : null;
  const vatRate = company.status === 'ready' ? company.doc.settings.vatRate : null;

  const inputs: BillInputLine[] = lines.map((line) => {
    const product = productMap.get(line.productId);
    return {
      productId: line.productId,
      code: product?.code ?? '',
      name: product?.name ?? '',
      qty: line.qty,
      unitPrice: line.unitPrice ?? -1,
      lineDiscount: line.lineDiscount ?? 0,
      vatApplicable: product?.vatApplicable ?? true,
    };
  });
  const calc =
    target && vatRate !== null
      ? computeBill({
          lines: inputs,
          tradeDiscountPercent: target.tradeDiscountPercent,
          vatRate,
        })
      : null;
  const totals = calc?.ok ? calc.totals : null;
  const preview =
    target && totals
      ? checkCredit({
          balance: target.balance,
          creditLimit: target.creditLimit,
          billTotal: totals.total,
        })
      : null;

  const submit = async (override?: string) => {
    setShowProblems(true);
    setError(null);
    if (!calc?.ok) return;
    setBusy(true);
    try {
      const result = await createManualBill({
        distributorId,
        clientRef,
        note: note.trim(),
        lines: lines.map((line) => ({
          productId: line.productId,
          qty: line.qty,
          unitPrice: line.unitPrice ?? 0,
          lineDiscount: line.lineDiscount ?? 0,
        })),
        ...(override ? { creditOverride: { reason: override } } : {}),
      });
      toast.show(t('bills.form.created', { number: result.billNo }), { tone: 'success' });
      navigate(`/bills/${result.billId}`, { replace: true });
    } catch (caught) {
      setBusy(false);
      // Asked to go ahead already: report the failure inside the credit dialog.
      if (override !== undefined) throw new Error(billErrorMessage(caught), { cause: caught });
      const warning = creditWarningOf(caught);
      if (warning) setCredit(warning);
      else setError(billErrorMessage(caught));
    }
  };

  const failure =
    products.status === 'error'
      ? products.message
      : distributor.status === 'error'
        ? distributor.message
        : pricing.error;
  if (failure) {
    return (
      <Card>
        <EmptyState title={t('error.generic')} description={failure} />
      </Card>
    );
  }
  if (products.status === 'loading' || pricing.loading || !target || vatRate === null) {
    return (
      <Card>
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      </Card>
    );
  }

  const problem = calc && !calc.ok ? calc.error : null;

  return (
    <div className="flex flex-col gap-4">
      <Card title={t('bills.form.lines')}>
        <div className="flex flex-col gap-4">
          <div className="max-w-3xl">
            <OrderProductPicker
              products={addable}
              priceOf={priceOf}
              onPick={addLine}
              invalid={showProblems && lines.length === 0}
            />
          </div>
          {pricing.listName !== '' && (
            <p className="text-sm text-neutral-500">
              {t('orders.form.priceList', { name: pricing.listName })}
            </p>
          )}

          {lines.length === 0 ? (
            <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
              {t('bills.form.linesEmpty')}
            </p>
          ) : (
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
              {lines.map((line) => {
                const product = productMap.get(line.productId);
                const gross = line.qty * (line.unitPrice ?? 0);
                const discount = line.lineDiscount ?? 0;
                const lineInvalid = line.unitPrice === null || discount > gross;
                return (
                  <li
                    key={line.productId}
                    className="grid items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_17rem_9rem_9rem_8rem_2.5rem]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-neutral-900">
                        {product?.name ?? t('orders.lines.unknownProduct')}
                      </p>
                      <p className="text-sm text-neutral-500">
                        {product?.code}
                        {product && !product.vatApplicable && ` · ${t('bills.lines.vatNo')}`}
                      </p>
                    </div>
                    <QuantityInput
                      value={line.qty}
                      onChange={(qty) => patch(line.productId, { qty })}
                      packSize={product?.packSize ?? 1}
                      unit={product?.baseUnit ?? 'pcs'}
                      invalid={showProblems && line.qty < 1}
                    />
                    <FormField label={t('bills.lines.unitPrice')}>
                      <MoneyInput
                        value={line.unitPrice}
                        onChange={(unitPrice) => patch(line.productId, { unitPrice })}
                        invalid={showProblems && line.unitPrice === null}
                      />
                    </FormField>
                    <FormField label={t('bills.lines.discount')}>
                      <MoneyInput
                        value={line.lineDiscount}
                        onChange={(lineDiscount) => patch(line.productId, { lineDiscount })}
                        invalid={showProblems && discount > gross}
                      />
                    </FormField>
                    <div className="pt-7 text-sm">
                      <p
                        className={`font-medium tabular-nums ${lineInvalid ? 'text-red-600' : 'text-neutral-900'}`}
                      >
                        {lineInvalid ? '—' : formatLkr(gross - discount)}
                      </p>
                    </div>
                    <IconButton
                      label={t('common.remove')}
                      icon={<CloseIcon />}
                      className="mt-6"
                      onClick={() =>
                        setLines((current) =>
                          current.filter((item) => item.productId !== line.productId),
                        )
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {showProblems && problem && (
            <p role="alert" className="text-sm text-red-600">
              {t(CALC_ERRORS[problem])}
            </p>
          )}

          <div className="flex justify-end border-t border-neutral-100 pt-4">
            <dl className="grid min-w-72 grid-cols-[1fr_auto] gap-x-10 gap-y-1.5 text-sm">
              <dt className="text-neutral-500">{t('bills.print.subtotal')}</dt>
              <dd className="text-right tabular-nums">{formatLkr(totals?.subtotal ?? 0)}</dd>
              <dt className="text-neutral-500">
                {t('bills.print.tradeDiscount', { percent: target.tradeDiscountPercent })}
              </dt>
              <dd className="text-right tabular-nums">{`-${formatLkr(totals?.tradeDiscount ?? 0)}`}</dd>
              <dt className="text-neutral-500">{t('bills.print.vat', { rate: vatRate })}</dt>
              <dd className="text-right tabular-nums">{formatLkr(totals?.vat ?? 0)}</dd>
              <dt className="font-semibold text-neutral-900">{t('bills.print.total')}</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatLkr(totals?.total ?? 0)}
              </dd>
            </dl>
          </div>
          <p className="text-right text-xs text-neutral-500">
            {t('bills.form.terms', { count: target.paymentTermsDays })}
          </p>
        </div>
      </Card>

      {preview?.exceeded && (
        <p
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {t('bills.form.creditPreview', {
            amount: formatLkr(preview.overBy),
            limit: formatLkr(preview.creditLimit),
          })}
        </p>
      )}

      <Card title={t('bills.note.title')}>
        <FormField label={t('bills.form.note')} hint={t('bills.form.noteHint')}>
          <Textarea
            rows={3}
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Link to="/bills" className={backLink}>
          {t('common.cancel')}
        </Link>
        <Button loading={busy} onClick={() => void submit()}>
          {t('bills.form.submit')}
        </Button>
      </div>

      <CreditOverrideModal
        warning={credit}
        onProceed={async (reason) => {
          await submit(reason);
          setCredit(null);
        }}
        onClose={() => setCredit(null)}
      />
    </div>
  );
}
