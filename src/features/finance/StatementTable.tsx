import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { MOVEMENT_KEYS, type Statement } from '../../lib/statement';
import { ADJUSTMENT_TYPE_KEYS } from '../../lib/adjustments';

const head = 'px-4 py-2 text-xs font-medium uppercase tracking-wide text-neutral-500';

/** The ledger: opening balance, every movement with its running balance, then the closing balance. */
export function StatementTable({ statement }: { statement: Statement }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b border-neutral-200">
          <tr>
            <th className={`${head} text-left`}>{t('statement.col.date')}</th>
            <th className={`${head} text-left`}>{t('statement.col.type')}</th>
            <th className={`${head} text-left`}>{t('statement.col.number')}</th>
            <th className={`${head} text-left`}>{t('statement.col.details')}</th>
            <th className={`${head} text-right`}>{t('statement.col.debit')}</th>
            <th className={`${head} text-right`}>{t('statement.col.credit')}</th>
            <th className={`${head} text-right`}>{t('statement.col.balance')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          <tr className="bg-neutral-50 font-medium">
            <td className="px-4 py-2" colSpan={6}>
              {t('statement.opening')}
            </td>
            <td className="px-4 py-2 text-right tabular-nums">{formatLkr(statement.opening)}</td>
          </tr>
          {statement.lines.map((line) => (
            <tr key={line.id}>
              <td className="whitespace-nowrap px-4 py-2 text-neutral-600">
                {line.date ? formatDate(line.date) : '—'}
              </td>
              <td className="px-4 py-2">
                {t(MOVEMENT_KEYS[line.kind])}
                {line.adjustmentType && (
                  <span className="ml-1.5 text-xs text-neutral-500">
                    ({t(ADJUSTMENT_TYPE_KEYS[line.adjustmentType])})
                  </span>
                )}
              </td>
              <td className="px-4 py-2 font-medium text-neutral-900">{line.number || '—'}</td>
              <td className="max-w-xs truncate px-4 py-2 text-neutral-600" title={line.text}>
                {line.text || '—'}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{line.debit ? formatLkr(line.debit) : ''}</td>
              <td className="px-4 py-2 text-right tabular-nums">{line.credit ? formatLkr(line.credit) : ''}</td>
              <td className="px-4 py-2 text-right font-medium tabular-nums">{formatLkr(line.balance)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-neutral-200 bg-neutral-50 font-medium">
          <tr>
            <td className="px-4 py-2" colSpan={4}>
              {t('statement.closing')}
            </td>
            <td className="px-4 py-2 text-right tabular-nums">{formatLkr(statement.debits)}</td>
            <td className="px-4 py-2 text-right tabular-nums">{formatLkr(statement.credits)}</td>
            <td className="px-4 py-2 text-right tabular-nums">{formatLkr(statement.closing)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
