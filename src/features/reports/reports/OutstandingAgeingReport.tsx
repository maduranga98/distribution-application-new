import { collection, getDocs, limit, orderBy, query as fsQuery, where } from 'firebase/firestore';
import { db } from '../../../firebase';
import { distributorNames } from '../../../data/names';
import {
  ageParties,
  AGEING_BUCKETS,
  type AgeingBucket,
  type AgeingRow,
  type OpenItem,
} from '../../../lib/ageing';
import { parseBill } from '../../../lib/bills';
import { todayColombo } from '../../../lib/dates';
import { t, type MessageKey } from '../../../lib/i18n';
import { isRecord, readInt, readText } from '../../../lib/readers';
import type { ReportColumn } from '../../../lib/reportTable';
import { ReportPage } from '../ReportPage';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

/** Most open documents read; more shows a notice. */
const MAX_OPEN = 2000;

const BUCKET_KEYS: Record<AgeingBucket, MessageKey> = {
  current: 'reports.ageing.current',
  d1to30: 'reports.ageing.d1to30',
  d31to60: 'reports.ageing.d31to60',
  d61to90: 'reports.ageing.d61to90',
  over90: 'reports.ageing.over90',
};

const columns: ReportColumn<AgeingRow>[] = [
  { id: 'party', header: t('reports.col.party'), kind: 'text', value: (row) => row.partyName },
  {
    id: 'items',
    header: t('reports.col.openBills'),
    kind: 'count',
    value: (row) => row.items,
    total: 'sum',
  },
  ...AGEING_BUCKETS.map((bucket): ReportColumn<AgeingRow> => ({
    id: bucket,
    header: t(BUCKET_KEYS[bucket]),
    kind: 'money',
    value: (row) => row.buckets[bucket],
    total: 'sum',
  })),
  {
    id: 'total',
    header: t('reports.col.outstanding'),
    kind: 'money',
    value: (row) => row.total,
    total: 'sum',
  },
  {
    id: 'oldest',
    header: t('reports.col.oldestDays'),
    kind: 'count',
    value: (row) => row.oldestDays,
  },
];

/** Distributors' open company bills (staff, principal mode). */
async function loadBills(
  q: ReportQuery<ReportFilters>,
): Promise<{ items: OpenItem[]; capped: boolean }> {
  const [snapshot, names] = await Promise.all([
    getDocs(
      fsQuery(
        collection(db, 'companies', q.ctx.companyId, 'invoices'),
        where('type', '==', 'distributor_sale'),
        where('status', 'in', ['issued', 'part_paid']),
        orderBy('dueDate', 'asc'),
        limit(MAX_OPEN),
      ),
    ),
    distributorNames(q.ctx.companyId, q.ctx.scope),
  ]);
  const items = snapshot.docs.map((doc) => {
    const bill = parseBill(doc.id, doc.data());
    return {
      partyId: bill.distributorId,
      partyName: names.get(bill.distributorId) ?? (bill.distributorName || bill.distributorId),
      dueDate: bill.dueDate,
      due: bill.totals.total - bill.paidAmount,
    };
  });
  return { items, capped: snapshot.size >= MAX_OPEN };
}

/** Shops' open invoices (a distributor, or a direct-mode company). */
async function loadShopInvoices(
  q: ReportQuery<ReportFilters>,
): Promise<{ items: OpenItem[]; capped: boolean }> {
  const own =
    q.ctx.scope.kind === 'distributor'
      ? [where('distributorId', '==', q.ctx.scope.distributorId)]
      : [];
  const snapshot = await getDocs(
    fsQuery(
      collection(db, 'companies', q.ctx.companyId, 'invoices'),
      ...own,
      where('type', '==', 'sale'),
      where('balanceDue', '>', 0),
      orderBy('balanceDue', 'desc'),
      limit(MAX_OPEN),
    ),
  );
  const items = snapshot.docs.map((doc) => {
    const data: Record<string, unknown> = isRecord(doc.data()) ? doc.data() : {};
    const customerId = readText(data, 'customerId');
    return {
      partyId: customerId || doc.id,
      partyName: readText(data, 'customerName') || customerId || doc.id,
      dueDate: readText(data, 'dueDate') || readText(data, 'issueDate'),
      due: readInt(data, 'balanceDue'),
    };
  });
  return { items, capped: snapshot.size >= MAX_OPEN };
}

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<AgeingRow>> {
  const companyBills = q.ctx.isStaff && q.ctx.mode === 'principal';
  const { items, capped } = await (companyBills ? loadBills(q) : loadShopInvoices(q));
  return {
    rows: ageParties(items, todayColombo()),
    notice: capped ? t('reports.ageing.capped', { count: MAX_OPEN }) : undefined,
  };
}

export default function OutstandingAgeingReport() {
  return (
    <ReportPage
      id="outstanding-ageing"
      title={t('reports.ageing.title')}
      description={t('reports.ageing.description')}
      dateRange={false}
      defaultFilters={{}}
      query={query}
      columns={columns}
      getRowId={(row) => row.partyId}
    />
  );
}
