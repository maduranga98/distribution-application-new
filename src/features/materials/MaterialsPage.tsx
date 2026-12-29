import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useMaterialBalances, useMaterials } from '../../data/useMaterials';
import { useStoreList } from '../../data/useStores';
import { t } from '../../lib/i18n';
import { buildMaterialRows, formatMaterialQty, type MaterialRow } from '../../lib/materials';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Badge, Button, DataTable, PageHeader, Select, StatCard, Tabs } from '../../ui';
import { MaterialFormModal } from './MaterialFormModal';
import { MaterialHistory } from './MaterialHistory';
import { MaterialMoveModal } from './MaterialMoveModal';

type Dialog = { kind: 'form'; row: MaterialRow | null } | { kind: 'move'; materialId: string };

/** The company's raw materials: what is on hand, and what came in and went out. */
export function MaterialsPage() {
  const session = useReadySession();
  const canWrite = useCan('masterData.write');
  const canMove = useCan('material.move');
  const materials = useMaterials(session.companyId);
  const balances = useMaterialBalances(session.companyId);
  const stores = useStoreList(session.companyId);
  const [params, setParams] = useSearchParams();
  const [storeId, setStoreId] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const tab = params.get('tab') === 'history' ? 'history' : 'stock';

  const materialList = materials.status === 'ready' ? materials.rows : [];
  const balanceList = balances.status === 'ready' ? balances.rows : [];
  const storeList = stores.status === 'ready' ? stores.rows : [];
  const loading = materials.status === 'loading' || balances.status === 'loading';
  const failure =
    materials.status === 'error'
      ? materials.message
      : balances.status === 'error'
        ? balances.message
        : undefined;

  const rows = useMemo(
    () =>
      materials.status === 'ready' && balances.status === 'ready'
        ? buildMaterialRows(materials.rows, balances.rows, storeId)
        : [],
    [materials, balances, storeId],
  );

  const columns = useMemo<ColumnDef<MaterialRow>[]>(
    () => [
      {
        id: 'name',
        header: t('materials.col.name'),
        accessorFn: (row) => `${row.code} ${row.name}`,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">
            {row.original.code}
            <span className="ml-2 font-normal text-neutral-600">{row.original.name}</span>
          </span>
        ),
      },
      { id: 'supplier', header: t('materials.col.supplier'), accessorFn: (row) => row.supplier },
      {
        id: 'onHand',
        header: t('materials.col.onHand'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => formatMaterialQty(row.original.qty, row.original.unit),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => formatMaterialQty(row.qty, row.unit) },
      },
      {
        id: 'cost',
        header: t('materials.col.cost'),
        accessorFn: (row) => row.cost,
        cell: ({ row }) => formatLkr(row.original.cost),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.cost) },
      },
      {
        id: 'value',
        header: t('materials.col.value'),
        accessorFn: (row) => row.value,
        cell: ({ row }) => formatLkr(row.original.value),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.value) },
      },
      {
        id: 'status',
        header: t('materials.col.status'),
        accessorFn: (row) =>
          !row.active ? t('materials.status.inactive') : row.low ? t('materials.status.low') : '',
        cell: ({ row }) =>
          !row.original.active ? (
            <Badge>{t('materials.status.inactive')}</Badge>
          ) : row.original.low ? (
            <Badge tone="warning">{t('materials.status.low')}</Badge>
          ) : null,
      },
    ],
    [],
  );

  const empty = !loading && !failure && materialList.length === 0;
  const newButton = canWrite ? (
    <Button variant="secondary" onClick={() => setDialog({ kind: 'form', row: null })}>
      {t('materials.new')}
    </Button>
  ) : undefined;

  const stockContent = (
    <>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('materials.total.value')}
          value={formatLkr(rows.reduce((sum, row) => sum + row.value, 0))}
          loading={loading}
        />
        <StatCard
          label={t('materials.total.count')}
          value={materialList.filter((item) => item.active).length}
          loading={loading}
        />
        <StatCard
          label={t('materials.total.low')}
          value={rows.filter((row) => row.low).length}
          loading={loading}
        />
      </div>
      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        error={failure}
        emptyTitle={empty ? t('materials.empty.title') : t('table.noResults')}
        emptyDescription={empty ? t('materials.empty.body') : undefined}
        emptyAction={empty ? newButton : undefined}
        exportFileName="raw-materials"
        getRowId={(row) => row.id}
        onRowClick={canWrite ? (row) => setDialog({ kind: 'form', row }) : undefined}
        toolbar={
          storeList.length > 1 ? (
            <div className="w-52">
              <Select
                aria-label={t('materials.filter.store')}
                value={storeId}
                onChange={(event) => setStoreId(event.target.value)}
                placeholder={t('materials.filter.allStores')}
                options={storeList.map((store) => ({ value: store.id, label: store.name }))}
              />
            </div>
          ) : undefined
        }
      />
    </>
  );

  return (
    <>
      <PageHeader
        title={t('materials.title')}
        description={t('materials.description')}
        actions={
          <>
            {newButton}
            {canMove && (
              <Button
                onClick={() => setDialog({ kind: 'move', materialId: '' })}
                disabled={materialList.length === 0 || storeList.length === 0}
              >
                {t('materials.move.open')}
              </Button>
            )}
          </>
        }
      />
      <Tabs
        aria-label={t('materials.title')}
        value={tab}
        onChange={(value) =>
          setParams(value === 'history' ? { tab: value } : {}, { replace: true })
        }
        items={[
          { value: 'stock', label: t('materials.tab.stock'), content: stockContent },
          {
            value: 'history',
            label: t('materials.tab.history'),
            content: (
              <MaterialHistory
                companyId={session.companyId}
                materials={materialList}
                stores={storeList}
              />
            ),
          },
        ]}
      />
      {dialog?.kind === 'form' && (
        <MaterialFormModal material={dialog.row} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'move' && (
        <MaterialMoveModal
          materials={materialList}
          balances={balanceList}
          stores={storeList}
          initialMaterialId={dialog.materialId}
          initialStoreId={storeId}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
