import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { supplierTotals, type Supplier, type SupplierBill } from '../../lib/purchasing';
import { Badge, Button, DataTable } from '../../ui';
import { SupplierFormModal } from './SupplierFormModal';

type Props = {
  suppliers: readonly Supplier[];
  loading: boolean;
  error?: string;
  /** Null when this user may not see money owed. */
  bills: readonly SupplierBill[] | null;
  canWrite: boolean;
};

type Row = Supplier & { owed: number; paid: number };

const moneyColumn = (id: 'owed' | 'paid'): ColumnDef<Row> => ({
  id,
  header: t(`purchasing.col.${id}`),
  accessorFn: (row) => row[id],
  cell: ({ row }) => formatLkr(row.original[id]),
  enableGlobalFilter: false,
  meta: { align: 'right', exportValue: (row) => centsToDecimal(row[id]) },
});

export function SuppliersTab({ suppliers, loading, error, bills, canWrite }: Props) {
  const [editing, setEditing] = useState<{ supplier: Supplier | null } | null>(null);
  const rows = useMemo<Row[]>(() => {
    const totals = supplierTotals(bills ?? [], todayColombo());
    return [...suppliers]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((supplier) => ({
        ...supplier,
        owed: totals.get(supplier.id)?.owed ?? 0,
        paid: totals.get(supplier.id)?.paid ?? 0,
      }));
  }, [suppliers, bills]);

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'name',
        header: t('purchasing.col.supplier'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="flex items-center gap-2 font-medium text-neutral-900">
            {row.original.name}
            {!row.original.active && <Badge>{t('purchasing.supplier.inactive')}</Badge>}
          </span>
        ),
      },
      { id: 'phone', header: t('purchasing.col.phone'), accessorFn: (row) => row.phone },
      {
        id: 'terms',
        header: t('purchasing.col.terms'),
        accessorFn: (row) => row.paymentTermsDays,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      ...(bills ? [moneyColumn('owed'), moneyColumn('paid')] : []),
    ],
    [bills],
  );

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={error}
        getRowId={(row) => row.id}
        exportFileName="suppliers"
        emptyTitle={t('purchasing.suppliers.empty')}
        emptyDescription={t('purchasing.suppliers.emptyBody')}
        onRowClick={canWrite ? (row) => setEditing({ supplier: row }) : undefined}
        toolbar={
          canWrite ? (
            <Button variant="secondary" onClick={() => setEditing({ supplier: null })}>
              {t('purchasing.newSupplier')}
            </Button>
          ) : undefined
        }
      />
      {editing && (
        <SupplierFormModal supplier={editing.supplier} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
