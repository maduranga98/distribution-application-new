import {
  collection,
  getDocs,
  limit,
  orderBy,
  query as fsQuery,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../../../firebase';
import { formatDateTime, endOfDayColombo, startOfDayColombo } from '../../../lib/dates';
import { averageMinutes, fulfilmentOf, type FulfilmentRow } from '../../../lib/fulfilment';
import { t } from '../../../lib/i18n';
import { parseOrder } from '../../../lib/orders';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, distributorOf } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const MAX_ORDERS = 2000;

const columns: ReportColumn<FulfilmentRow>[] = [
  { id: 'orderNo', header: t('reports.col.order'), kind: 'text', value: (row) => row.orderNo },
  {
    id: 'distributor',
    header: t('reports.col.distributor'),
    kind: 'text',
    value: (row) => row.distributorName,
  },
  {
    id: 'placed',
    header: t('reports.col.placed'),
    kind: 'text',
    value: (row) => formatDateTime(row.placedAt),
  },
  {
    id: 'dispatched',
    header: t('reports.col.dispatched'),
    kind: 'text',
    value: (row) => formatDateTime(row.dispatchedAt),
  },
  {
    id: 'time',
    header: t('reports.col.fulfilmentTime'),
    kind: 'duration',
    value: (row) => row.minutes,
    total: averageMinutes,
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<FulfilmentRow>> {
  const only = distributorOf(q);
  const constraints: QueryConstraint[] = [
    ...(only === null ? [] : [where('distributorId', '==', only)]),
    where('status', 'in', ['dispatched', 'grn_approved']),
    where('createdAt', '>=', startOfDayColombo(q.from)),
    where('createdAt', '<=', endOfDayColombo(q.to)),
    orderBy('createdAt', 'desc'),
    limit(MAX_ORDERS),
  ];
  const snapshot = await getDocs(
    fsQuery(collection(db, 'companies', q.ctx.companyId, 'orders'), ...constraints),
  );
  const rows = snapshot.docs.flatMap((doc) => fulfilmentOf(parseOrder(doc.id, doc.data())) ?? []);
  return {
    rows,
    notice:
      snapshot.size >= MAX_ORDERS
        ? t('reports.fulfilment.capped', { count: MAX_ORDERS })
        : undefined,
  };
}

export default function OrderFulfilmentReport() {
  return (
    <ReportPage
      id="order-fulfilment"
      title={t('reports.fulfilment.title')}
      description={t('reports.fulfilment.description')}
      defaultFilters={DEFAULT_FILTERS}
      totalLabel={t('reports.totalAverage')}
      filterFields={({ ctx, filters, setFilter }) => (
        <DistributorFilter
          ctx={ctx}
          value={filters.distributorId ?? ''}
          onChange={(v) => setFilter('distributorId', v)}
        />
      )}
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}
