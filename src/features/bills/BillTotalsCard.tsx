import { billTotalRows } from '../../lib/billPrint';
import type { Bill } from '../../lib/bills';

/** The totals breakdown of a bill, with the trade discount and VAT at the bill's own rate. */
export function BillTotalsCard({ bill }: { bill: Bill }) {
  return (
    <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-10 gap-y-2 text-sm">
      {billTotalRows(bill).map((row) => (
        <div key={row.label} className="col-span-2 grid grid-cols-subgrid">
          <dt className={row.strong ? 'font-semibold text-neutral-900' : 'text-neutral-500'}>
            {row.label}
          </dt>
          <dd
            className={`text-right tabular-nums ${row.strong ? 'font-semibold text-neutral-900' : 'text-neutral-900'}`}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
