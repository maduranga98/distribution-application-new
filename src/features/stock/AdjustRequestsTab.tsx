import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { getDownloadURL, ref } from 'firebase/storage';
import { useReadySession } from '../../app/session-context';
import { decideAdjustRequest } from '../../data/stockApi';
import { useAdjustRequests, type AdjustRequest } from '../../data/useAdjustRequests';
import { useProducts } from '../../data/useProducts';
import type { StockLocationInfo } from '../../data/useStock';
import { storage } from '../../firebase';
import { formatDateTime } from '../../lib/dates';
import { t, type MessageKey } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { locationLabel } from '../../lib/stockLocations';
import { formatQuantity } from '../../lib/units';
import { Badge, Button, ConfirmDialog, DataTable, useToast } from '../../ui';

type Props = { info: StockLocationInfo };

const TONES = { pending: 'warning', approved: 'success', rejected: 'neutral' } as const;

type Decision = { request: AdjustRequest; decision: 'approve' | 'reject' } | null;

/**
 * Adjustments waiting for an owner or manager. A distributor sees its own and
 * their outcome; staff approve or reject the pending ones.
 */
export function AdjustRequestsTab({ info }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const isStaff = session.role === 'owner' || session.role === 'manager';
  const ownId = session.role === 'distributor' ? session.distributorId : null;
  const requests = useAdjustRequests(session.companyId, ownId);
  const products = useProducts(session.companyId);
  const [decision, setDecision] = useState<Decision>(null);
  const [busy, setBusy] = useState(false);

  const productById = useMemo(
    () => new Map(products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : []),
    [products],
  );

  const confirm = async () => {
    if (!decision) return;
    setBusy(true);
    try {
      await decideAdjustRequest(decision.request.id, decision.decision);
      toast.show(
        t(decision.decision === 'approve' ? 'stock.requests.approved' : 'stock.requests.rejected'),
        { tone: 'success' },
      );
      setDecision(null);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : t('error.generic'), {
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const openPhoto = async (path: string) => {
    try {
      window.open(await getDownloadURL(ref(storage, path)), '_blank', 'noopener');
    } catch {
      toast.show(t('stock.requests.photoError'), { tone: 'error' });
    }
  };

  const columns = useMemo<ColumnDef<AdjustRequest>[]>(() => {
    const list: ColumnDef<AdjustRequest>[] = [
      {
        id: 'when',
        header: t('stock.col.when'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
      },
      {
        id: 'by',
        header: t('stock.requests.col.by'),
        accessorFn: (row) => row.createdByName,
      },
      {
        id: 'type',
        header: t('stock.col.movementType'),
        accessorFn: (row) => t(`stock.type.${row.type}` as MessageKey),
      },
      {
        id: 'product',
        header: t('stock.col.product'),
        accessorFn: (row) => {
          const product = productById.get(row.productId);
          return product ? `${product.code} ${product.name}` : row.productId;
        },
      },
      {
        id: 'location',
        header: t('stock.col.location'),
        accessorFn: (row) => locationLabel(row.fromLocation ?? row.toLocation, info.names),
      },
      {
        id: 'qty',
        header: t('stock.col.qty'),
        accessorFn: (row) => row.qty,
        cell: ({ row }) => {
          const product = productById.get(row.original.productId);
          const text = product
            ? formatQuantity(row.original.qty, product.packSize, product.baseUnit)
            : String(row.original.qty);
          // An adjustment that adds stock reads as "+", one that removes it as "−".
          return row.original.fromLocation === null ? `+${text}` : `−${text}`;
        },
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
    ];
    if (isStaff) {
      list.push({
        id: 'value',
        header: t('stock.requests.col.value'),
        accessorFn: (row) => row.value,
        cell: ({ row }) => formatLkr(row.original.value),
        enableGlobalFilter: false,
        meta: { align: 'right' },
      });
    }
    list.push(
      {
        id: 'why',
        header: t('stock.col.why'),
        accessorFn: (row) => row.note,
        cell: ({ row }) => (
          <span className="block max-w-xs whitespace-normal text-neutral-600">
            {row.original.note}
            {row.original.photoPath && (
              <button
                type="button"
                onClick={() => void openPhoto(row.original.photoPath)}
                className="ml-2 text-accent-700 underline underline-offset-2"
              >
                {t('stock.requests.photo')}
              </button>
            )}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('stock.col.status'),
        accessorFn: (row) => t(`stock.requests.status.${row.status}` as MessageKey),
        cell: ({ row }) => (
          <Badge tone={TONES[row.original.status]}>
            {t(`stock.requests.status.${row.original.status}` as MessageKey)}
          </Badge>
        ),
      },
    );
    if (isStaff) {
      list.push({
        id: 'actions',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) =>
          row.original.status === 'pending' ? (
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => setDecision({ request: row.original, decision: 'reject' })}
              >
                {t('stock.requests.reject')}
              </Button>
              <Button onClick={() => setDecision({ request: row.original, decision: 'approve' })}>
                {t('stock.requests.approve')}
              </Button>
            </div>
          ) : null,
      });
    }
    return list;
    // openPhoto only uses stable imports and the toast; it is safe to leave out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.names, productById, isStaff]);

  const loading = requests.status === 'loading' || products.status === 'loading' || info.loading;
  return (
    <>
      <DataTable
        columns={columns}
        data={requests.status === 'ready' ? requests.rows : []}
        loading={loading}
        error={requests.status === 'error' ? requests.message : undefined}
        emptyTitle={t('stock.requests.empty.title')}
        emptyDescription={t('stock.requests.empty.body')}
        exportFileName="stock-adjustment-requests"
        getRowId={(row) => row.id}
      />
      <ConfirmDialog
        open={decision !== null}
        title={
          decision?.decision === 'approve'
            ? t('stock.requests.approveTitle')
            : t('stock.requests.rejectTitle')
        }
        message={
          decision?.decision === 'approve'
            ? t('stock.requests.approveBody')
            : t('stock.requests.rejectBody')
        }
        confirmLabel={
          decision?.decision === 'approve'
            ? t('stock.requests.approve')
            : t('stock.requests.reject')
        }
        destructive={decision?.decision === 'reject'}
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setDecision(null)}
      />
    </>
  );
}
