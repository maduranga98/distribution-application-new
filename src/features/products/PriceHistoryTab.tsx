import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { usePriceHistory, RECORDS_LIMIT } from '../../data/useProductRecords';
import { formatDateTime, toColomboDate } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { toChangeLines, type PriceChangeLine } from '../../lib/productHistory';
import { DataTable } from '../../ui';

function moneyOrDash(cents: number | null): string {
  return cents === null ? '—' : formatLkr(cents);
}

type Props = {
  parent: 'products' | 'priceLists';
  parentId: string;
  /** For a price list: product id -> "CODE · Name", shown in a Product column. */
  productLabels?: ReadonlyMap<string, string>;
};

/** Every price change of a product or price list: when, who, which price, old and new. Read-only. */
export function PriceHistoryTab({ parent, parentId, productLabels }: Props) {
  const session = useReadySession();
  const state = usePriceHistory(session.companyId, parent, parentId);

  const lines = useMemo(() => (state.status === 'ready' ? toChangeLines(state.rows) : []), [state]);
  const columns = useMemo<ColumnDef<PriceChangeLine>[]>(
    () => [
      {
        id: 'when',
        header: t('products.history.when'),
        accessorFn: (row) => row.at?.getTime() ?? 0,
        cell: ({ row }) => (row.original.at ? formatDateTime(row.original.at) : '—'),
        meta: { exportValue: (row) => (row.at ? toColomboDate(row.at) : '') },
      },
      { id: 'who', header: t('products.history.who'), accessorFn: (row) => row.who },
      ...(productLabels
        ? [
            {
              id: 'product',
              header: t('products.history.product'),
              accessorFn: (row: PriceChangeLine) =>
                productLabels.get(row.productId) ?? row.productId,
            } satisfies ColumnDef<PriceChangeLine>,
          ]
        : []),
      {
        id: 'price',
        header: t('products.history.price'),
        accessorFn: (row) => t(`products.price.${row.field}` as MessageKey),
      },
      {
        id: 'from',
        header: t('products.history.from'),
        accessorFn: (row) => row.from ?? '',
        cell: ({ row }) => moneyOrDash(row.original.from),
        meta: {
          align: 'right',
          exportValue: (row) => (row.from === null ? '' : centsToDecimal(row.from)),
        },
      },
      {
        id: 'to',
        header: t('products.history.to'),
        accessorFn: (row) => row.to ?? '',
        cell: ({ row }) => <span className="font-medium">{moneyOrDash(row.original.to)}</span>,
        meta: {
          align: 'right',
          exportValue: (row) => (row.to === null ? '' : centsToDecimal(row.to)),
        },
      },
      {
        id: 'source',
        header: t('products.history.source'),
        accessorFn: (row) =>
          row.source ? t(`products.history.source.${row.source}` as MessageKey) : '',
      },
    ],
    [productLabels],
  );

  return (
    <div>
      <DataTable
        columns={columns}
        data={lines}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('products.history.empty')}
        emptyDescription={t('products.history.emptyBody')}
        exportFileName="price-history"
        getRowId={(row) => row.key}
      />
      {state.status === 'ready' && state.rows.length >= RECORDS_LIMIT && (
        <p className="mt-2 text-sm text-neutral-500">
          {t('products.records.latest', { count: RECORDS_LIMIT })}
        </p>
      )}
    </div>
  );
}
