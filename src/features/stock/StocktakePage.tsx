import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { cancelStocktake, finishStocktake } from '../../data/stockApi';
import { useProducts } from '../../data/useProducts';
import { useStockLocationInfo } from '../../data/useStock';
import { saveCounts, useStocktake, type Stocktake } from '../../data/useStocktakes';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import { locationLabel } from '../../lib/stockLocations';
import { MAX_QUANTITY } from '../../lib/units';
import { addOne, countProgress, findScanned } from '../../lib/stocktakeScan';
import { formatQuantity } from '../../lib/units';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  PageHeader,
  Skeleton,
  Switch,
  useToast,
} from '../../ui';

/** Rows drawn at once; a count can hold thousands of products. */
const PAGE_ROWS = 100;
/** Counts are saved this long after the last change, so typing does not write on every key. */
const SAVE_DELAY_MS = 700;

type SaveState = 'saved' | 'saving' | 'error';

export function StocktakePage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const live = useStocktake(session.companyId, id);
  const ownId = session.role === 'distributor' ? session.distributorId : null;
  const info = useStockLocationInfo(session.companyId, ownId);
  const products = useProducts(session.companyId);

  const back = (
    <Link
      to="/stock?tab=stocktake"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('stocktake.back')}
    </Link>
  );

  if (live.status === 'loading' || products.status === 'loading') {
    return (
      <>
        {back}
        <Skeleton className="h-64 w-full" />
      </>
    );
  }
  if (live.status === 'error' || products.status === 'error') {
    return (
      <>
        {back}
        <EmptyState
          title={t('error.generic')}
          description={live.status === 'error' ? live.message : undefined}
        />
      </>
    );
  }
  if (live.status === 'missing') {
    return (
      <>
        {back}
        <EmptyState
          title={t('stocktake.missing.title')}
          description={t('stocktake.missing.body')}
        />
      </>
    );
  }
  return (
    <>
      {back}
      <Counting
        stocktake={live.value}
        products={products.rows}
        locationName={locationLabel(live.value.location, info.names)}
      />
    </>
  );
}

type CountingProps = {
  stocktake: Stocktake;
  products: readonly Product[];
  locationName: string;
};

function Counting({ stocktake, products, locationName }: CountingProps) {
  const session = useReadySession();
  const toast = useToast();
  const isStaff = session.role === 'owner' || session.role === 'manager';
  const editable = stocktake.status === 'counting';
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // What the person has typed but the document does not show yet, keyed by product.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const pending = useRef<Record<string, number | null>>({});
  const timer = useRef<number | null>(null);

  const flush = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const changes = pending.current;
    if (Object.keys(changes).length === 0) return;
    pending.current = {};
    setSaveState('saving');
    try {
      await saveCounts(session.companyId, stocktake.id, changes);
      setSaveState(Object.keys(pending.current).length === 0 ? 'saved' : 'saving');
    } catch {
      // Keep the changes so the next attempt (or the retry button) sends them again.
      pending.current = { ...changes, ...pending.current };
      setSaveState('error');
    }
  }, [session.companyId, stocktake.id]);

  const setCount = useCallback(
    (productId: string, value: number | null) => {
      pending.current[productId] = value;
      setSaveState('saving');
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  // Send what is left when the page is closed or left.
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      const changes = pending.current;
      if (Object.keys(changes).length > 0) {
        void saveCounts(session.companyId, stocktake.id, changes).catch(() => undefined);
      }
    },
    [session.companyId, stocktake.id],
  );

  const [search, setSearch] = useState('');
  const [uncountedOnly, setUncountedOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_ROWS);
  const [highlight, setHighlight] = useState('');

  const lines = stocktake.lines;
  const progress = countProgress(lines);

  // Once the saved count matches what was typed, show the saved value again, so a
  // change made on another device is not hidden behind an old draft.
  useEffect(() => {
    setDraft((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const line of lines) {
        const typed = previous[line.productId];
        if (typed === undefined || pending.current[line.productId] !== undefined) continue;
        const same = typed === '' ? line.counted === null : Number(typed) === line.counted;
        if (same) {
          delete next[line.productId];
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [lines]);

  const matching = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return lines.filter((line) => {
      if (uncountedOnly && line.counted !== null) return false;
      if (needle === '') return true;
      const product = productById.get(line.productId);
      return (
        (product?.code ?? '').toLowerCase().includes(needle) ||
        (product?.name ?? '').toLowerCase().includes(needle) ||
        (product?.barcode ?? '').includes(needle)
      );
    });
  }, [lines, search, uncountedOnly, productById]);
  const shown = matching.slice(0, limit);

  // ---- barcode scanning: a hidden input receives the scanner's keystrokes.
  const scanRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const scanCandidates = useMemo(
    () =>
      lines.flatMap((line) => {
        const product = productById.get(line.productId);
        return product ? [{ id: product.id, barcode: product.barcode, code: product.code }] : [];
      }),
    [lines, productById],
  );

  const onScan = (code: string) => {
    const productId = findScanned(scanCandidates, code);
    if (productId === null) {
      toast.show(t('stocktake.scan.unknown', { code: code.trim() }), { tone: 'error' });
      return;
    }
    const line = lines.find((item) => item.productId === productId);
    const current =
      pending.current[productId] !== undefined
        ? pending.current[productId]
        : draft[productId] !== undefined && draft[productId] !== ''
          ? Number(draft[productId])
          : (line?.counted ?? null);
    const next = addOne(Number.isFinite(current) ? current : null);
    setDraft((previous) => ({ ...previous, [productId]: String(next) }));
    setCount(productId, next);
    // Make sure the row is on screen, then bring it into view.
    setSearch('');
    setUncountedOnly(false);
    const index = lines.findIndex((item) => item.productId === productId);
    setLimit((value) => Math.max(value, index + PAGE_ROWS / 2));
    setHighlight(productId);
  };

  useEffect(() => {
    if (highlight === '') return;
    rowRefs.current.get(highlight)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const clear = window.setTimeout(() => setHighlight(''), 2500);
    return () => window.clearTimeout(clear);
  }, [highlight]);

  const refocusScanner = () => {
    // Only when nothing else (a quantity box, a button) took focus.
    window.setTimeout(() => {
      if (editable && document.activeElement === document.body) scanRef.current?.focus();
    }, 0);
  };

  // ---- finish and cancel
  const [dialog, setDialog] = useState<'finish' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const finish = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await flush();
      const result = await finishStocktake(stocktake.id);
      setDialog(null);
      toast.show(
        result.status === 'review'
          ? t('stocktake.finish.review')
          : t('stocktake.finish.done', { count: result.posted }),
        { tone: 'success' },
      );
    } catch (error) {
      setDialog(null);
      setFailure(error instanceof Error ? error.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await cancelStocktake(stocktake.id);
      setDialog(null);
      toast.show(t('stocktake.cancel.done'), { tone: 'success' });
    } catch (error) {
      setDialog(null);
      setFailure(error instanceof Error ? error.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const canFinish =
    (stocktake.status === 'counting' && progress.counted > 0) ||
    (stocktake.status === 'review' && isStaff);
  const canCancel = stocktake.status === 'counting' || (stocktake.status === 'review' && isStaff);

  return (
    <>
      <PageHeader
        title={t('stocktake.title', { location: locationName })}
        description={
          stocktake.startedAt
            ? t('stocktake.started', { when: formatDateTime(stocktake.startedAt) })
            : undefined
        }
        actions={
          <>
            {canCancel && (
              <Button variant="secondary" onClick={() => setDialog('cancel')}>
                {t('stocktake.cancel')}
              </Button>
            )}
            {canFinish && (
              <Button onClick={() => setDialog('finish')} disabled={busy}>
                {stocktake.status === 'review' ? t('stocktake.approve') : t('stocktake.finish')}
              </Button>
            )}
          </>
        }
      />

      {failure && (
        <p
          role="alert"
          className="mb-4 whitespace-pre-wrap rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {failure}
        </p>
      )}
      {stocktake.status === 'review' && (
        <p role="status" className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {isStaff
            ? t('stocktake.review.staff', { value: formatLkr(stocktake.reviewValue) })
            : t('stocktake.review.distributor')}
        </p>
      )}
      {stocktake.status === 'cancelled' && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-neutral-100 px-4 py-3 text-sm text-neutral-700"
        >
          {t('stocktake.cancelled')}
        </p>
      )}

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <p className="text-2xl font-semibold tabular-nums">
              {progress.counted}
              <span className="text-base font-normal text-neutral-500"> / {progress.total}</span>
            </p>
            <p className="text-xs text-neutral-500">{t('stocktake.counted')}</p>
          </div>
          {editable && (
            <p className="text-sm text-neutral-600" aria-live="polite">
              {saveState === 'saved' && t('stocktake.save.saved')}
              {saveState === 'saving' && t('stocktake.save.saving')}
              {saveState === 'error' && (
                <>
                  <span className="text-red-600">{t('stocktake.save.error')}</span>{' '}
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => void flush()}
                  >
                    {t('stocktake.save.retry')}
                  </button>
                </>
              )}
            </p>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Input
                type="search"
                aria-label={t('stocktake.search')}
                placeholder={t('stocktake.search')}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setLimit(PAGE_ROWS);
                }}
              />
            </div>
            <Switch
              checked={uncountedOnly}
              onChange={(value) => {
                setUncountedOnly(value);
                setLimit(PAGE_ROWS);
              }}
              label={t('stocktake.uncountedOnly')}
            />
          </div>
        </div>
        {editable && <p className="mt-3 text-xs text-neutral-500">{t('stocktake.scan.hint')}</p>}
      </Card>

      {/* The scanner types into this input; it has no keyboard on phones (inputMode none). */}
      {editable && (
        <input
          ref={scanRef}
          aria-label={t('stocktake.scan.label')}
          className="sr-only"
          inputMode="none"
          autoComplete="off"
          autoFocus
          onBlur={refocusScanner}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            onScan(event.currentTarget.value);
            event.currentTarget.value = '';
          }}
        />
      )}

      {lines.length === 0 ? (
        <EmptyState
          title={t('stocktake.noLines.title')}
          description={t('stocktake.noLines.body')}
        />
      ) : matching.length === 0 ? (
        <EmptyState title={t('table.noResults')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((line) => {
            const product = productById.get(line.productId);
            const value =
              draft[line.productId] ?? (line.counted === null ? '' : String(line.counted));
            const difference = stocktake.differences[line.productId];
            return (
              <li key={line.productId}>
                <div
                  ref={(node) => {
                    if (node) rowRefs.current.set(line.productId, node);
                    else rowRefs.current.delete(line.productId);
                  }}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-white p-3 ${
                    highlight === line.productId
                      ? 'border-accent-600 bg-accent-50'
                      : 'border-neutral-200'
                  }`}
                >
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate font-medium text-neutral-900">
                      {product?.code ?? line.productId}
                      <span className="ml-2 font-normal text-neutral-600">{product?.name}</span>
                    </p>
                    <p className="text-xs text-neutral-500">
                      {t('stocktake.system', {
                        qty: product
                          ? formatQuantity(line.expected, product.packSize, product.baseUnit)
                          : String(line.expected),
                      })}
                    </p>
                  </div>
                  {editable ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={MAX_QUANTITY}
                        step={1}
                        value={value}
                        placeholder={t('stocktake.notCounted')}
                        aria-label={t('stocktake.countFor', {
                          name: product?.name ?? line.productId,
                        })}
                        onChange={(event) => {
                          const text = event.target.value;
                          setDraft((previous) => ({ ...previous, [line.productId]: text }));
                          if (text === '') return setCount(line.productId, null);
                          const number = Number(text);
                          if (
                            Number.isSafeInteger(number) &&
                            number >= 0 &&
                            number <= MAX_QUANTITY
                          ) {
                            setCount(line.productId, number);
                          }
                        }}
                        className="h-11 w-28 rounded-lg border border-neutral-300 px-3 text-right text-base tabular-nums focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-200"
                      />
                      <Button
                        variant="secondary"
                        disabled={line.counted === null && value === ''}
                        onClick={() => {
                          setDraft((previous) => ({ ...previous, [line.productId]: '' }));
                          setCount(line.productId, null);
                        }}
                      >
                        {t('stocktake.clear')}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 text-sm">
                      <span className="tabular-nums">
                        {line.counted === null
                          ? t('stocktake.notCounted')
                          : t('stocktake.countedQty', { qty: line.counted })}
                      </span>
                      {difference !== undefined && difference !== 0 && (
                        <Badge tone={difference < 0 ? 'danger' : 'success'}>
                          {difference > 0 ? `+${difference}` : String(difference)}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {matching.length > shown.length && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((value) => value + PAGE_ROWS)}>
            {t('stocktake.showMore', { count: matching.length - shown.length })}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog === 'finish'}
        title={t('stocktake.finish.title')}
        message={t('stocktake.finish.body', {
          counted: progress.counted,
          left: progress.total - progress.counted,
        })}
        confirmLabel={
          stocktake.status === 'review' ? t('stocktake.approve') : t('stocktake.finish')
        }
        loading={busy}
        onConfirm={() => void finish()}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        title={t('stocktake.cancel.title')}
        message={t('stocktake.cancel.body')}
        confirmLabel={t('stocktake.cancel')}
        destructive
        loading={busy}
        onConfirm={() => void cancel()}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
