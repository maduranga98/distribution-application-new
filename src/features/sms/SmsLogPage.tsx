import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { resendSms, smsErrorMessage } from '../../data/smsApi';
import { useDistributors } from '../../data/useDistributors';
import { useSmsLog } from '../../data/useSmsLog';
import { downloadCsv, toCsv } from '../../lib/csv';
import { formatDateTime, startOfMonth, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import {
  NO_SMS_FILTERS,
  SMS_STATUSES,
  SMS_STATUS_KEYS,
  canResend,
  filterSms,
  hasSmsFilters,
  smsCsv,
  summarizeSms,
  type SmsFilters,
  type SmsLogEntry,
} from '../../lib/smsLog';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DateRange,
  FormField,
  PageHeader,
  Select,
  StatCard,
  useToast,
  type DateRangeValue,
} from '../../ui';
import { SmsStatusBadge } from './SmsStatusBadge';

/**
 * The SMS log (/sms): every message the system has sent or tried to send.
 * Filter by status, distributor and date (this month by default), resend a
 * failed message, see the parts and estimated cost of the period, and export
 * what the filters show.
 */
export function SmsLogPage() {
  const { companyId } = useReadySession();
  const toast = useToast();
  const today = todayColombo();
  const [range, setRange] = useState<DateRangeValue>({ from: startOfMonth(today), to: today });
  const [params] = useSearchParams();
  const [filters, setFilters] = useState<SmsFilters>(() => ({
    ...NO_SMS_FILTERS,
    // The notification bell links here with ?status=failed.
    status: SMS_STATUSES.find((status) => status === params.get('status')) ?? '',
  }));
  const [resending, setResending] = useState<SmsLogEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An open end of the range falls back to this month, so the query is always bounded.
  const from = range.from || startOfMonth(today);
  const to = range.to || today;
  const log = useSmsLog(companyId, from, to);
  const distributors = useDistributors(companyId);

  const rows = useMemo(() => (log.status === 'ready' ? log.rows : []), [log]);
  const visible = useMemo(() => filterSms(rows, filters), [rows, filters]);
  const totals = useMemo(() => summarizeSms(visible), [visible]);
  const filtered = hasSmsFilters(filters);

  const resend = async () => {
    if (!resending) return;
    setBusy(true);
    setError(null);
    try {
      const result = await resendSms(resending.id);
      if (result.outcome === 'invalid_number') {
        setError(t('sms.error.invalidNumber'));
        setBusy(false);
        return;
      }
      toast.show(t(result.outcome === 'sent' ? 'sms.toast.sent' : 'sms.toast.queued'), {
        tone: result.outcome === 'sent' ? 'success' : 'neutral',
      });
      setResending(null);
    } catch (caught) {
      setError(smsErrorMessage(caught));
    }
    setBusy(false);
  };

  const columns = useMemo<ColumnDef<SmsLogEntry>[]>(
    () => [
      {
        id: 'date',
        header: t('sms.col.date'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
        enableGlobalFilter: false,
        meta: {
          exportValue: (row) => (row.createdAt ? formatDateTime(row.createdAt) : ''),
        },
      },
      {
        id: 'distributor',
        header: t('sms.col.distributor'),
        accessorFn: (row) => row.distributorName || row.distributorId || t('sms.test'),
      },
      { id: 'to', header: t('sms.col.to'), accessorFn: (row) => row.to },
      {
        id: 'order',
        header: t('sms.col.order'),
        accessorFn: (row) => row.orderNo,
        cell: ({ row }) =>
          row.original.orderId ? (
            <Link
              to={`/orders/${row.original.orderId}`}
              onClick={(event) => event.stopPropagation()}
              className="text-accent-700 hover:underline"
            >
              {row.original.orderNo || row.original.orderId}
            </Link>
          ) : (
            '—'
          ),
      },
      {
        id: 'message',
        header: t('sms.col.message'),
        accessorFn: (row) => row.text,
        cell: ({ row }) => (
          <span className="block max-w-sm truncate" title={row.original.text}>
            {row.original.text}
          </span>
        ),
      },
      {
        id: 'parts',
        header: t('sms.col.parts'),
        accessorFn: (row) => row.parts,
        enableGlobalFilter: false,
        meta: { align: 'right' },
      },
      {
        id: 'cost',
        header: t('sms.col.cost'),
        accessorFn: (row) => row.cost,
        cell: ({ row }) => formatLkr(row.original.cost),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.cost) },
      },
      {
        id: 'status',
        header: t('sms.col.status'),
        accessorFn: (row) => t(SMS_STATUS_KEYS[row.status]),
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <SmsStatusBadge status={row.original.status} />
            {row.original.status === 'failed' && row.original.error !== '' && (
              <span className="max-w-xs text-xs text-red-700">{row.original.error}</span>
            )}
            {row.original.status === 'queued' && row.original.attempts > 0 && (
              <span className="text-xs text-neutral-500">
                {t('sms.retrying', { attempts: row.original.attempts })}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) =>
          canResend(row.original) ? (
            <Button
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                setError(null);
                setResending(row.original);
              }}
            >
              {t('sms.resend')}
            </Button>
          ) : null,
        meta: { align: 'right' },
      },
    ],
    [setError, setResending],
  );

  const failure = log.status === 'error' ? log.message : undefined;
  const loading = log.status === 'loading';
  const set = (patch: Partial<SmsFilters>) => setFilters((current) => ({ ...current, ...patch }));

  return (
    <>
      <PageHeader title={t('sms.title')} description={t('sms.description')} />

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('sms.stat.messages')}
          loading={loading}
          value={totals.messages}
          hint={t('sms.stat.failed', { count: totals.failed })}
        />
        <StatCard label={t('sms.stat.parts')} loading={loading} value={totals.parts} />
        <StatCard
          label={t('sms.stat.cost')}
          loading={loading}
          value={formatLkr(totals.cost)}
          hint={t('sms.stat.costHint')}
        />
      </div>

      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-x-5 gap-y-4">
          <FormField label={t('sms.filter.status')} className="w-44">
            <Select
              value={filters.status}
              onChange={(event) =>
                set({ status: SMS_STATUSES.find((s) => s === event.target.value) ?? '' })
              }
              placeholder={t('sms.filter.allStatuses')}
              options={SMS_STATUSES.map((status) => ({
                value: status,
                label: t(SMS_STATUS_KEYS[status]),
              }))}
            />
          </FormField>
          <FormField label={t('sms.filter.distributor')} className="w-56">
            <Select
              value={filters.distributorId}
              onChange={(event) => set({ distributorId: event.target.value })}
              placeholder={t('sms.filter.allDistributors')}
              options={
                distributors.status === 'ready'
                  ? distributors.distributors
                      .filter((item) => item.id !== 'self')
                      .map((item) => ({ value: item.id, label: item.name }))
                  : []
              }
            />
          </FormField>
          <DateRange value={range} onChange={setRange} />
          {filtered && (
            <Button variant="ghost" onClick={() => setFilters(NO_SMS_FILTERS)}>
              {t('sms.filter.clear')}
            </Button>
          )}
        </div>
      </Card>

      <Card flush>
        <DataTable
          columns={columns}
          data={visible}
          loading={loading}
          error={failure}
          getRowId={(row) => row.id}
          exportFileName="sms-log"
          onExport={() => downloadCsv(`sms-log-${from}-to-${to}.csv`, toCsv(smsCsv(visible, t)))}
          emptyTitle={t(filtered ? 'sms.empty.filtered' : 'sms.empty.title')}
          emptyDescription={t(filtered ? 'sms.empty.filteredBody' : 'sms.empty.body')}
        />
      </Card>
      <p className="mt-3 text-xs text-neutral-500">{t('sms.hint')}</p>

      <ConfirmDialog
        open={resending !== null}
        title={t('sms.resend.title')}
        message={error ?? t('sms.resend.body', { to: resending?.to ?? '' })}
        confirmLabel={t('sms.resend')}
        loading={busy}
        onCancel={() => setResending(null)}
        onConfirm={() => void resend()}
      />
    </>
  );
}
