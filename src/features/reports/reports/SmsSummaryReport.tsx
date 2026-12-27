import { distributorNames } from '../../../data/names';
import { t } from '../../../lib/i18n';
import { counter } from '../../../lib/stats';
import type { ReportColumn } from '../../../lib/reportTable';
import { ReportPage } from '../ReportPage';
import { DEFAULT_FILTERS, loadDays, mapEntries, type MapRow } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const count = (id: string, header: string, key: string): ReportColumn<MapRow> => ({
  id,
  header,
  kind: 'count',
  value: (row) => counter(row.c, key),
  total: 'sum',
});

const columns: ReportColumn<MapRow>[] = [
  { id: 'name', header: t('reports.col.distributor'), kind: 'text', value: (row) => row.name },
  count('messages', t('reports.col.messages'), 'smsMessages'),
  count('parts', t('reports.col.parts'), 'smsParts'),
  count('sent', t('reports.col.sent'), 'smsSent'),
  count('delivered', t('reports.col.delivered'), 'smsDelivered'),
  count('failed', t('reports.col.failed'), 'smsFailed'),
  {
    id: 'cost',
    header: t('reports.col.cost'),
    kind: 'money',
    value: (row) => counter(row.c, 'smsCost'),
    total: 'sum',
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<MapRow>> {
  const [days, names] = await Promise.all([loadDays(q), distributorNames(q.ctx.companyId, q.ctx.scope)]);
  const rows = mapEntries(days, 'byDistributor', ['smsMessages', 'smsSent', 'smsFailed']).map(
    ([id, c]) => ({
      id,
      // Messages with no distributor (tests) are kept under an empty id.
      name: id === '' ? t('reports.sms.unassigned') : (names.get(id) ?? id),
      detail: '',
      c,
    }),
  );
  return { rows };
}

export default function SmsSummaryReport() {
  return (
    <ReportPage
      id="sms-summary"
      title={t('reports.sms.title')}
      description={t('reports.sms.description')}
      defaultFilters={DEFAULT_FILTERS}
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}
