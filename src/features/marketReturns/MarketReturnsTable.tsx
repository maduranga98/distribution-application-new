import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  ALL_RETURNS,
  RETURN_REASONS,
  RETURN_STATUS_KEYS,
  REASON_KEYS,
  filterReturns,
  isReturnFiltered,
  totals,
  type MarketReturn,
  type ReturnReason,
  type ReturnStatus,
} from '../../lib/marketReturns';
import { Button, DataTable, Input, Select } from '../../ui';
import { ReturnStatusBadge } from './StatusBadges';
import { nameOf, type ReturnNames } from './useReturnNames';

type Props = {
  rows: readonly MarketReturn[];
  /** Show only this stage; null shows every stage. */
  status: ReturnStatus | null;
  names: ReturnNames;
  loading: boolean;
  error?: string;
};

/** Market returns with filters (date, rep, shop, reason), totals at cost and price, and CSV. */
export function MarketReturnsTable({ rows, status, names, loading, error }: Props) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState(ALL_RETURNS);
  const visible = useMemo(() => filterReturns(rows, filter, status), [rows, filter, status]);
  const sum = useMemo(() => totals(visible), [visible]);
  const filtered = isReturnFiltered(filter);

  const repOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.repId))]
        .map((id) => ({ value: id, label: nameOf(names.reps, id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, names.reps],
  );
  const shopOptions = useMemo(
    () =>
      [...new Set(rows.map((row) => row.customerId))]
        .map((id) => ({ value: id, label: nameOf(names.customers, id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, names.customers],
  );
  const reasonOptions = RETURN_REASONS.map((reason) => ({
    value: reason,
    label: t(REASON_KEYS[reason]),
  }));

  const columns = useMemo<ColumnDef<MarketReturn>[]>(
    () => [
      {
        id: 'returnNo',
        header: t('marketReturns.col.returnNo'),
        accessorFn: (row) => row.returnNo,
        cell: ({ row }) => (
          <Link
            to={`/market-returns/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.returnNo}
          </Link>
        ),
      },
      {
        id: 'date',
        header: t('marketReturns.col.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => (row.original.date ? formatDate(row.original.date) : '—'),
        meta: { exportValue: (row: MarketReturn) => row.date },
      },
      {
        id: 'shop',
        header: t('marketReturns.col.shop'),
        accessorFn: (row) => nameOf(names.customers, row.customerId),
      },
      {
        id: 'rep',
        header: t('marketReturns.col.rep'),
        accessorFn: (row) => nameOf(names.reps, row.repId),
      },
      {
        id: 'reasons',
        header: t('marketReturns.col.reasons'),
        accessorFn: (row) =>
          [...new Set(row.lines.map((line) => t(REASON_KEYS[line.reason])))].join(', '),
      },
      {
        id: 'items',
        header: t('marketReturns.col.items'),
        accessorFn: (row) => row.lines.reduce((sum, line) => sum + line.qty, 0),
        meta: { align: 'right' },
      },
      {
        id: 'atCost',
        header: t('marketReturns.col.atCost'),
        accessorFn: (row) => row.totalAtCost,
        cell: ({ row }) => formatLkr(row.original.totalAtCost),
        meta: { align: 'right', exportValue: (row: MarketReturn) => formatLkr(row.totalAtCost) },
      },
      {
        id: 'atPrice',
        header: t('marketReturns.col.atPrice'),
        accessorFn: (row) => row.totalAtPrice,
        cell: ({ row }) => formatLkr(row.original.totalAtPrice),
        meta: { align: 'right', exportValue: (row: MarketReturn) => formatLkr(row.totalAtPrice) },
      },
      {
        id: 'status',
        header: t('marketReturns.col.status'),
        accessorFn: (row) => t(RETURN_STATUS_KEYS[row.status]),
        cell: ({ row }) => <ReturnStatusBadge status={row.original.status} />,
      },
    ],
    [names.customers, names.reps],
  );

  return (
    <DataTable
      columns={columns}
      data={visible}
      loading={loading}
      error={error}
      getRowId={(row) => row.id}
      onRowClick={(row) => navigate(`/market-returns/${row.id}`)}
      exportFileName="market-returns"
      emptyTitle={t(filtered ? 'marketReturns.empty.filtered' : 'marketReturns.empty.title')}
      emptyDescription={filtered ? undefined : t('marketReturns.empty.body')}
      toolbar={
        <div
          role="group"
          aria-label={t('marketReturns.filter.label')}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            type="date"
            aria-label={t('marketReturns.filter.date')}
            value={filter.date}
            onChange={(event) => setFilter({ ...filter, date: event.target.value })}
            className="w-40"
          />
          <Select
            aria-label={t('marketReturns.filter.rep')}
            placeholder={t('marketReturns.filter.anyRep')}
            options={repOptions}
            value={filter.repId}
            onChange={(event) => setFilter({ ...filter, repId: event.target.value })}
            className="w-44"
          />
          <Select
            aria-label={t('marketReturns.filter.shop')}
            placeholder={t('marketReturns.filter.anyShop')}
            options={shopOptions}
            value={filter.customerId}
            onChange={(event) => setFilter({ ...filter, customerId: event.target.value })}
            className="w-48"
          />
          <Select
            aria-label={t('marketReturns.filter.reason')}
            placeholder={t('marketReturns.filter.anyReason')}
            options={reasonOptions}
            value={filter.reason === 'all' ? '' : filter.reason}
            onChange={(event) =>
              setFilter({
                ...filter,
                reason: (event.target.value || 'all') as ReturnReason | 'all',
              })
            }
            className="w-44"
          />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setFilter(ALL_RETURNS)}>
              {t('marketReturns.filter.clear')}
            </Button>
          )}
          <span className="ml-auto text-sm text-neutral-500 tabular-nums">
            {t('marketReturns.totals', {
              count: visible.length,
              cost: formatLkr(sum.atCost),
              price: formatLkr(sum.atPrice),
            })}
          </span>
        </div>
      }
    />
  );
}
