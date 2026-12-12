import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useCheques } from '../../data/usePayments';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  CHEQUE_BUCKETS,
  CHEQUE_BUCKET_KEYS,
  chequeBucket,
  chequesOnly,
  type ChequeBucket,
  type Payment,
} from '../../lib/payments';
import { Badge, Card, DataTable, EmptyState, PageHeader } from '../../ui';
import { PaymentActions } from './PaymentActions';
import { useFinanceAccess } from './financeAccess';
import { usePartyNames } from './usePartyNames';

type Filter = ChequeBucket | 'all';

const TONES: Record<ChequeBucket, 'neutral' | 'accent' | 'success' | 'warning' | 'danger'> = {
  post_dated: 'warning',
  ready: 'accent',
  banked: 'success',
  bounced: 'danger',
  cancelled: 'neutral',
};

/**
 * The cheques register: every cheque by where it stands (post-dated, ready to
 * bank, banked, bounced, cancelled), with the banked and bounced actions.
 */
export function ChequesPage() {
  const access = useFinanceAccess();
  const navigate = useNavigate();
  const cheques = useCheques(access.companyId, access.scope);
  const [filter, setFilter] = useState<Filter>('ready');
  const today = todayColombo();

  const rows = useMemo(
    () => (cheques.status === 'ready' ? chequesOnly(cheques.rows) : []),
    [cheques],
  );
  const names = usePartyNames(access.companyId, rows, !access.isDistributor);
  const counts = useMemo(() => {
    const result: Record<ChequeBucket, number> = {
      post_dated: 0,
      ready: 0,
      banked: 0,
      bounced: 0,
      cancelled: 0,
    };
    for (const row of rows) result[chequeBucket(row, todayColombo())] += 1;
    return result;
  }, [rows]);
  const visible = useMemo(
    () => (filter === 'all' ? rows : rows.filter((row) => chequeBucket(row, today) === filter)),
    [rows, filter, today],
  );

  const columns = useMemo<ColumnDef<Payment>[]>(
    () => [
      {
        id: 'chequeNo',
        header: t('cheques.col.number'),
        accessorFn: (row) => row.chequeNo,
        cell: ({ row }) => (
          <Link
            to={`/payments/${row.original.id}`}
            onClick={(event) => event.stopPropagation()}
            className="font-medium text-neutral-900 hover:underline"
          >
            {row.original.chequeNo || '—'}
          </Link>
        ),
      },
      { id: 'bank', header: t('cheques.col.bank'), accessorFn: (row) => row.bank },
      {
        id: 'chequeDate',
        header: t('cheques.col.chequeDate'),
        accessorFn: (row) => row.chequeDate,
        cell: ({ row }) => (row.original.chequeDate ? formatDate(row.original.chequeDate) : '—'),
        enableGlobalFilter: false,
      },
      {
        id: 'party',
        header: t('cheques.col.party'),
        accessorFn: (row) => names.nameOf(row),
      },
      {
        id: 'receipt',
        header: t('cheques.col.receipt'),
        accessorFn: (row) => row.receiptNo,
      },
      {
        id: 'amount',
        header: t('cheques.col.amount'),
        accessorFn: (row) => row.amount,
        cell: ({ row }) => formatLkr(row.original.amount),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.amount) },
      },
      {
        id: 'state',
        header: t('cheques.col.state'),
        accessorFn: (row) => t(CHEQUE_BUCKET_KEYS[chequeBucket(row, today)]),
        cell: ({ row }) => {
          const bucket = chequeBucket(row.original, today);
          return <Badge tone={TONES[bucket]}>{t(CHEQUE_BUCKET_KEYS[bucket])}</Badge>;
        },
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) => (
          <div onClick={(event) => event.stopPropagation()}>
            <PaymentActions
              payment={row.original}
              allowed={access.canChangeStatus(row.original)}
              size="sm"
            />
          </div>
        ),
        meta: { align: 'right', exportValue: () => '' },
      },
    ],
    [names, today, access],
  );

  if (!access.scope) {
    return (
      <>
        <PageHeader title={t('cheques.title')} />
        <Card>
          <EmptyState title={t('payments.noDistributor.title')} description={t('payments.noDistributor.body')} />
        </Card>
      </>
    );
  }

  const loading = cheques.status === 'loading' || names.loading;
  const filters: Filter[] = ['all', ...CHEQUE_BUCKETS];

  return (
    <>
      <PageHeader
        title={t('cheques.title')}
        description={t('cheques.description')}
        actions={
          <Link
            to="/payments"
            className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50"
          >
            {t('cheques.backToPayments')}
          </Link>
        }
      />
      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={cheques.status === 'error' ? cheques.message : undefined}
          getRowId={(row) => row.id}
          onRowClick={(row) => navigate(`/payments/${row.id}`)}
          exportFileName="cheques"
          emptyTitle={t(filter === 'all' ? 'cheques.empty.title' : 'cheques.empty.filtered')}
          emptyDescription={filter === 'all' ? t('cheques.empty.body') : undefined}
          toolbar={
            <div role="group" aria-label={t('cheques.filter.label')} className="flex flex-wrap gap-1.5">
              {filters.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                  className={`h-9 rounded-lg px-3 text-sm font-medium transition-colors ${
                    filter === item
                      ? 'bg-accent-600 text-white'
                      : 'border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
                  }`}
                >
                  {item === 'all' ? t('cheques.filter.all') : t(CHEQUE_BUCKET_KEYS[item])}
                  {!loading && (
                    <span className="ml-1.5 tabular-nums opacity-70">
                      {item === 'all' ? rows.length : counts[item]}
                    </span>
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
