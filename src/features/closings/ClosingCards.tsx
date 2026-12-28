import { Link } from 'react-router-dom';
import { stockRows, type Closing } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { paymentDate, type Payment } from '../../lib/payments';
import { Card, EmptyState } from '../../ui';
import { differenceTone, quantityText, signedLkr, signedQuantity } from './format';
import { productName, type ClosingNames } from './useClosingNames';

const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const NUM = 'px-5 py-2.5 text-right tabular-nums';

/** Whether there is anything to compare: a count was sent, or one was corrected. */
function compares(closing: Closing): boolean {
  return closing.counted || closing.history.length > 0;
}

/** Every product left on the vehicle, against the count when there is one. */
export function StockCard({ closing, names }: { closing: Closing; names: ClosingNames }) {
  const rows = stockRows(closing.expected, closing.declared)
    .map((row) => ({ ...row, name: productName(names, row.productId) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const compare = compares(closing);
  return (
    <Card title={t('closings.section.stock')} flush>
      {rows.length === 0 ? (
        <EmptyState title={t('closings.stock.empty')} className="py-8" />
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-neutral-100">
            <tr>
              <th className={HEAD}>{t('closings.col.product')}</th>
              <th className={`${HEAD} text-right`}>
                {t(compare ? 'closings.col.expected' : 'closings.col.remaining')}
              </th>
              {compare && (
                <>
                  <th className={`${HEAD} text-right`}>{t('closings.col.declared')}</th>
                  <th className={`${HEAD} text-right`}>{t('closings.col.difference')}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <tr key={row.productId}>
                <td className="px-5 py-2.5 font-medium text-neutral-900">{row.name}</td>
                <td className={NUM}>
                  {row.expected === null ? '—' : quantityText(names, row.productId, row.expected)}
                </td>
                {compare && (
                  <>
                    <td className={NUM}>{quantityText(names, row.productId, row.declared)}</td>
                    <td className={`${NUM} ${differenceTone(row.difference)}`}>
                      {row.difference === null
                        ? '—'
                        : signedQuantity(names, row.productId, row.difference)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

type Figures = { label: string; value: string; tone?: string };

function FigureRow({ items }: { items: Figures[] }) {
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-neutral-500">{item.label}</dt>
          <dd
            className={`mt-0.5 text-lg tabular-nums ${item.tone ?? 'font-semibold text-neutral-900'}`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Only what the books say, unless there is a count to set beside it. */
function figures(closing: Closing, all: [Figures, Figures, Figures]): Figures[] {
  return compares(closing) ? all : [{ ...all[0], label: t('closings.col.handOver') }];
}

/** Expected, declared and difference of the cash handed in. */
export function CashCard({ closing }: { closing: Closing }) {
  const diff = closing.differences?.cash ?? null;
  return (
    <Card title={t('closings.section.cash')}>
      <FigureRow
        items={figures(closing, [
          {
            label: t('closings.col.expected'),
            value: closing.expected ? formatLkr(closing.expected.cash) : '—',
          },
          { label: t('closings.col.declared'), value: formatLkr(closing.declared.cash) },
          {
            label: t('closings.col.difference'),
            value: diff === null ? '—' : signedLkr(diff),
            tone: differenceTone(diff),
          },
        ])}
      />
    </Card>
  );
}

type ChequesProps = {
  closing: Closing;
  /** Every cheque in scope; this card keeps the rep's cheques of the closing's day. */
  cheques: readonly Payment[];
  loading: boolean;
  error?: string;
};

/** Expected, declared and difference of the cheques, with the cheques themselves. */
export function ChequesCard({ closing, cheques, loading, error }: ChequesProps) {
  const diff = closing.differences?.cheques ?? null;
  const taken = cheques.filter(
    (payment) =>
      payment.receivedBy === closing.repId &&
      payment.status === 'received' &&
      paymentDate(payment) === closing.date,
  );
  return (
    <Card title={t('closings.section.cheques')}>
      <div className="flex flex-col gap-5">
        <FigureRow
          items={figures(closing, [
            {
              label: t('closings.col.expected'),
              value: closing.expected
                ? `${formatLkr(closing.expected.cheques)} · ${t('closings.cheques.count', { count: closing.expected.chequeCount })}`
                : '—',
            },
            {
              label: t('closings.col.declared'),
              value: `${formatLkr(closing.declared.cheques)} · ${t('closings.cheques.count', { count: closing.declared.chequeCount })}`,
            },
            {
              label: t('closings.col.difference'),
              value: diff === null ? '—' : signedLkr(diff),
              tone: differenceTone(diff),
            },
          ])}
        />
        <div>
          <h3 className="text-sm font-medium text-neutral-900">
            {t('closings.cheques.listTitle')}
          </h3>
          {error ? (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          ) : loading ? (
            <div className="mt-2 h-10 animate-pulse rounded bg-neutral-100" aria-hidden="true" />
          ) : taken.length === 0 ? (
            <p className="mt-2 text-sm text-neutral-500">{t('closings.cheques.empty')}</p>
          ) : (
            <table className="mt-2 w-full text-sm">
              <thead className="border-b border-neutral-100">
                <tr>
                  <th className="py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
                    {t('closings.cheques.col.number')}
                  </th>
                  <th className="py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
                    {t('closings.cheques.col.bank')}
                  </th>
                  <th className="py-2 text-right text-xs font-medium uppercase tracking-wide text-neutral-500">
                    {t('closings.cheques.col.amount')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {taken.map((payment) => (
                  <tr key={payment.id}>
                    <td className="py-2">
                      <Link
                        to={`/payments/${payment.id}`}
                        className="font-medium text-neutral-900 hover:underline"
                      >
                        {payment.chequeNo || '—'}
                      </Link>
                    </td>
                    <td className="py-2 text-neutral-700">{payment.bank || '—'}</td>
                    <td className="py-2 text-right tabular-nums">{formatLkr(payment.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Card>
  );
}
