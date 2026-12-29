import {
  collection,
  getDocs,
  limit,
  query as fsQuery,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../../../firebase';
import { distributorNames, storeNames } from '../../../data/names';
import { SELF_DISTRIBUTOR_ID } from '../../../data/constants';
import { t } from '../../../lib/i18n';
import { parseStockBalance } from '../../../lib/productHistory';
import type { ReportColumn } from '../../../lib/reportTable';
import { FormField, Select } from '../../../ui';
import { ReportPage } from '../ReportPage';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

/** Most balances read; more shows a notice. */
const MAX_BALANCES = 5000;

type Row = { id: string; code: string; product: string; place: string; kind: string; qty: number };

const columns: ReportColumn<Row>[] = [
  { id: 'code', header: t('reports.col.code'), kind: 'text', value: (row) => row.code },
  { id: 'product', header: t('reports.col.product'), kind: 'text', value: (row) => row.product },
  { id: 'place', header: t('reports.col.location'), kind: 'text', value: (row) => row.place },
  { id: 'kind', header: t('reports.col.locationType'), kind: 'text', value: (row) => row.kind },
  {
    id: 'qty',
    header: t('reports.col.onHand'),
    kind: 'count',
    value: (row) => row.qty,
    total: 'sum',
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<Row>> {
  // Company staff never see their own and distributors' stock added together.
  const split = q.ctx.isStaff && q.ctx.mode === 'principal';
  const type = q.filters.locationType || (split ? 'store' : '');
  const constraints: QueryConstraint[] = [];
  if (q.ctx.scope.kind === 'distributor')
    constraints.push(where('distributorId', '==', q.ctx.scope.distributorId));
  constraints.push(
    type === ''
      ? where('locationType', 'in', ['store', 'distributor'])
      : where('locationType', '==', type),
  );
  const snapshot = await getDocs(
    fsQuery(
      collection(db, 'companies', q.ctx.companyId, 'stockBalances'),
      ...constraints,
      limit(MAX_BALANCES),
    ),
  );
  const balances = snapshot.docs
    .map((doc) => parseStockBalance(doc.id, doc.data()))
    .filter((b) => b.qty !== 0);
  const [products, stores, distributors] = await Promise.all([
    q.ctx.names.products(balances.map((b) => b.productId)),
    balances.some((b) => b.locationType === 'store') ? storeNames(q.ctx.companyId) : null,
    balances.some((b) => b.locationType === 'distributor')
      ? distributorNames(q.ctx.companyId, q.ctx.scope)
      : null,
  ]);
  const rows = balances
    .map((b) => {
      const place =
        b.locationType === 'store' ? stores?.get(b.locationId) : distributors?.get(b.locationId);
      return {
        id: b.id,
        code: products.get(b.productId)?.code ?? '',
        product: products.get(b.productId)?.name ?? b.productId,
        place: place ?? (b.locationId === SELF_DISTRIBUTOR_ID ? q.ctx.companyName : b.locationId),
        kind:
          b.locationType === 'store'
            ? t('reports.locationType.store')
            : t('reports.locationType.distributor'),
        qty: b.qty,
      };
    })
    .sort((a, b) => a.product.localeCompare(b.product) || a.place.localeCompare(b.place));
  return {
    rows,
    notice:
      snapshot.size >= MAX_BALANCES
        ? t('reports.stock.capped', { count: MAX_BALANCES })
        : undefined,
  };
}

export default function StockOnHandReport() {
  return (
    <ReportPage
      id="stock-on-hand"
      title={t('reports.stockOnHand.title')}
      description={t('reports.stockOnHand.description')}
      dateRange={false}
      defaultFilters={{ locationType: '' }}
      filterFields={({ ctx, filters, setFilter }) =>
        ctx.isStaff && ctx.mode === 'principal' ? (
          <FormField label={t('reports.col.locationType')}>
            <Select
              value={filters.locationType || 'store'}
              onChange={(event) => setFilter('locationType', event.target.value)}
              options={[
                { value: 'store', label: t('reports.locationType.company') },
                { value: 'distributor', label: t('reports.locationType.distributor') },
              ]}
              className="w-52"
            />
          </FormField>
        ) : null
      }
      describeFilters={(filters) =>
        filters.locationType
          ? [
              `${t('reports.col.locationType')}: ${t(`reports.locationType.${filters.locationType === 'store' ? 'store' : 'distributor'}`)}`,
            ]
          : []
      }
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}
