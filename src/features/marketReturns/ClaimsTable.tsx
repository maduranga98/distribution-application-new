import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { CLAIM_STATUS_KEYS, type MarketClaim } from '../../lib/marketReturns';
import { DataTable } from '../../ui';
import { ClaimStatusBadge } from './StatusBadges';

type Props = {
  rows: readonly MarketClaim[];
  loading: boolean;
  error?: string;
  /** Given to company staff, who see every distributor's claims. */
  distributorNames?: ReadonlyMap<string, string>;
};

/** Claims to the company with their status, value and the company's credit note once decided. */
export function ClaimsTable({ rows, loading, error, distributorNames }: Props) {
  const navigate = useNavigate();
  const columns = useMemo<ColumnDef<MarketClaim>[]>(
    () => [
      {
        id: 'claimNo',
        header: t('marketReturns.claims.col.claimNo'),
        accessorFn: (row) => row.claimNo,
        cell: ({ row }) => (
          <Link
            to={`/market-returns/claims/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.claimNo}
          </Link>
        ),
      },
      ...(distributorNames
        ? [
            {
              id: 'distributor',
              header: t('marketReturns.claims.col.distributor'),
              accessorFn: (row: MarketClaim) =>
                distributorNames.get(row.distributorId) ?? row.distributorId,
            },
          ]
        : []),
      {
        id: 'submitted',
        header: t('marketReturns.claims.col.submitted'),
        accessorFn: (row) => row.submittedAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.submittedAt ? formatDate(row.original.submittedAt) : '—'),
        meta: {
          exportValue: (row: MarketClaim) => (row.submittedAt ? formatDate(row.submittedAt) : ''),
        },
      },
      {
        id: 'returns',
        header: t('marketReturns.claims.col.returns'),
        accessorFn: (row) => row.returnIds.length,
        meta: { align: 'right' },
      },
      {
        id: 'value',
        header: t('marketReturns.claims.col.value'),
        accessorFn: (row) => row.totalValue,
        cell: ({ row }) => formatLkr(row.original.totalValue),
        meta: { align: 'right', exportValue: (row: MarketClaim) => formatLkr(row.totalValue) },
      },
      {
        id: 'approved',
        header: t('marketReturns.claims.col.approved'),
        accessorFn: (row) => row.approvedValue ?? -1,
        cell: ({ row }) =>
          row.original.approvedValue === null ? '—' : formatLkr(row.original.approvedValue),
        meta: {
          align: 'right',
          exportValue: (row: MarketClaim) =>
            row.approvedValue === null ? '' : formatLkr(row.approvedValue),
        },
      },
      {
        id: 'creditNote',
        header: t('marketReturns.claims.col.creditNote'),
        accessorFn: (row) => row.creditNoteNo,
        cell: ({ row }) => row.original.creditNoteNo || '—',
      },
      {
        id: 'status',
        header: t('marketReturns.claims.col.status'),
        accessorFn: (row) => t(CLAIM_STATUS_KEYS[row.status]),
        cell: ({ row }) => <ClaimStatusBadge status={row.original.status} />,
      },
    ],
    [distributorNames],
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      loading={loading}
      error={error}
      getRowId={(row) => row.id}
      onRowClick={(row) => navigate(`/market-returns/claims/${row.id}`)}
      exportFileName="market-claims"
      emptyTitle={t('marketReturns.claims.empty.title')}
      emptyDescription={t('marketReturns.claims.empty.body')}
    />
  );
}
