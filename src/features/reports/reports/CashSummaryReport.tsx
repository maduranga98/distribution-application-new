import { loadCashEntries } from '../../../data/cashbookReports';
import { formatDate } from '../../../lib/dates';
import { cashSummary, type CashSummaryRow } from '../../../lib/cashReports';
import { t } from '../../../lib/i18n';
import type { ReportColumn } from '../../../lib/reportTable';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, distributorOf } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const money = (
  id: string,
  header: string,
  value: (row: CashSummaryRow) => number,
): ReportColumn<CashSummaryRow> => ({ id, header, kind: 'money', value, total: 'sum' });

const columns: ReportColumn<CashSummaryRow>[] = [
  { id: 'date', header: t('reports.col.date'), kind: 'text', value: (row) => formatDate(row.date) },
  money('collections', t('reports.cash.col.collections'), (row) => row.collections),
  money('handovers', t('reports.cash.col.handovers'), (row) => row.handovers),
  money('recoveries', t('reports.cash.col.recoveries'), (row) => row.recoveries),
  money('expenses', t('reports.cash.col.expenses'), (row) => row.expenses),
  money('deposits', t('reports.cash.col.deposits'), (row) => row.deposits),
  money('net', t('reports.cash.col.net'), (row) => row.net),
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<CashSummaryRow>> {
  const loaded = await loadCashEntries(q.ctx.companyId, distributorOf(q), q.from, q.to);
  const rows = cashSummary(loaded.rows);
  return loaded.truncated ? { rows, notice: t('reports.cash.truncated') } : { rows };
}

export default function CashSummaryReport() {
  return (
    <ReportPage
      id="cash-summary"
      title={t('reports.cashSummary.title')}
      description={t('reports.cashSummary.description')}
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
      getRowId={(row) => row.date}
    />
  );
}
