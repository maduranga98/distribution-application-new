import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useGrns } from '../../data/useGrns';
import { formatDate } from '../../lib/dates';
import {
  GRN_STATUSES,
  countByStatus,
  filterByStatus,
  sentTotals,
  type Grn,
  type StatusFilter,
} from '../../lib/grn';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { scopeFor } from '../../lib/scope';
import { Badge, Card, DataTable, EmptyState, PageHeader } from '../../ui';
import { GrnStatusBadge } from './GrnStatusBadge';
import { useGrnNames } from './useGrnNames';

const linkButton =
  'inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700';

const FILTER_KEYS = {
  all: 'grn.filter.all',
  toReceive: 'grn.filter.toReceive',
  draft: 'grn.status.draft',
  sent: 'grn.status.sent',
  approved: 'grn.status.approved',
  rejected: 'grn.status.rejected',
  cancelled: 'grn.status.cancelled',
} as const;

function isStatusFilter(value: string | null): value is StatusFilter {
  return (
    value === 'all' ||
    value === 'toReceive' ||
    (GRN_STATUSES as readonly string[]).includes(value ?? '')
  );
}

export function GrnPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const names = useGrnNames();
  const canCreate = useCan('grn.create');
  const direct = session.company.mode === 'direct';
  const isDistributor = session.role === 'distributor';
  const scope = scopeFor(session.role, session.distributorId);
  const distributorId = scope?.kind === 'distributor' ? scope.distributorId : null;
  const grns = useGrns(scope ? session.companyId : null, { distributorId, direct });

  // The company sees its GRNs by status; a distributor starts at what is waiting to be received.
  const filters: StatusFilter[] = isDistributor
    ? ['toReceive', 'approved', 'rejected', 'all']
    : ['all', 'draft', 'sent', 'approved', 'rejected', 'cancelled'];
  const fallback: StatusFilter = isDistributor ? 'toReceive' : 'all';
  const raw = params.get('status');
  const status: StatusFilter = isStatusFilter(raw) && filters.includes(raw) ? raw : fallback;
  const setStatus = (next: StatusFilter) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set('status', next);
    setParams(nextParams, { replace: true });
  };

  const rows = useMemo(() => (grns.status === 'ready' ? grns.rows : []), [grns]);
  const counts = useMemo(() => countByStatus(rows), [rows]);
  const visible = useMemo(() => filterByStatus(rows, status), [rows, status]);
  const countOf = (filter: StatusFilter) =>
    filter === 'all' ? rows.length : filter === 'toReceive' ? counts.sent : counts[filter];

  const columns = useMemo<ColumnDef<Grn>[]>(() => {
    const cols: ColumnDef<Grn>[] = [
      {
        id: 'grnNo',
        header: t('grn.col.number'),
        accessorFn: (row) => row.grnNo || t('grn.draftLabel'),
        cell: ({ row }) => (
          <Link
            to={`/grn/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className={
              row.original.grnNo
                ? 'font-medium text-neutral-900 hover:underline'
                : 'text-neutral-500 hover:underline'
            }
          >
            {row.original.grnNo || t('grn.draftLabel')}
          </Link>
        ),
      },
      {
        id: 'date',
        header: t('grn.col.date'),
        accessorFn: (row) => (row.sentAt ?? row.createdAt)?.getTime() ?? 0,
        cell: ({ row }) => {
          const date = row.original.sentAt ?? row.original.createdAt;
          return date ? formatDate(date) : '—';
        },
        enableGlobalFilter: false,
        meta: {
          exportValue: (row) => {
            const date = row.sentAt ?? row.createdAt;
            return date ? formatDate(date) : '';
          },
        },
      },
    ];
    if (!isDistributor) {
      cols.push({
        id: 'distributor',
        header: t('grn.col.distributor'),
        accessorFn: (row) => names.distributors.get(row.distributorId) ?? row.distributorId,
      });
    }
    cols.push(
      {
        id: 'store',
        header: t('grn.col.store'),
        accessorFn: (row) => names.stores.get(row.fromStoreId) ?? '',
      },
      {
        id: 'vehicle',
        header: t('grn.col.vehicle'),
        accessorFn: (row) => row.vehicleNo,
        cell: ({ row }) => row.original.vehicleNo || '—',
      },
      {
        id: 'items',
        header: t('grn.col.items'),
        accessorFn: (row) => row.items.length,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'value',
        header: t('grn.col.value'),
        accessorFn: (row) => sentTotals(row.items).value,
        cell: ({ row }) => formatLkr(sentTotals(row.original.items).value),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(sentTotals(row.items).value) },
      },
      {
        id: 'status',
        header: t('grn.col.status'),
        accessorFn: (row) => t(`grn.status.${row.status}`),
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <GrnStatusBadge status={row.original.status} />
            {row.original.status === 'approved' && row.original.discrepancy.hasDiscrepancy && (
              <Badge tone="warning">{t('grn.flag.short')}</Badge>
            )}
          </span>
        ),
      },
    );
    return cols;
  }, [isDistributor, names.distributors, names.stores]);

  if (!scope) {
    return (
      <>
        <PageHeader title={t('grn.title')} />
        <Card>
          <EmptyState
            title={t('grn.noDistributor.title')}
            description={t('grn.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const failure = grns.status === 'error' ? grns.message : (names.error ?? undefined);
  const loading = grns.status === 'loading' || names.loading;

  return (
    <>
      <PageHeader
        title={t('grn.title')}
        description={t(isDistributor && !direct ? 'grn.descriptionDistributor' : 'grn.description')}
        actions={
          canCreate && (!isDistributor || direct) ? (
            <Link to="/grn/new" className={linkButton}>
              {t('grn.new')}
            </Link>
          ) : undefined
        }
      />
      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/grn/${row.id}`)}
          exportFileName="grns"
          emptyTitle={t(status === 'all' ? 'grn.empty.title' : 'grn.empty.filtered')}
          emptyDescription={
            status === 'all'
              ? t(isDistributor && !direct ? 'grn.empty.bodyDistributor' : 'grn.empty.body')
              : undefined
          }
          toolbar={
            <div role="group" aria-label={t('grn.filter.label')} className="flex flex-wrap gap-1.5">
              {filters.map((filter) => (
                <button
                  key={filter}
                  type="button"
                  aria-pressed={status === filter}
                  onClick={() => setStatus(filter)}
                  className={`h-9 rounded-lg px-3 text-sm font-medium transition-colors ${
                    status === filter
                      ? 'bg-accent-600 text-white'
                      : 'border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  {t(FILTER_KEYS[filter])}
                  {!loading && (
                    <span className="ml-1.5 tabular-nums opacity-70">{countOf(filter)}</span>
                  )}
                </button>
              ))}
            </div>
          }
        />
      </Card>
    </>
  );
}
