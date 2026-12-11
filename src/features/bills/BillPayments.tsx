import type { LiveList } from '../../data/useLive';
import type { PaymentAllocation } from '../../lib/bills';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Spinner } from '../../ui';

function humanize(method: string): string {
  const spaced = method.replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/** The payments applied to this bill (the allocations written by the payment functions). */
export function BillPayments({ state }: { state: LiveList<PaymentAllocation> }) {
  if (state.status === 'loading') {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }
  if (state.status === 'error') {
    return <p className="px-5 py-6 text-sm text-red-600">{state.message}</p>;
  }
  if (state.rows.length === 0) {
    return (
      <p className="px-5 py-8 text-center text-sm text-neutral-500">{t('bills.payments.empty')}</p>
    );
  }
  const rows = [...state.rows].sort(
    (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
  );
  return (
    <table className="w-full text-sm">
      <thead className="border-b border-neutral-200 bg-neutral-50">
        <tr>
          <th className="px-5 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
            {t('bills.payments.date')}
          </th>
          <th className="px-5 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
            {t('bills.payments.method')}
          </th>
          <th className="px-5 py-2.5 text-right text-xs font-medium uppercase tracking-wide text-neutral-500">
            {t('bills.payments.amount')}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="px-5 py-3">{row.createdAt ? formatDateTime(row.createdAt) : '—'}</td>
            <td className="px-5 py-3">
              {humanize(row.method) || '—'}
              {row.reference !== '' && <span className="text-neutral-500"> · {row.reference}</span>}
            </td>
            <td className="px-5 py-3 text-right font-medium tabular-nums">
              {formatLkr(row.amount)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
