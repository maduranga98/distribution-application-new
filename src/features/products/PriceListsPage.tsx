import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useDistributorAssignments, usePriceLists } from '../../data/usePriceLists';
import { todayColombo, formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  countAssignments,
  priceListStatus,
  sortPriceLists,
  type PriceList,
} from '../../lib/priceLists';
import { Button, DataTable, PageHeader } from '../../ui';
import { PriceListFormModal } from './PriceListFormModal';
import { PriceListStatusBadge } from './PriceListStatusBadge';

export function PriceListsPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const canWrite = useCan('masterData.write');
  const state = usePriceLists(session.companyId);
  const assignments = useDistributorAssignments(session.companyId);
  const [creating, setCreating] = useState(false);

  const today = todayColombo();
  const lists = useMemo(
    () => (state.status === 'ready' ? sortPriceLists(state.rows) : []),
    [state],
  );
  const counts = useMemo(
    () => countAssignments(assignments.status === 'ready' ? assignments.rows : []),
    [assignments],
  );

  const columns = useMemo<ColumnDef<PriceList>[]>(
    () => [
      {
        id: 'name',
        header: t('products.priceLists.col.name'),
        accessorFn: (row) => row.name,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.name}</span>
        ),
      },
      {
        id: 'effectiveFrom',
        header: t('products.priceLists.col.effectiveFrom'),
        accessorFn: (row) => row.effectiveFrom,
        cell: ({ row }) => formatDate(row.original.effectiveFrom),
      },
      {
        id: 'distributors',
        header: t('products.priceLists.col.distributors'),
        accessorFn: (row) => counts.get(row.id) ?? 0,
        meta: { align: 'right' },
      },
      {
        id: 'status',
        header: t('products.priceLists.col.status'),
        accessorFn: (row) => t(`products.priceLists.status.${priceListStatus(row, today)}`),
        cell: ({ row }) => <PriceListStatusBadge status={priceListStatus(row.original, today)} />,
      },
    ],
    [counts, today],
  );

  const newButton = canWrite ? (
    <Button onClick={() => setCreating(true)}>{t('products.priceLists.new')}</Button>
  ) : undefined;
  const empty = state.status === 'ready' && lists.length === 0;

  return (
    <>
      <Link
        to="/products"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('products.priceLists.back')}
      </Link>
      <PageHeader
        title={t('products.priceLists.title')}
        description={t('products.priceLists.description')}
        actions={newButton}
      />
      <DataTable
        columns={columns}
        data={lists}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={empty ? t('products.priceLists.empty.title') : t('table.noResults')}
        emptyDescription={empty ? t('products.priceLists.empty.body') : undefined}
        emptyAction={empty ? newButton : undefined}
        exportFileName="price-lists"
        getRowId={(row) => row.id}
        onRowClick={(row) => navigate(`/products/price-lists/${row.id}`)}
      />
      <PriceListFormModal
        open={creating}
        onClose={() => setCreating(false)}
        list={null}
        lists={lists}
        onSaved={(id) => navigate(`/products/price-lists/${id}`)}
      />
    </>
  );
}
