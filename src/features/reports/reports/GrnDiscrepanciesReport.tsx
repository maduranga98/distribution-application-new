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
import { distributorNames } from '../../../data/names';
import { endOfDayColombo, formatDate, startOfDayColombo } from '../../../lib/dates';
import { parseGrn, type Grn } from '../../../lib/grn';
import { t } from '../../../lib/i18n';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, distributorLabel, distributorOf } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const MAX_GRNS = 2000;

type Row = { id: string; grn: Grn; distributor: string };

const num = (
  id: string,
  header: string,
  kind: 'count' | 'money',
  pick: (grn: Grn) => number,
): ReportColumn<Row> => ({
  id,
  header,
  kind,
  value: (row) => pick(row.grn),
  total: 'sum',
});

const columns: ReportColumn<Row>[] = [
  {
    id: 'grnNo',
    header: t('reports.col.grn'),
    kind: 'text',
    value: (row) => row.grn.grnNo || row.id,
  },
  {
    id: 'distributor',
    header: t('reports.col.distributor'),
    kind: 'text',
    value: (row) => row.distributor,
  },
  {
    id: 'approved',
    header: t('reports.col.approved'),
    kind: 'text',
    value: (row) => (row.grn.approvedAt ? formatDate(row.grn.approvedAt) : ''),
  },
  num('lines', t('reports.col.shortLines'), 'count', (g) => g.discrepancy.shortLines),
  num('sent', t('reports.col.qtySent'), 'count', (g) => g.discrepancy.qtySent),
  num('received', t('reports.col.qtyReceived'), 'count', (g) => g.discrepancy.qtyReceived),
  num('short', t('reports.col.qtyShort'), 'count', (g) => g.discrepancy.qtyShort),
  num('returned', t('reports.col.qtyReturned'), 'count', (g) => g.discrepancy.qtyReturned),
  num('writtenOff', t('reports.col.qtyWrittenOff'), 'count', (g) => g.discrepancy.qtyWrittenOff),
  num('value', t('reports.col.valueShort'), 'money', (g) => g.discrepancy.valueShort),
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<Row>> {
  const only = distributorOf(q);
  const constraints: QueryConstraint[] = [
    ...(only === null ? [] : [where('distributorId', '==', only)]),
    where('status', '==', 'approved'),
    where('discrepancy.hasDiscrepancy', '==', true),
    where('approvedAt', '>=', startOfDayColombo(q.from)),
    where('approvedAt', '<=', endOfDayColombo(q.to)),
    orderBy('approvedAt', 'desc'),
    limit(MAX_GRNS),
  ];
  const [snapshot, names] = await Promise.all([
    getDocs(fsQuery(collection(db, 'companies', q.ctx.companyId, 'grns'), ...constraints)),
    distributorNames(q.ctx.companyId, q.ctx.scope),
  ]);
  const rows = snapshot.docs.map((doc) => {
    const grn = parseGrn(doc.id, doc.data());
    return {
      id: doc.id,
      grn,
      distributor: distributorLabel(names, grn.distributorId, q.ctx.companyName),
    };
  });
  return {
    rows,
    notice: snapshot.size >= MAX_GRNS ? t('reports.grn.capped', { count: MAX_GRNS }) : undefined,
  };
}

export default function GrnDiscrepanciesReport() {
  return (
    <ReportPage
      id="grn-discrepancies"
      title={t('reports.grn.title')}
      description={t('reports.grn.description')}
      defaultFilters={DEFAULT_FILTERS}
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
