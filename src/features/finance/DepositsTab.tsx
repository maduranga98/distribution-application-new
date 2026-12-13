import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useNavigate } from 'react-router-dom';
import { useChequeDeposits } from '../../data/useChequeDeposits';
import { useDistributors } from '../../data/useDistributors';
import { DEPOSITS_PATH, bankLabel, slipDate, type ChequeDeposit } from '../../lib/cheques';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { t } from '../../lib/i18n';
import type { Scope } from '../../lib/scope';
import { Card, DataTable } from '../../ui';

type Props = { companyId: string; scope: Scope };

/** The deposit slips, newest first. A row opens the printable slip. */
export function DepositsTab({ companyId, scope }: Props) {
  const navigate = useNavigate();
  const deposits = useChequeDeposits(companyId, scope);
  const distributors = useDistributors(scope.kind === 'company' ? companyId : null);
  const names = useMemo(
    () =>
      new Map(
        distributors.status === 'ready'
          ? distributors.distributors.map((row) => [row.id, row.name])
          : [],
      ),
    [distributors],
  );

  const columns = useMemo<ColumnDef<ChequeDeposit>[]>(
    () => [
      {
        id: 'depositNo',
        header: t('deposit.col.depositNo'),
        accessorFn: (row) => row.depositNo,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.depositNo}</span>
        ),
      },
      {
        id: 'date',
        header: t('deposit.col.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => slipDate(row.original.date),
        enableGlobalFilter: false,
      },
      { id: 'bank', header: t('deposit.col.bank'), accessorFn: (row) => bankLabel(row) },
      ...(scope.kind === 'company'
        ? [
            {
              id: 'distributor',
              header: t('deposit.col.distributor'),
              accessorFn: (row: ChequeDeposit) => names.get(row.distributorId) ?? row.distributorId,
            } satisfies ColumnDef<ChequeDeposit>,
          ]
        : []),
      {
        id: 'count',
        header: t('deposit.col.count'),
        accessorFn: (row) => row.chequeCount,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'total',
        header: t('deposit.col.amount'),
        accessorFn: (row) => row.totalAmount,
        cell: ({ row }) => formatLkr(row.original.totalAmount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.totalAmount) },
      },
    ],
    [names, scope.kind],
  );

  return (
    <Card flush>
      <DataTable
        columns={columns}
        data={deposits.status === 'ready' ? deposits.rows : []}
        loading={deposits.status === 'loading'}
        error={deposits.status === 'error' ? deposits.message : undefined}
        getRowId={(row) => row.id}
        onRowClick={(row) => navigate(`${DEPOSITS_PATH}/${row.id}`)}
        exportFileName="cheque-deposits"
        emptyTitle={t('deposit.empty.title')}
        emptyDescription={t('deposit.empty.body')}
      />
    </Card>
  );
}
