import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useCustomer } from '../../data/useCustomer';
import { useDistributor } from '../../data/useDistributors';
import { useInvoiceNumbers } from '../../data/useInvoiceNumbers';
import { usePayment, usePaymentShares } from '../../data/usePayments';
import { DEPOSITS_PATH } from '../../lib/cheques';
import { formatDate, formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { METHOD_KEYS, paymentDate, referenceOf, type Payment } from '../../lib/payments';
import type { ReceiptAllocation, ReceiptInput } from '../../lib/receiptPrint';
import { Badge, Card, EmptyState, PageHeader, Spinner } from '../../ui';
import { PaymentActions } from './PaymentActions';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { ReceiptActions } from './ReceiptActions';
import { useFinanceAccess } from './financeAccess';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-neutral-900">{value || '—'}</dd>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex justify-center py-24">{children}</div>;
}

export function PaymentDetailPage() {
  const { id = '' } = useParams();
  const access = useFinanceAccess();
  const payment = usePayment(access.scope ? access.companyId : null, id);

  if (!access.scope || payment.status === 'missing') {
    return (
      <Card>
        <EmptyState
          title={t('payments.notFound.title')}
          description={t('payments.notFound.body')}
          action={
            <Link to="/payments" className="text-sm font-medium text-accent-700 hover:underline">
              {t('payments.backToList')}
            </Link>
          }
        />
      </Card>
    );
  }
  if (payment.status === 'loading') {
    return (
      <Centered>
        <Spinner />
      </Centered>
    );
  }
  if (payment.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-600">
        {payment.message}
      </p>
    );
  }
  return <PaymentDetail payment={payment.value} />;
}

function PaymentDetail({ payment }: { payment: Payment }) {
  const access = useFinanceAccess();
  const company = useCompanySettings(access.companyId);
  const isDistributorPayment = payment.type === 'distributor';
  const distributor = useDistributor(
    isDistributorPayment ? access.companyId : null,
    payment.partyId,
  );
  const customer = useCustomer(isDistributorPayment ? null : access.companyId, payment.partyId);
  const shares = usePaymentShares(access.companyId, payment.id, access.distributorId);

  const shareRows = useMemo(() => (shares.status === 'ready' ? shares.rows : []), [shares]);
  const numbers = useInvoiceNumbers(
    access.companyId,
    shareRows.map((row) => row.invoiceId),
  );
  const numberOf = (invoiceId: string) =>
    (numbers.status === 'ready' ? numbers.value.get(invoiceId) : undefined) ?? invoiceId;

  const party = isDistributorPayment
    ? distributor.status === 'ready'
      ? {
          name: distributor.distributor.name,
          address: distributor.distributor.address,
          phone: distributor.distributor.phone,
        }
      : null
    : customer.status === 'ready'
      ? {
          name: customer.value.name,
          address: customer.value.address,
          phone: customer.value.phones[0] ?? '',
        }
      : null;
  const partyName = party?.name ?? payment.partyId;

  const applied = shareRows.filter((row) => row.status === 'applied');
  const pending = shareRows.filter((row) => row.status === 'pending');
  const appliedTotal = applied.reduce((total, row) => total + row.amount, 0);
  const settings = company.status === 'ready' ? company.doc : null;
  const receipt: ReceiptAllocation[] = applied.map((row) => ({
    number: numberOf(row.invoiceId),
    amount: row.amount,
  }));
  const input: ReceiptInput = {
    payment,
    company: {
      name: settings?.name ?? '',
      legalName: settings?.settings.legalName ?? '',
      address: settings?.settings.address ?? '',
      phone: settings?.settings.phone ?? '',
      email: settings?.settings.email ?? '',
      vatRegNo: settings?.settings.vatRegNo ?? '',
    },
    party: party ?? { name: partyName, address: '', phone: '' },
    allocations: receipt,
    footer: settings?.settings.invoiceFooter ?? '',
  };
  const effective = payment.status === 'received' || payment.status === 'banked';
  const statementPath = `/balances/statement/${payment.type}/${payment.partyId}`;

  return (
    <>
      <PageHeader
        title={payment.receiptNo || t('payments.receiptPending')}
        description={t('payments.detail.from', { name: partyName })}
        actions={<PaymentStatusBadge status={payment.status} />}
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <ReceiptActions input={input} logoUrl={settings?.settings.logoUrl ?? ''} />
        <PaymentActions payment={payment} allowed={access.canChangeStatus(payment)} />
      </div>

      <div className="grid max-w-5xl gap-6 lg:grid-cols-[2fr_3fr]">
        <Card title={t('payments.detail.details')}>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Fact label={t('payments.col.amount')} value={formatLkr(payment.amount)} />
            <Fact label={t('payments.col.method')} value={t(METHOD_KEYS[payment.method])} />
            <Fact
              label={t('payments.col.date')}
              value={paymentDate(payment) ? formatDate(paymentDate(payment)) : ''}
            />
            <Fact label={t('payments.col.type')} value={t(`payments.type.${payment.type}`)} />
            {payment.method === 'cheque' ? (
              <>
                <Fact label={t('payments.field.chequeNo')} value={payment.chequeNo} />
                <Fact label={t('payments.field.bank')} value={payment.bank} />
                <Fact
                  label={t('payments.field.chequeDate')}
                  value={payment.chequeDate ? formatDate(payment.chequeDate) : ''}
                />
                <div>
                  {payment.postDated && <Badge tone="warning">{t('payments.postDated')}</Badge>}
                </div>
              </>
            ) : (
              <Fact label={t('payments.col.reference')} value={referenceOf(payment)} />
            )}
            {payment.note && <Fact label={t('payments.field.note')} value={payment.note} />}
            {payment.statusReason && (
              <Fact label={t('payments.detail.reason')} value={payment.statusReason} />
            )}
            {payment.status === 'bounced' && payment.bouncedAt !== '' && (
              <Fact label={t('payments.detail.bouncedAt')} value={formatDate(payment.bouncedAt)} />
            )}
            {payment.bounceCharge > 0 && (
              <Fact
                label={t('payments.detail.bounceCharge')}
                value={formatLkr(payment.bounceCharge)}
              />
            )}
            {payment.chequeDepositId !== '' && (
              <div>
                <dt className="text-sm text-neutral-500">{t('payments.detail.deposit')}</dt>
                <dd className="mt-0.5 text-sm">
                  <Link
                    to={`${DEPOSITS_PATH}/${payment.chequeDepositId}`}
                    className="font-medium text-accent-700 hover:underline"
                  >
                    {t('payments.detail.depositLink')}
                  </Link>
                </dd>
              </div>
            )}
            {payment.statusChangedAt && (
              <Fact
                label={t('payments.detail.changedAt')}
                value={formatDateTime(payment.statusChangedAt)}
              />
            )}
          </dl>
          <p className="mt-5 text-sm">
            <Link to={statementPath} className="font-medium text-accent-700 hover:underline">
              {t('payments.detail.statement')}
            </Link>
          </p>
        </Card>

        <Card title={t('payments.detail.allocations')} flush>
          {shares.status === 'loading' ? (
            <Centered>
              <Spinner />
            </Centered>
          ) : shares.status === 'error' ? (
            <p role="alert" className="px-5 py-6 text-sm text-red-600">
              {shares.message}
            </p>
          ) : shareRows.length === 0 ? (
            <EmptyState
              title={t(
                payment.receiptNo ? 'payments.alloc.none.title' : 'payments.alloc.processing.title',
              )}
              description={t(
                payment.receiptNo ? 'payments.alloc.none.body' : 'payments.alloc.processing.body',
              )}
            />
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-5 py-2 text-left font-medium">{t('payments.alloc.bill')}</th>
                  <th className="px-5 py-2 text-left font-medium">{t('payments.col.status')}</th>
                  <th className="px-5 py-2 text-right font-medium">{t('payments.col.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {shareRows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-5 py-2 font-medium">
                      {isDistributorPayment ? (
                        <Link to={`/bills/${row.invoiceId}`} className="hover:underline">
                          {numberOf(row.invoiceId)}
                        </Link>
                      ) : (
                        numberOf(row.invoiceId)
                      )}
                    </td>
                    <td className="px-5 py-2 text-neutral-600">
                      {t(`payments.share.${shareStatus(row.status)}`)}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums">{formatLkr(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
              {effective && (
                <tfoot className="border-t border-neutral-200 text-sm">
                  <tr>
                    <td className="px-5 py-2 text-neutral-500" colSpan={2}>
                      {t('payments.summary.onAccount')}
                    </td>
                    <td className="px-5 py-2 text-right font-medium tabular-nums">
                      {formatLkr(Math.max(0, payment.amount - appliedTotal))}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
          {pending.length > 0 && (
            <p className="border-t border-neutral-100 px-5 py-3 text-sm text-neutral-500">
              {t('payments.alloc.pendingNote')}
            </p>
          )}
        </Card>
      </div>
    </>
  );
}

function shareStatus(status: string): 'applied' | 'pending' | 'reversed' | 'void' {
  return status === 'applied' || status === 'pending' || status === 'reversed' ? status : 'void';
}
