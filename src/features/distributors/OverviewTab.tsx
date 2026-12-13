import { useDistributorDocs } from '../../data/useDistributorDocs';
import { useReadySession } from '../../app/session-context';
import { parseBill, parseOrder } from '../../lib/distributorDocs';
import { toLocalMobile, type Distributor } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { ProfileAudience } from '../../lib/profileTabs';
import { Card, StatCard } from '../../ui';
import { formatWhen } from './format';

type DetailProps = { label: string; children: string };

function Detail({ label, children }: DetailProps) {
  return (
    <div>
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-sm text-neutral-900">
        {children || t('distributors.overview.notSet')}
      </dd>
    </div>
  );
}

const LATEST = { max: 1, newestBy: 'createdAt' } as const;
const LATEST_BILL = { ...LATEST, type: 'distributor_sale' } as const;

type OverviewProps = {
  distributor: Distributor;
  /** 'self' adds the read-only terms the company set for this distributor. */
  audience?: ProfileAudience;
};

export function OverviewTab({ distributor, audience = 'staff' }: OverviewProps) {
  const { companyId } = useReadySession();
  const orders = useDistributorDocs(companyId, 'orders', distributor.id, parseOrder, LATEST);
  const bills = useDistributorDocs(companyId, 'invoices', distributor.id, parseBill, LATEST_BILL);

  const { balance, creditLimit } = distributor;
  const hasLimit = creditLimit > 0;
  const over = hasLimit && balance > creditLimit;

  const lastOrder = orders.status === 'ready' ? orders.rows[0] : undefined;
  const lastBill = bills.status === 'ready' ? bills.rows[0] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('distributors.overview.balance')}
          value={formatLkr(balance)}
          hint={t('distributors.overview.balanceHint')}
        />
        <StatCard
          label={t('distributors.overview.creditLimit')}
          value={hasLimit ? formatLkr(creditLimit) : t('distributors.noLimit')}
          hint={
            hasLimit
              ? over
                ? t('distributors.overview.overLimit', { amount: formatLkr(balance - creditLimit) })
                : `${t('distributors.overview.available')}: ${formatLkr(creditLimit - balance)}`
              : undefined
          }
        />
        <StatCard
          label={t('distributors.overview.lastOrder')}
          loading={orders.status === 'loading'}
          value={lastOrder ? lastOrder.number : t('distributors.overview.none')}
          hint={
            lastOrder
              ? `${formatWhen(lastOrder.createdAt)} · ${formatLkr(lastOrder.total)}`
              : undefined
          }
        />
        <StatCard
          label={t('distributors.overview.lastBill')}
          loading={bills.status === 'loading'}
          value={lastBill ? lastBill.number : t('distributors.overview.none')}
          hint={
            lastBill
              ? `${formatWhen(lastBill.createdAt)} · ${formatLkr(lastBill.total)}`
              : undefined
          }
        />
      </div>

      {audience === 'self' && (
        <Card title={t('distributors.terms.title')}>
          <dl className="grid gap-5 sm:grid-cols-3">
            <Detail label={t('distributors.terms.discount')}>
              {t('distributors.terms.discountValue', { percent: distributor.tradeDiscountPercent })}
            </Detail>
            <Detail label={t('distributors.terms.paymentTerms')}>
              {t('distributors.terms.daysValue', { days: distributor.paymentTermsDays })}
            </Detail>
            <Detail label={t('distributors.form.vatNumber')}>{distributor.vatNumber}</Detail>
          </dl>
          <p role="note" className="mt-4 text-sm text-neutral-500">
            {t('distributors.terms.note')}
          </p>
        </Card>
      )}

      <Card title={t('distributors.overview.details')}>
        <dl className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <Detail label={t('distributors.form.ownerName')}>{distributor.ownerName}</Detail>
          <Detail label={t('distributors.form.phone')}>{toLocalMobile(distributor.phone)}</Detail>
          <Detail label={t('distributors.form.smsNumber')}>
            {toLocalMobile(distributor.smsNumber)}
          </Detail>
          {distributor.smsNumberError !== '' && (
            <div role="alert" className="sm:col-span-2 xl:col-span-3">
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {t('distributors.overview.smsError')}
              </p>
            </div>
          )}
          <Detail label={t('distributors.form.email')}>{distributor.email}</Detail>
          <Detail label={t('distributors.form.area')}>{distributor.area}</Detail>
          <Detail label={t('distributors.form.vatNumber')}>{distributor.vatNumber}</Detail>
          <Detail label={t('distributors.form.address')}>{distributor.address}</Detail>
          <Detail label={t('distributors.overview.terms')}>
            {t('distributors.overview.discountValue', {
              percent: distributor.tradeDiscountPercent,
              days: distributor.paymentTermsDays,
            })}
          </Detail>
          <Detail label={t('distributors.overview.notes')}>{distributor.notes}</Detail>
        </dl>
      </Card>
    </div>
  );
}
