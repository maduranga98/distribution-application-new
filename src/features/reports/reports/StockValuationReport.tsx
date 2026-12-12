import {
  collection,
  getDocs,
  limit,
  orderBy,
  query as fsQuery,
  startAfter,
  Timestamp,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '../../../firebase';
import { endOfDayColombo, formatDate, todayColombo } from '../../../lib/dates';
import { t } from '../../../lib/i18n';
import { parseProduct } from '../../../lib/products';
import { isRecord, readInt, readText } from '../../../lib/readers';
import type { ReportColumn } from '../../../lib/reportTable';
import {
  groupByCategory,
  quantitiesAt,
  valuationRows,
  type ValuationMovement,
} from '../../../lib/stockValuation';
import { FormField, Input, Select } from '../../../ui';
import { ReportPage } from '../ReportPage';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';
import { useReportContext } from '../useReportContext';

/** Movements are read in pages; the report stops (and says so) at this many. */
const PAGE = 2000;
export const MAX_VALUATION_MOVEMENTS = 60_000;

type Row = {
  id: string;
  category: string;
  code: string;
  product: string;
  qty: number;
  cost: number;
  value: number;
};

type Filters = { asOf: string; groupBy: string };

const base: ReportColumn<Row>[] = [
  { id: 'category', header: t('reports.col.category'), kind: 'text', value: (r) => r.category },
  { id: 'code', header: t('reports.col.code'), kind: 'text', value: (r) => r.code },
  { id: 'product', header: t('reports.col.product'), kind: 'text', value: (r) => r.product },
  {
    id: 'qty',
    header: t('reports.col.onHand'),
    kind: 'count',
    value: (r) => r.qty,
    total: 'sum',
  },
];
/** Cost and value are shown to the company's staff only. */
const STAFF_COLUMNS: ReportColumn<Row>[] = [
  ...base,
  { id: 'cost', header: t('reports.col.cost'), kind: 'money', value: (r) => r.cost },
  {
    id: 'value',
    header: t('reports.col.valueAtCost'),
    kind: 'money',
    value: (r) => r.value,
    total: 'sum',
  },
];

function parseMovement(doc: QueryDocumentSnapshot): ValuationMovement {
  const data = isRecord(doc.data()) ? doc.data() : {};
  const from = readText(data, 'fromLocation');
  const to = readText(data, 'toLocation');
  return {
    id: doc.id,
    productId: readText(data, 'productId'),
    qty: readInt(data, 'qty'),
    fromLocation: from === '' ? null : from,
    toLocation: to === '' ? null : to,
  };
}

async function readMovements(
  companyId: string,
  distributorId: string | null,
  end: Date,
): Promise<{ movements: ValuationMovement[]; capped: boolean }> {
  const movements: ValuationMovement[] = [];
  const constraints: QueryConstraint[] = [];
  if (distributorId) constraints.push(where('distributorId', '==', distributorId));
  constraints.push(where('createdAt', '<=', Timestamp.fromDate(end)), orderBy('createdAt', 'desc'));
  let last: QueryDocumentSnapshot | null = null;
  while (movements.length < MAX_VALUATION_MOVEMENTS) {
    const page: QuerySnapshot = await getDocs(
      fsQuery(
        collection(db, 'companies', companyId, 'stockMovements'),
        ...constraints,
        ...(last ? [startAfter(last)] : []),
        limit(PAGE),
      ),
    );
    movements.push(...page.docs.map(parseMovement));
    last = page.docs[page.docs.length - 1] ?? null;
    if (page.size < PAGE) return { movements, capped: false };
  }
  return { movements, capped: true };
}

async function query(q: ReportQuery<Filters>): Promise<ReportResult<Row>> {
  const asOf = q.filters.asOf || todayColombo();
  const distributorId = q.ctx.scope.kind === 'distributor' ? q.ctx.scope.distributorId : null;
  const companyRef = (name: string) => collection(db, 'companies', q.ctx.companyId, name);

  const [{ movements, capped }, errors, productDocs, categoryDocs] = await Promise.all([
    readMovements(q.ctx.companyId, distributorId, endOfDayColombo(asOf)),
    getDocs(
      distributorId
        ? fsQuery(companyRef('stockErrors'), where('distributorId', '==', distributorId))
        : companyRef('stockErrors'),
    ),
    getDocs(companyRef('products')),
    getDocs(companyRef('categories')),
  ]);

  const rejected = new Set(errors.docs.map((doc) => doc.id));
  const products = productDocs.docs.map((doc) => parseProduct(doc.id, doc.data()));
  const categories = new Map(
    categoryDocs.docs.map((doc) => [doc.id, readText(doc.data(), 'name')] as const),
  );
  const scope = distributorId
    ? ({ kind: 'distributor', distributorId } as const)
    : ({ kind: 'company' } as const);
  const quantities = quantitiesAt(movements, scope, rejected);
  const rows = valuationRows(
    quantities,
    products,
    categories,
    t('reports.stockValuation.noCategory'),
  );

  const result: Row[] =
    q.filters.groupBy === 'category'
      ? groupByCategory(rows).map((group) => ({
          id: group.id,
          category: group.categoryName,
          code: '',
          product: t('reports.stockValuation.productsIn', { count: group.products }),
          qty: group.qty,
          cost: 0,
          value: group.value,
        }))
      : rows.map((row) => ({
          id: row.id,
          category: row.categoryName,
          code: row.code,
          product: row.name,
          qty: row.qty,
          cost: row.cost,
          value: row.value,
        }));

  return {
    rows: result,
    notice: capped
      ? t('reports.stockValuation.capped', { count: MAX_VALUATION_MOVEMENTS })
      : t('reports.stockValuation.costNote'),
  };
}

export default function StockValuationReport() {
  const ctx = useReportContext();
  const columns = ctx?.isStaff ? STAFF_COLUMNS : base;
  return (
    <ReportPage<Filters, Row>
      id="stock-valuation"
      title={t('reports.stockValuation.title')}
      description={t('reports.stockValuation.description')}
      dateRange={false}
      defaultFilters={{ asOf: todayColombo(), groupBy: 'product' }}
      filterFields={({ filters, setFilter }) => (
        <>
          <FormField label={t('reports.stockValuation.asOf')}>
            <Input
              type="date"
              max={todayColombo()}
              value={filters.asOf}
              onChange={(event) => setFilter('asOf', event.target.value)}
              className="w-44"
            />
          </FormField>
          <FormField label={t('reports.stockValuation.groupBy')}>
            <Select
              value={filters.groupBy}
              onChange={(event) => setFilter('groupBy', event.target.value)}
              options={[
                { value: 'product', label: t('reports.stockValuation.byProduct') },
                { value: 'category', label: t('reports.stockValuation.byCategory') },
              ]}
              className="w-44"
            />
          </FormField>
        </>
      )}
      describeFilters={(filters) => [
        `${t('reports.stockValuation.asOf')}: ${formatDate(endOfDayColombo(filters.asOf || todayColombo()))}`,
      ]}
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}

export type { ReportFilters };
