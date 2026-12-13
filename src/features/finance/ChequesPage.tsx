import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import { useCheques } from '../../data/usePayments';
import { chequeCounts, isDepositable } from '../../lib/cheques';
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
import type { Scope } from '../../lib/scope';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, Tabs } from '../../ui';
import { DepositModal } from './DepositModal';
import { DepositsTab } from './DepositsTab';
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
type Props = {
  /** Shows one distributor's cheques inside its profile: no page header. */
  distributorId?: string;
};

export function ChequesPage({ distributorId }: Props = {}) {
  const access = useFinanceAccess();
  const navigate = useNavigate();
  const canDeposit = useCan('cheque.deposit');
  const scope = useMemo<Scope | null>(
    () => (distributorId ? { kind: 'distributor', distributorId } : access.scope),
    [distributorId, access.scope],
  );
  const cheques = useCheques(access.companyId, scope);
  const [filter, setFilter] = useState<Filter>('ready');
  const [view, setView] = useState('register');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [depositing, setDepositing] = useState(false);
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
  const reminders = useMemo(() => chequeCounts(rows, today), [rows, today]);
  const depositable = useMemo(
    () =>
      new Set(
        rows
          .filter((row) => isDepositable(row, today) && access.canChangeStatus(row))
          .map((row) => row.id),
      ),
    [rows, today, access],
  );
  const chosen = useMemo(
    () => rows.filter((row) => selected.has(row.id) && depositable.has(row.id)),
    [rows, selected, depositable],
  );
  const selectable = canDeposit && filter === 'ready';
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

  if (!scope) {
    return (
      <>
        <PageHeader title={t('cheques.title')} />
        <Card>
          <EmptyState
            title={t('payments.noDistributor.title')}
            description={t('payments.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const loading = cheques.status === 'loading' || names.loading;
  const filters: Filter[] = ['all', ...CHEQUE_BUCKETS];

  const register = (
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
        selection={
          selectable
            ? {
                selectedIds: selected,
                onChange: (next) =>
                  setSelected(new Set([...next].filter((id) => depositable.has(id)))),
              }
            : undefined
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label={t('cheques.filter.label')}
              className="flex flex-wrap gap-1.5"
            >
              {filters.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={filter === item}
                  onClick={() => {
                    setFilter(item);
                    setSelected(new Set());
                  }}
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
            {!loading && filter === 'ready' && (
              <div className="flex flex-wrap items-center gap-2">
                {reminders.dueToday > 0 && (
                  <Badge tone="accent">
                    {t('cheques.badge.dueToday', { count: reminders.dueToday })}
                  </Badge>
                )}
                {reminders.dueTomorrow > 0 && (
                  <Badge tone="warning">
                    {t('cheques.badge.dueTomorrow', { count: reminders.dueTomorrow })}
                  </Badge>
                )}
                {reminders.stale > 0 && (
                  <Badge tone="danger">
                    {t('cheques.badge.stale', { count: reminders.stale })}
                  </Badge>
                )}
                {selectable && (
                  <Button disabled={chosen.length === 0} onClick={() => setDepositing(true)}>
                    {chosen.length === 0
                      ? t('deposit.action')
                      : t('deposit.action.count', { count: chosen.length })}
                  </Button>
                )}
              </div>
            )}
          </div>
        }
      />
    </Card>
  );

  return (
    <>
      {!distributorId && (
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
      )}
      <Tabs
        aria-label={t('cheques.title')}
        value={view}
        onChange={setView}
        items={[
          { value: 'register', label: t('cheques.tab.register'), content: register },
          {
            value: 'deposits',
            label: t('cheques.tab.deposits'),
            content: <DepositsTab companyId={access.companyId} scope={scope} />,
          },
        ]}
      />
      <DepositModal
        open={depositing}
        cheques={chosen}
        nameOf={names.nameOf}
        onClose={() => setDepositing(false)}
        onDone={() => {
          setDepositing(false);
          setSelected(new Set());
        }}
      />
    </>
  );
}
