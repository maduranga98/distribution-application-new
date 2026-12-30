import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useCachedLoad } from '../../data/useCachedLoad';
import { downloadCsv } from '../../lib/csv';
import { formatDate, formatDateTime, startOfMonth, todayColombo } from '../../lib/dates';
import { monthBounds } from '../../lib/monthlySales';
import { t } from '../../lib/i18n';
import {
  rememberLast,
  removeFilter,
  readStore,
  saveFilter,
  storageKey,
  writeStore,
  type SavedFilter,
} from '../../lib/savedFilters';
import {
  formatCell,
  isNumeric,
  reportCsv,
  reportFileName,
  totalCells,
  type ReportColumn,
} from '../../lib/reportTable';
import {
  Button,
  Card,
  DataTable,
  DateRange,
  EmptyState,
  MonthPicker,
  PageHeader,
  TableSkeleton,
  type DateRangeValue,
} from '../../ui';
import { SavedFilters } from './SavedFilters';
import type { ReportContext, ReportFilters, ReportQuery, ReportResult } from './types';
import { useReportContext } from './useReportContext';

type FilterFieldsProps<F extends ReportFilters> = {
  ctx: ReportContext;
  filters: F;
  setFilter: (key: keyof F & string, value: string) => void;
};

type ReportPageProps<F extends ReportFilters, Row> = {
  /** Stable id: names the file, the cache entries and the saved filters. */
  id: string;
  title: string;
  description: string;
  /** False for a report that is as of today and has no date range. */
  dateRange?: boolean;
  /**
   * 'month' replaces the free date range with a month picker; the query then
   * always gets the first and last day of that month. Default 'range'.
   */
  period?: 'range' | 'month';
  /** Draws a column's cell itself (a progress bar, a link). CSV and PDF still use `value`. */
  cellRenderers?: Record<string, (row: Row) => ReactNode>;
  defaultFilters: F;
  /** The report's own filter controls, shown beside the date range. */
  filterFields?: (props: FilterFieldsProps<F>) => ReactNode;
  /** Must be a stable function (declared at module level). */
  query: (q: ReportQuery<F>) => Promise<ReportResult<Row>>;
  columns: readonly ReportColumn<Row>[];
  getRowId: (row: Row) => string;
  /** The label of the totals row. */
  totalLabel?: string;
  /** Lines naming the filters in force, for the PDF. */
  describeFilters?: (filters: F, ctx: ReportContext) => string[];
};

function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The report framework. A report is a query, its columns and (optionally) its
 * own filters; this page adds the date range, saved filters, the last result
 * cached, a skeleton while loading, search, sort, column choice, totals, and
 * CSV and PDF export of the whole result.
 */
export function ReportPage<F extends ReportFilters, Row>({
  id,
  title,
  description,
  dateRange = true,
  period = 'range',
  cellRenderers,
  defaultFilters,
  filterFields,
  query,
  columns,
  getRowId,
  totalLabel,
  describeFilters,
}: ReportPageProps<F, Row>) {
  const ctx = useReportContext();
  if (!ctx) {
    return (
      <EmptyState title={t('overview.noScope.title')} description={t('overview.noScope.body')} />
    );
  }
  return (
    <ReportBody
      ctx={ctx}
      id={id}
      title={title}
      description={description}
      dateRange={dateRange}
      period={period}
      cellRenderers={cellRenderers}
      defaultFilters={defaultFilters}
      filterFields={filterFields}
      query={query}
      columns={columns}
      getRowId={getRowId}
      totalLabel={totalLabel ?? t('reports.total')}
      describeFilters={describeFilters}
    />
  );
}

type ReportBodyProps<F extends ReportFilters, Row> = Required<
  Pick<
    ReportPageProps<F, Row>,
    | 'id'
    | 'title'
    | 'description'
    | 'dateRange'
    | 'period'
    | 'defaultFilters'
    | 'query'
    | 'columns'
    | 'getRowId'
    | 'totalLabel'
  >
> &
  Pick<ReportPageProps<F, Row>, 'filterFields' | 'describeFilters' | 'cellRenderers'> & {
    ctx: ReportContext;
  };

function ReportBody<F extends ReportFilters, Row>({
  ctx,
  id,
  title,
  description,
  dateRange,
  period,
  cellRenderers,
  defaultFilters,
  filterFields,
  query,
  columns,
  getRowId,
  totalLabel,
  describeFilters,
}: ReportBodyProps<F, Row>) {
  const { companyId } = useReadySession();
  const today = todayColombo();
  const storage = useMemo(() => localStorageOrNull(), []);
  const key = storageKey(companyId, id);
  const [store, setStore] = useState(() => readStore(storage, key, defaultFilters));
  const [filters, setFilters] = useState<F>(() => (store.last ?? defaultFilters) as F);
  const [range, setRange] = useState<DateRangeValue>({ from: startOfMonth(today), to: today });
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  // An open end of the range falls back to this month, so a query is always bounded.
  const byMonth = dateRange && period === 'month';
  const from = byMonth
    ? monthBounds(month).from
    : dateRange
      ? range.from || startOfMonth(today)
      : '';
  const to = byMonth ? monthBounds(month).to : dateRange ? range.to || today : '';

  const persist = (next: typeof store) => {
    setStore(next);
    writeStore(storage, key, next);
  };
  const changeFilters = (next: F) => {
    setFilters(next);
    persist(rememberLast(store, next));
  };
  const setFilter = (name: keyof F & string, value: string) =>
    changeFilters({ ...filters, [name]: value });

  const load = useCallback(
    () => query({ ctx, from, to, filters }),
    [query, ctx, from, to, filters],
  );
  const cacheKey = `report/${companyId}/${id}/${ctx.role}/${from}/${to}/${JSON.stringify(filters)}`;
  const result = useCachedLoad(cacheKey, load, 60_000);

  const tableColumns = useMemo<ColumnDef<Row>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: column.header,
        accessorFn: (row) => column.value(row),
        cell: ({ row }) =>
          cellRenderers?.[column.id]?.(row.original) ??
          formatCell(column.kind, column.value(row.original)),
        meta: isNumeric(column.kind) ? { align: 'right' as const } : undefined,
      })),
    [columns, cellRenderers],
  );

  const rows = result.state.status === 'ready' ? result.state.value.rows : [];
  const notice = result.state.status === 'ready' ? result.state.value.notice : undefined;

  const periodText = dateRange ? `${formatDate(from)} – ${formatDate(to)}` : '';
  const exportCsv = () => {
    downloadCsv(reportFileName(id, from, to, 'csv'), reportCsv(columns, rows, totalLabel));
  };
  const exportPdf = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const { saveReportPdf } = await import('../../lib/reportPdf');
      saveReportPdf(
        {
          title,
          companyName: ctx.companyName,
          period: periodText,
          filterLines: describeFilters?.(filters, ctx) ?? [],
          columns,
          rows,
          totalLabel,
          generatedAt: new Date(),
        },
        reportFileName(id, from, to, 'pdf'),
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  const applySaved = (saved: SavedFilter) => changeFilters(saved.filters as F);
  const hasTotals = columns.some((column) => column.total !== undefined);

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            <Button variant="secondary" onClick={result.reload} loading={result.refreshing}>
              {t('reports.refresh')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void exportPdf()}
              loading={exporting}
              disabled={result.state.status !== 'ready' || rows.length === 0}
            >
              {t('reports.exportPdf')}
            </Button>
          </>
        }
      />
      <Card className="mb-4">
        <div className="filter-bar flex flex-wrap items-end gap-3">
          {byMonth ? (
            <MonthPicker value={month} onChange={setMonth} max={today.slice(0, 7)} />
          ) : (
            dateRange && <DateRange value={range} onChange={setRange} />
          )}
          {filterFields?.({ ctx, filters, setFilter })}
          <SavedFilters
            saved={store.saved}
            onApply={applySaved}
            onSave={(name) => persist(saveFilter(store, name, filters))}
            onRemove={(name) => persist(removeFilter(store, name))}
          />
        </div>
      </Card>
      {notice && (
        <p role="status" className="mb-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {notice}
        </p>
      )}
      {exportError && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
          {t('reports.exportFailed')}
        </p>
      )}
      {result.state.status === 'loading' ? (
        <TableSkeleton columns={columns.length} label={t('common.loading')} />
      ) : (
        <>
          <DataTable<Row>
            columns={tableColumns}
            data={rows}
            error={result.state.status === 'error' ? result.state.message : undefined}
            getRowId={getRowId}
            emptyTitle={t('reports.empty.title')}
            emptyDescription={t('reports.empty.body')}
            pageSize={50}
            onExport={exportCsv}
            summary={
              hasTotals
                ? (visible) => (
                    <tr>
                      {totalCells(columns, visible, totalLabel).map((cell, index) => (
                        <td
                          key={columns[index]?.id ?? index}
                          data-label={index > 0 && cell ? columns[index]?.header : undefined}
                          className={`px-4 py-3 ${
                            columns[index] && isNumeric(columns[index].kind)
                              ? 'text-right tabular-nums'
                              : ''
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  )
                : undefined
            }
          />
          {result.updatedAt !== null && (
            <p className="mt-2 text-xs text-neutral-500">
              {result.refreshing
                ? t('reports.updating')
                : t('reports.updated', { when: formatDateTime(new Date(result.updatedAt)) })}
            </p>
          )}
        </>
      )}
    </>
  );
}
