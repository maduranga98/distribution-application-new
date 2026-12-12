import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { startStocktake } from '../../data/stockApi';
import { useCatalog } from '../../data/useProducts';
import type { StockLocationInfo } from '../../data/useStock';
import { useStocktakes, type Stocktake } from '../../data/useStocktakes';
import { formatDateTime } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import { locationLabel } from '../../lib/stockLocations';
import { countProgress } from '../../lib/stocktakeScan';
import { Badge, Button, DataTable, FormField, Modal, Select } from '../../ui';
import { stockLocationChoices } from './locationChoices';

type Props = { info: StockLocationInfo };

const TONES = {
  counting: 'accent',
  review: 'warning',
  finished: 'success',
  cancelled: 'neutral',
} as const;

/** The list of counts and the button that opens a new one. */
export function StocktakeTab({ info }: Props) {
  const session = useReadySession();
  const ownId = session.role === 'distributor' ? session.distributorId : null;
  const stocktakes = useStocktakes(session.companyId, ownId);
  const categories = useCatalog(session.companyId, 'categories');
  const [starting, setStarting] = useState(false);

  const categoryName = useMemo(
    () => new Map(categories.status === 'ready' ? categories.rows.map((c) => [c.id, c.name]) : []),
    [categories],
  );

  const columns = useMemo<ColumnDef<Stocktake>[]>(
    () => [
      {
        id: 'started',
        header: t('stocktake.col.started'),
        accessorFn: (row) => row.startedAt?.getTime() ?? 0,
        cell: ({ row }) => (
          <Link
            to={`/stock/stocktake/${row.original.id}`}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.startedAt ? formatDateTime(row.original.startedAt) : '—'}
          </Link>
        ),
        enableGlobalFilter: false,
      },
      {
        id: 'location',
        header: t('stocktake.col.location'),
        accessorFn: (row) => locationLabel(row.location, info.names),
      },
      {
        id: 'scope',
        header: t('stocktake.col.scope'),
        accessorFn: (row) =>
          row.scope === 'all'
            ? t('stocktake.scope.all')
            : (categoryName.get(row.scope) ?? t('stocktake.scope.category')),
      },
      {
        id: 'progress',
        header: t('stocktake.col.progress'),
        accessorFn: (row) => countProgress(row.lines).counted,
        cell: ({ row }) => {
          const { counted, total } = countProgress(row.original.lines);
          return t('stocktake.progress', { counted, total });
        },
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'status',
        header: t('stocktake.col.status'),
        accessorFn: (row) => t(`stocktake.status.${row.status}` as MessageKey),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.status]}>
            {t(`stocktake.status.${row.original.status}` as MessageKey)}
          </Badge>
        ),
      },
    ],
    [info.names, categoryName],
  );

  const loading = stocktakes.status === 'loading' || info.loading;
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setStarting(true)}>{t('stocktake.start')}</Button>
      </div>
      <DataTable
        columns={columns}
        data={stocktakes.status === 'ready' ? stocktakes.rows : []}
        loading={loading}
        error={stocktakes.status === 'error' ? stocktakes.message : undefined}
        emptyTitle={t('stocktake.empty.title')}
        emptyDescription={t('stocktake.empty.body')}
        exportFileName="stocktakes"
        getRowId={(row) => row.id}
      />
      <StartDialog
        open={starting}
        onClose={() => setStarting(false)}
        info={info}
        ownId={ownId}
        categories={categories.status === 'ready' ? categories.rows : []}
      />
    </>
  );
}

type StartProps = {
  open: boolean;
  onClose: () => void;
  info: StockLocationInfo;
  ownId: string | null;
  categories: readonly { id: string; name: string }[];
};

function StartDialog({ open, onClose, info, ownId, categories }: StartProps) {
  const navigate = useNavigate();
  const options = useMemo(() => stockLocationChoices(info.names, ownId), [info.names, ownId]);
  const [location, setLocation] = useState('');
  const [scope, setScope] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await startStocktake(location, scope);
      onClose();
      navigate(`/stock/stocktake/${result.stocktakeId}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('stocktake.start.title')}
      description={t('stocktake.start.description')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={start} loading={busy} disabled={location === ''}>
            {t('stocktake.start.go')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 pb-2">
        <FormField label={t('stocktake.start.location')} required>
          <Select
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder={t('stock.adjust.chooseLocation')}
            options={options.map((option) => ({
              value: option.value,
              label: `${option.label} (${t(`stock.kind.${option.kind}` as const)})`,
            }))}
          />
        </FormField>
        <FormField label={t('stocktake.start.scope')}>
          <Select
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            options={[
              { value: 'all', label: t('stocktake.scope.all') },
              ...categories.map((category) => ({ value: category.id, label: category.name })),
            ]}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
