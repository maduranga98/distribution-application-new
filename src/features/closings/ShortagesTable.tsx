import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { formatDate } from '../../lib/dates';
import {
  SHORTAGE_KIND_KEYS,
  SHORTAGE_STATUS_KEYS,
  type RepShortage,
  type ShortageStatus,
} from '../../lib/closings';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Badge, Button, DataTable } from '../../ui';
import { quantityText } from './format';
import { ResolveShortageModal } from './ResolveShortageModal';
import type { ClosingNames } from './useClosingNames';
import { productName } from './useClosingNames';

const TONES = {
  open: 'warning',
  recovered: 'success',
  written_off: 'danger',
  waived: 'neutral',
} as const satisfies Record<ShortageStatus, 'warning' | 'success' | 'danger' | 'neutral'>;

type Props = {
  rows: readonly RepShortage[];
  names: ClosingNames;
  loading: boolean;
  error?: string;
  role: string;
  /** Whether this user may resolve shortages (closing.review). */
  canResolve: boolean;
  /** settings.stockAdjustApprovalValue in cents; 0 means no limit. */
  approvalValue: number;
  /** Hide the rep column when the table is already about one rep. */
  hideRep?: boolean;
};

/** Shortages with an open/all filter and the resolve action. Used on the closings page and a rep's page. */
export function ShortagesTable({
  rows,
  names,
  loading,
  error,
  role,
  canResolve,
  approvalValue,
  hideRep = false,
}: Props) {
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [resolving, setResolving] = useState<RepShortage | null>(null);
  const visible = useMemo(
    () => (onlyOpen ? rows.filter((row) => row.status === 'open') : [...rows]),
    [rows, onlyOpen],
  );

  const itemOf = useMemo(
    () => (row: RepShortage) =>
      row.kind === 'stock'
        ? `${productName(names, row.productId)} · ${quantityText(names, row.productId, row.qty)}`
        : t(row.kind === 'cash' ? 'shortages.item.cash' : 'shortages.item.cheque'),
    [names],
  );

  const columns = useMemo<ColumnDef<RepShortage>[]>(() => {
    const cols: ColumnDef<RepShortage>[] = [
      {
        id: 'date',
        header: t('shortages.col.date'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDate(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
        meta: {
          exportValue: (row) => (row.createdAt ? formatDate(row.createdAt) : ''),
        },
      },
    ];
    if (!hideRep) {
      cols.push({
        id: 'rep',
        header: t('shortages.col.rep'),
        accessorFn: (row) => names.reps.get(row.repId) ?? row.repId,
      });
    }
    cols.push(
      {
        id: 'item',
        header: t('shortages.col.item'),
        accessorFn: (row) => itemOf(row),
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <Badge tone="neutral">{t(SHORTAGE_KIND_KEYS[row.original.kind])}</Badge>
            {itemOf(row.original)}
          </span>
        ),
      },
      {
        id: 'value',
        header: t('shortages.col.value'),
        accessorFn: (row) => row.valueAtCost,
        cell: ({ row }) => formatLkr(row.original.valueAtCost),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.valueAtCost) },
      },
      {
        id: 'closing',
        header: t('shortages.col.closing'),
        accessorFn: (row) => row.closingId,
        cell: ({ row }) => (
          <Link
            to={`/closings/${row.original.closingId}`}
            onClick={(event) => event.stopPropagation()}
            className="text-neutral-700 hover:underline"
          >
            {row.original.closingId.split('_').slice(1).join('_') || '—'}
          </Link>
        ),
      },
      {
        id: 'status',
        header: t('shortages.col.status'),
        accessorFn: (row) => t(SHORTAGE_STATUS_KEYS[row.status]),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.status]}>
            {t(SHORTAGE_STATUS_KEYS[row.original.status])}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) =>
          canResolve && row.original.status === 'open' ? (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => setResolving(row.original)}>
                {t('shortages.resolve')}
              </Button>
            </div>
          ) : null,
        meta: { align: 'right', exportValue: () => '' },
      },
    );
    return cols;
  }, [names.reps, hideRep, itemOf, canResolve]);

  return (
    <>
      <DataTable
        columns={columns}
        data={visible}
        loading={loading}
        error={error}
        getRowId={(row) => row.id}
        exportFileName="rep-shortages"
        emptyTitle={t(
          onlyOpen && rows.length > 0 ? 'shortages.empty.open' : 'shortages.empty.title',
        )}
        emptyDescription={rows.length === 0 ? t('shortages.empty.body') : undefined}
        toolbar={
          <div role="group" aria-label={t('shortages.title')} className="flex gap-1.5">
            {[true, false].map((open) => (
              <button
                key={String(open)}
                type="button"
                aria-pressed={onlyOpen === open}
                onClick={() => setOnlyOpen(open)}
                className={`h-9 rounded-lg px-3 text-sm font-medium transition-colors ${
                  onlyOpen === open
                    ? 'bg-accent-600 text-white'
                    : 'border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                {t(open ? 'shortages.filter.open' : 'shortages.filter.all')}
              </button>
            ))}
          </div>
        }
      />
      <ResolveShortageModal
        shortage={resolving}
        item={resolving ? itemOf(resolving) : ''}
        role={role}
        approvalValue={approvalValue}
        onClose={() => setResolving(null)}
      />
    </>
  );
}
