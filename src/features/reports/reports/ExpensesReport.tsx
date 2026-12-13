import { loadExpenses } from '../../../data/cashbookReports';
import { vehicleNames } from '../../../data/names';
import {
  groupExpenses,
  isExpenseGroup,
  type ExpenseGroup,
  type ExpenseRow,
} from '../../../lib/cashReports';
import { t, type MessageKey } from '../../../lib/i18n';
import type { ReportColumn } from '../../../lib/reportTable';
import { FormField, Select } from '../../../ui';
import { DistributorFilter } from '../DistributorFilter';
import { ReportPage } from '../ReportPage';
import { distributorOf } from '../shared';
import type { ReportFilters, ReportQuery, ReportResult } from '../types';

const GROUP_KEYS: Record<ExpenseGroup, MessageKey> = {
  category: 'reports.expenses.group.category',
  vehicle: 'reports.expenses.group.vehicle',
  rep: 'reports.expenses.group.rep',
  month: 'reports.expenses.group.month',
};

const DEFAULTS: ReportFilters = { distributorId: '', groupBy: 'category' };

const columns: ReportColumn<ExpenseRow>[] = [
  { id: 'name', header: t('reports.col.group'), kind: 'text', value: (row) => row.name },
  {
    id: 'count',
    header: t('reports.col.expenseCount'),
    kind: 'count',
    value: (row) => row.count,
    total: 'sum',
  },
  {
    id: 'total',
    header: t('reports.col.amount'),
    kind: 'money',
    value: (row) => row.total,
    total: 'sum',
  },
];

async function query(q: ReportQuery<ReportFilters>): Promise<ReportResult<ExpenseRow>> {
  const only = distributorOf(q);
  const groupBy = isExpenseGroup(q.filters.groupBy ?? '')
    ? (q.filters.groupBy as ExpenseGroup)
    : 'category';
  const [loaded, vehicles, reps] = await Promise.all([
    loadExpenses(q.ctx.companyId, only, q.from, q.to),
    vehicleNames(q.ctx.companyId, q.ctx.scope),
    q.ctx.names.reps(),
  ]);
  const rows = groupExpenses(loaded.rows, groupBy, {
    vehicles,
    reps: new Map(reps.map((rep) => [rep.id, rep.name] as const)),
  });
  return loaded.truncated ? { rows, notice: t('reports.cash.truncated') } : { rows };
}

export default function ExpensesReport() {
  return (
    <ReportPage
      id="expenses"
      title={t('reports.expenses.title')}
      description={t('reports.expenses.description')}
      defaultFilters={DEFAULTS}
      filterFields={({ ctx, filters, setFilter }) => (
        <>
          <DistributorFilter
            ctx={ctx}
            value={filters.distributorId ?? ''}
            onChange={(v) => setFilter('distributorId', v)}
          />
          <FormField label={t('reports.expenses.groupBy')}>
            <Select
              value={filters.groupBy ?? 'category'}
              onChange={(event) => setFilter('groupBy', event.target.value)}
              options={(Object.keys(GROUP_KEYS) as ExpenseGroup[]).map((value) => ({
                value,
                label: t(GROUP_KEYS[value]),
              }))}
              className="w-44"
            />
          </FormField>
        </>
      )}
      query={query}
      columns={columns}
      getRowId={(row) => row.id}
    />
  );
}
