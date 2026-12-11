import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useBill, useBillAllocations } from '../../data/useBills';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributor } from '../../data/useDistributors';
import { billBalance, isOverdue, daysOverdue, type Bill } from '../../lib/bills';
import { formatDate, formatDateTime, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { scopeFor } from '../../lib/scope';
import { Card, EmptyState, PageHeader, Spinner } from '../../ui';
import { BillActions } from './BillActions';
import { BillLinesTable } from './BillLinesTable';
import { BillPayments } from './BillPayments';
import { BillStatusBadge } from './BillStatusBadge';
import { BillTimeline } from './BillTimeline';
import { BillTotalsCard } from './BillTotalsCard';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="min-w-0 break-words text-right text-neutral-900">{children}</dd>
    </div>
  );
}

const backLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50';

/** One bill (/bills/:id): lines, totals breakdown, payments, timeline and actions. */
export function BillDetailPage() {
  const { id = null } = useParams();
  const session = useReadySession();
  const scope = scopeFor(session.role, session.distributorId);
  const scopedDistributor = scope?.kind === 'distributor' ? scope.distributorId : null;
  const bill = useBill(scope ? session.companyId : null, id);
  const allocations = useBillAllocations(scope ? session.companyId : null, id, scopedDistributor);
  const company = useCompanySettings(session.companyId);
  const distributorId = bill.status === 'ready' ? bill.value.distributorId : null;
  const distributor = useDistributor(session.companyId, distributorId);

  if (bill.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (bill.status === 'error' || bill.status === 'missing') {
    return (
      <Card>
        <EmptyState
          title={t('bills.notFound.title')}
          description={bill.status === 'error' ? bill.message : t('bills.notFound.body')}
          action={
            <Link to="/bills" className="text-sm font-medium text-accent-700 hover:underline">
              {t('bills.backToList')}
            </Link>
          }
        />
      </Card>
    );
  }

  const value: Bill = bill.value;
  const today = todayColombo();
  const overdue = isOverdue(value, today);
  const settings = company.status === 'ready' ? company.doc : null;
  const party = distributor.status === 'ready' ? distributor.distributor : null;

  return (
    <>
      <PageHeader
        title={value.billNo}
        description={`${value.distributorName}${value.createdAt ? ` · ${formatDateTime(value.createdAt)}` : ''}`}
        actions={
          <>
            <BillStatusBadge status={value.status} overdue={overdue} />
            <Link to="/bills" className={backLink}>
              {t('common.back')}
            </Link>
          </>
        }
      />
      <div className="mb-4">
        <BillActions
          bill={value}
          role={session.role}
          logoUrl={settings?.settings.logoUrl ?? ''}
          print={{
            company: {
              name: settings?.name || session.company.name,
              legalName: settings?.settings.legalName ?? '',
              address: settings?.settings.address ?? '',
              phone: settings?.settings.phone ?? '',
              email: settings?.settings.email ?? '',
              vatRegNo: settings?.settings.vatRegNo ?? '',
            },
            bank: {
              bankName: settings?.settings.bankName ?? '',
              bankBranch: settings?.settings.bankBranch ?? '',
              bankAccountName: settings?.settings.bankAccountName ?? '',
              bankAccountNo: settings?.settings.bankAccountNo ?? '',
            },
            distributor: {
              name: party?.name ?? value.distributorName,
              address: party?.address ?? '',
              phone: party?.phone ?? '',
              vatNumber: party?.vatNumber ?? '',
            },
            footer: settings?.settings.invoiceFooter ?? '',
          }}
        />
      </div>

      {value.status === 'cancelled' && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-neutral-100 px-4 py-3 text-sm text-neutral-700"
        >
          {t('bills.cancelledNote', { reason: value.cancelReason })}
        </p>
      )}
      {overdue && (
        <p role="status" className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
          {t('bills.overdueNote', {
            days: daysOverdue(value, today),
            amount: formatLkr(billBalance(value)),
          })}
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <Card title={t('bills.lines.title')} flush>
            <BillLinesTable bill={value} />
            <div className="border-t border-neutral-100 px-5 py-4">
              <BillTotalsCard bill={value} />
            </div>
          </Card>

          <Card title={t('bills.payments.title')} flush>
            <BillPayments state={allocations} />
          </Card>

          {value.note !== '' && (
            <Card title={t('bills.note.title')}>
              <p className="whitespace-pre-wrap break-words text-sm text-neutral-700">
                {value.note}
              </p>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Card title={t('bills.timeline.title')}>
            <BillTimeline
              bill={value}
              allocations={allocations.status === 'ready' ? allocations.rows : []}
            />
          </Card>
          <Card title={t('bills.details.title')}>
            <dl className="divide-y divide-neutral-100">
              <Row label={t('bills.col.distributor')}>
                {session.role === 'distributor' ? (
                  value.distributorName
                ) : (
                  <Link
                    to={`/distributors/${value.distributorId}`}
                    className="text-accent-700 hover:underline"
                  >
                    {value.distributorName || value.distributorId}
                  </Link>
                )}
              </Row>
              {value.orderId ? (
                <Row label={t('bills.col.order')}>
                  <Link to={`/orders/${value.orderId}`} className="text-accent-700 hover:underline">
                    {value.orderNo || value.orderId}
                  </Link>
                </Row>
              ) : (
                <Row label={t('bills.details.source')}>{t('bills.details.manual')}</Row>
              )}
              <Row label={t('bills.col.date')}>
                {value.issueDate ? formatDate(value.issueDate) : '—'}
              </Row>
              <Row label={t('bills.col.due')}>
                {value.dueDate ? formatDate(value.dueDate) : '—'}
              </Row>
              <Row label={t('bills.details.terms')}>
                {t('bills.print.termsDays', { count: value.paymentTermsDays })}
              </Row>
              <Row label={t('bills.details.tradeDiscount')}>{`${value.tradeDiscountPercent}%`}</Row>
              <Row label={t('bills.details.vatRate')}>{`${value.vatRate}%`}</Row>
            </dl>
          </Card>
          {value.creditOverride && session.role !== 'distributor' && (
            <Card title={t('bills.override.title')}>
              <p className="text-sm text-neutral-700">
                {t('bills.override.body', {
                  amount: formatLkr(value.creditOverride.overBy),
                  limit: formatLkr(value.creditOverride.creditLimit),
                })}
              </p>
              <p className="mt-2 break-words text-sm text-neutral-900">
                {value.creditOverride.reason}
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
