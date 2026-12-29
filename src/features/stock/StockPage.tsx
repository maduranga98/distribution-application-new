import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useProducts } from '../../data/useProducts';
import { useStockBalances, useStockLocationInfo } from '../../data/useStock';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  buildStockRows,
  filterStockRows,
  negativeLocations,
  stockOwnerOf,
  totalsByLocation,
  type StockRow,
} from '../../lib/stock';
import {
  locationKindLabel,
  locationLabel,
  locationOptions,
  parseLocation,
} from '../../lib/stockLocations';
import { formatQuantityWithTotal } from '../../lib/units';
import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  Select,
  StatCard,
  Switch,
  Tabs,
} from '../../ui';
import { AdjustmentFormModal } from './AdjustmentFormModal';
import { AdjustRequestsTab } from './AdjustRequestsTab';
import { NegativeStockBanner } from './NegativeStockBanner';
import { StocktakeTab } from './StocktakeTab';
import { RecalcDialog } from './RecalcDialog';

const primaryLinkClass =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

type Dialog = 'adjust' | 'recalc' | null;

const TABS = ['balances', 'distributors', 'stocktake', 'requests'] as const;
type TabValue = (typeof TABS)[number];

const linkClass =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';

export function StockPage() {
  const session = useReadySession();
  const canAdjust = useCan('stock.adjust');
  const isOwner = session.role === 'owner';
  const canOpenProducts = session.role !== 'distributor';
  // A distributor reads only its own stock, so every query is filtered to it.
  const scope = session.role === 'distributor' ? session.distributorId : null;
  const balances = useStockBalances(session.companyId, scope);
  const products = useProducts(session.companyId);
  const settings = useCompanySettings(session.companyId);
  const info = useStockLocationInfo(session.companyId, scope);
  const [params, setParams] = useSearchParams();
  const [lowOnly, setLowOnly] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(true);
  const [dialog, setDialog] = useState<Dialog>(null);

  // Counts and approval requests are readable by owner, manager and distributor only.
  const canCount = ['owner', 'manager', 'distributor'].includes(session.role);
  // A company with distributors keeps its own stock and theirs on separate tabs,
  // with separate totals. A distributor, or a direct company, has only its own.
  const mode = session.company.mode;
  const split = session.role !== 'distributor' && mode === 'principal';
  const location = params.get('location') ?? '';
  const requested = TABS.find((value) => value === params.get('tab'));
  const allowed = requested === 'distributors' ? split : requested === 'balances' || canCount;
  // A link to a distributor's location opens the tab that holds it.
  const fallback: TabValue =
    split && location !== '' && stockOwnerOf(location, mode) === 'distributors'
      ? 'distributors'
      : 'balances';
  const tab: TabValue = requested && allowed ? requested : fallback;
  const setTab = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'balances') next.delete('tab');
    else next.set('tab', value);
    // The chosen location belongs to the tab being left.
    next.delete('location');
    setParams(next, { replace: true });
  };

  const setLocation = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('location', value);
    else next.delete('location');
    setParams(next, { replace: true });
  };

  const loading =
    balances.status === 'loading' ||
    products.status === 'loading' ||
    settings.status === 'loading' ||
    info.loading;
  const failure =
    balances.status === 'error'
      ? balances.message
      : products.status === 'error'
        ? products.message
        : settings.status === 'error'
          ? settings.message
          : undefined;

  const loadedRows = useMemo(
    () =>
      balances.status === 'ready' && products.status === 'ready' && settings.status === 'ready'
        ? buildStockRows(balances.rows, products.rows, settings.doc.settings.lowStockThreshold)
        : [],
    [balances, products, settings],
  );
  const allRows = useMemo(() => {
    if (!split) return loadedRows;
    const owner = tab === 'distributors' ? 'distributors' : 'company';
    return loadedRows.filter((row) => stockOwnerOf(row.location, mode) === owner);
  }, [loadedRows, split, tab, mode]);
  const rows = useMemo(
    () => filterStockRows(allRows, { location, lowOnly, hideEmpty }),
    [allRows, location, lowOnly, hideEmpty],
  );
  const totals = useMemo(() => totalsByLocation(allRows), [allRows]);
  const negatives = useMemo(() => negativeLocations(allRows), [allRows]);
  const visibleValue = rows.reduce((sum, row) => sum + row.value, 0);
  const lowCount = allRows.filter((row) => row.low).length;

  const options = useMemo(() => {
    const all = locationOptions(
      info.names,
      allRows.map((row) => row.location),
    );
    if (!split) return all;
    const owner = tab === 'distributors' ? 'distributors' : 'company';
    return all.filter((option) => stockOwnerOf(option.value, mode) === owner);
  }, [info.names, allRows, split, tab, mode]);

  const columns = useMemo<ColumnDef<StockRow>[]>(
    () => [
      {
        id: 'product',
        header: t('stock.col.product'),
        accessorFn: (row) => `${row.productCode} ${row.productName}`,
        cell: ({ row }) => {
          const label = (
            <>
              {row.original.productCode}
              <span className="ml-2 font-normal text-neutral-600">{row.original.productName}</span>
            </>
          );
          // The product pages belong to the company; a distributor cannot open them.
          return canOpenProducts ? (
            <Link
              to={`/products/${row.original.productId}`}
              className="font-medium text-neutral-900 hover:underline"
            >
              {label}
            </Link>
          ) : (
            <span className="font-medium text-neutral-900">{label}</span>
          );
        },
        meta: { exportValue: (row) => `${row.productCode} ${row.productName}` },
      },
      {
        id: 'location',
        header: t('stock.col.location'),
        accessorFn: (row) => locationLabel(row.location, info.names),
      },
      {
        id: 'type',
        header: t('stock.col.type'),
        accessorFn: (row) => {
          const parsed = parseLocation(row.location);
          return parsed ? locationKindLabel(parsed.kind) : '';
        },
      },
      {
        id: 'quantity',
        header: t('stock.col.onHand'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => (
          <span
            className={
              row.original.qty < 0
                ? 'font-medium text-red-600'
                : row.original.low
                  ? 'font-medium text-amber-700'
                  : undefined
            }
          >
            {formatQuantityWithTotal(
              row.original.qty,
              row.original.packSize,
              row.original.baseUnit,
            )}
          </span>
        ),
        meta: { align: 'right', exportValue: (row) => row.qty },
      },
      {
        id: 'reorder',
        header: t('stock.col.reorder'),
        accessorFn: (row) => row.reorderLevel,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'value',
        header: t('stock.col.value'),
        accessorFn: (row) => row.value,
        cell: ({ row }) => formatLkr(row.original.value),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.value) },
      },
      {
        id: 'status',
        header: t('stock.col.status'),
        accessorFn: (row) =>
          row.qty < 0 ? t('stock.status.negative') : row.low ? t('stock.status.low') : '',
        cell: ({ row }) =>
          row.original.qty < 0 ? (
            <Badge tone="danger">{t('stock.status.negative')}</Badge>
          ) : row.original.low ? (
            <Badge tone="warning">{t('stock.status.low')}</Badge>
          ) : null,
      },
    ],
    [info.names, canOpenProducts],
  );

  const empty = !loading && !failure && allRows.length === 0;

  const balancesContent = (
    <>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label={t('stock.total.value')}
          value={formatLkr(allRows.reduce((sum, row) => sum + row.value, 0))}
          hint={t(
            !split
              ? 'stock.total.valueHint'
              : tab === 'distributors'
                ? 'stock.total.valueHintDistributors'
                : 'stock.total.valueHintCompany',
          )}
          loading={loading}
        />
        <StatCard label={t('stock.total.locations')} value={totals.length} loading={loading} />
        <StatCard label={t('stock.total.low')} value={lowCount} loading={loading} />
      </div>

      {totals.length > 1 && (
        <Card title={t('stock.byLocation')} className="mb-6">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {totals.map((total) => {
              const selected = total.location === location;
              return (
                <li key={total.location}>
                  <button
                    type="button"
                    onClick={() => setLocation(selected ? '' : total.location)}
                    aria-pressed={selected}
                    className={`w-full rounded-lg border p-4 text-left transition-colors ${
                      selected
                        ? 'border-accent-600 bg-accent-50'
                        : 'border-neutral-200 hover:bg-neutral-50'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium text-neutral-900">
                        {locationLabel(total.location, info.names)}
                      </span>
                      {total.lowCount > 0 && (
                        <Badge tone="warning">
                          {t('stock.lowCount', { count: total.lowCount })}
                        </Badge>
                      )}
                    </span>
                    <span className="mt-1 block text-lg font-semibold tabular-nums">
                      {formatLkr(total.value)}
                    </span>
                    <span className="block text-xs text-neutral-500">
                      {t('stock.productsCount', { count: total.products })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={failure}
        emptyTitle={empty ? t('stock.empty.title') : t('table.noResults')}
        emptyDescription={empty ? t('stock.empty.body') : undefined}
        exportFileName={split && tab === 'distributors' ? 'distributor-stock' : 'stock'}
        getRowId={(row) => row.id}
        toolbar={
          <>
            <div className="w-52">
              <Select
                aria-label={t('stock.filter.location')}
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder={t('stock.filter.allLocations')}
                options={options.map((option) => ({ value: option.value, label: option.label }))}
              />
            </div>
            <Switch checked={lowOnly} onChange={setLowOnly} label={t('stock.filter.lowOnly')} />
            <Switch
              checked={hideEmpty}
              onChange={setHideEmpty}
              label={t('stock.filter.hideEmpty')}
            />
          </>
        }
      />
      {rows.length > 0 && (
        <p className="mt-3 text-right text-sm text-neutral-600">
          {t('stock.shownValue', { value: formatLkr(visibleValue) })}
        </p>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        title={t('stock.title')}
        description={t('stock.description')}
        actions={
          <>
            <Link to="/stock/movements" className={linkClass}>
              {t('stock.history.link')}
            </Link>
            {isOwner && (
              <Button variant="secondary" onClick={() => setDialog('recalc')}>
                {t('stock.recalc.open')}
              </Button>
            )}
            {canAdjust && (
              <>
                {session.role !== 'distributor' && (
                  <Link to="/stock/opening-import" className={linkClass}>
                    {t('stock.opening.link')}
                  </Link>
                )}
                <Button
                  variant={session.role === 'distributor' ? 'primary' : 'secondary'}
                  onClick={() => setDialog('adjust')}
                >
                  {t('stock.adjust.open')}
                </Button>
                {session.role !== 'distributor' && (
                  <Link to="/stock/add" className={primaryLinkClass}>
                    {t('stock.add.open')}
                  </Link>
                )}
              </>
            )}
          </>
        }
      />

      <NegativeStockBanner locations={negatives} names={info.names} />

      {split || canCount ? (
        <Tabs
          aria-label={t('stock.title')}
          value={tab}
          onChange={setTab}
          items={[
            {
              value: 'balances',
              label: t(split ? 'stock.tab.company' : 'stock.tab.balances'),
              content: balancesContent,
            },
            ...(split
              ? [
                  {
                    value: 'distributors',
                    label: t('stock.tab.distributors'),
                    content: balancesContent,
                  },
                ]
              : []),
            ...(canCount
              ? [
                  {
                    value: 'stocktake',
                    label: t('stock.tab.stocktake'),
                    content: <StocktakeTab info={info} />,
                  },
                  {
                    value: 'requests',
                    label: t('stock.tab.requests'),
                    content: <AdjustRequestsTab info={info} />,
                  },
                ]
              : []),
          ]}
        />
      ) : (
        balancesContent
      )}

      {canAdjust && (
        <AdjustmentFormModal
          open={dialog === 'adjust'}
          onClose={() => setDialog(null)}
          info={info}
          initialLocation={location || undefined}
        />
      )}
      {isOwner && (
        <RecalcDialog open={dialog === 'recalc'} onClose={() => setDialog(null)} info={info} />
      )}
    </>
  );
}
