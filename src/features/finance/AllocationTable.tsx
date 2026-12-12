import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import type { OpenBill } from '../../lib/payments';
import { Checkbox, MoneyInput } from '../../ui';

type Props = {
  bills: readonly OpenBill[];
  /** What each bill is paid with (cents), by bill id. */
  amounts: ReadonlyMap<string, number>;
  /** Manual mode: rows can be picked and their amounts typed. */
  editable: boolean;
  onToggle: (bill: OpenBill, picked: boolean) => void;
  onAmount: (bill: OpenBill, amount: number | null) => void;
};

const head = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';

/** The distributor's unpaid bills, oldest first, with what the payment settles on each. */
export function AllocationTable({ bills, amounts, editable, onToggle, onAmount }: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-neutral-200">
          <tr>
            {editable && <th className={`${head} w-10`} aria-label={t('payments.alloc.pick')} />}
            <th className={head}>{t('payments.alloc.bill')}</th>
            <th className={head}>{t('payments.alloc.date')}</th>
            <th className={head}>{t('payments.alloc.due')}</th>
            <th className={`${head} text-right`}>{t('payments.alloc.owed')}</th>
            <th className={`${head} text-right`}>{t('payments.alloc.pay')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {bills.map((bill) => {
            const amount = amounts.get(bill.id) ?? 0;
            const picked = amounts.has(bill.id);
            return (
              <tr key={bill.id} className={picked ? 'bg-accent-50/40' : undefined}>
                {editable && (
                  <td className="px-3 py-2">
                    <Checkbox
                      label=""
                      aria-label={t('payments.alloc.pickBill', { number: bill.number })}
                      checked={picked}
                      onChange={(event) => onToggle(bill, event.target.checked)}
                    />
                  </td>
                )}
                <td className="px-3 py-2 font-medium text-neutral-900">{bill.number}</td>
                <td className="px-3 py-2 text-neutral-600">{bill.date ? formatDate(bill.date) : '—'}</td>
                <td className="px-3 py-2 text-neutral-600">
                  {bill.dueDate ? formatDate(bill.dueDate) : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatLkr(bill.due)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {editable && picked ? (
                    <MoneyInput
                      aria-label={t('payments.alloc.amountFor', { number: bill.number })}
                      value={amount > 0 ? amount : null}
                      onChange={(cents) => onAmount(bill, cents)}
                      className="ml-auto w-36 text-right"
                    />
                  ) : amount > 0 ? (
                    formatLkr(amount)
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
