import { useMemo, useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { toCsv, downloadCsv, type CsvCell } from '../lib/csv';
import { todayColombo } from '../lib/dates';
import { t } from '../lib/i18n';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { Popover } from './Popover';
import { Select } from './Select';
import { Spinner } from './Spinner';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ColumnsIcon,
  DownloadIcon,
  SearchIcon,
  SortIcon,
} from './icons';

const PAGE_SIZES = [10, 20, 50, 100];

type DataTableProps<T> = {
  /** Column definitions. Use `header` strings so search, visibility and CSV can name them. */
  columns: ColumnDef<T>[];
  data: readonly T[];
  loading?: boolean;
  error?: string;
  /** Shown when `data` is empty. */
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  pageSize?: number;
  /** Base name for the CSV download; the Colombo date is appended. */
  exportFileName?: string;
  getRowId?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Extra controls (filters, date range) shown beside the search box. */
  toolbar?: ReactNode;
  /**
   * Adds a checkbox column. Needs `getRowId`. The header checkbox selects or
   * clears every row that matches the current search, on all pages.
   */
  selection?: {
    selectedIds: ReadonlySet<string>;
    onChange: (ids: Set<string>) => void;
  };
  /**
   * Replaces the built-in page controls, for lists paged by the server. The
   * table then shows every row it is given (search and sort stay local).
   */
  footer?: ReactNode;
  /** Replaces the built-in CSV export (for example, to export every page). */
  onExport?: () => void;
  exporting?: boolean;
  /**
   * Rows for a `<tfoot>`, such as totals. Called with the rows that match the
   * current search (every page), so the totals follow what the table shows.
   */
  summary?: (rows: T[]) => ReactNode;
};

/** Cells stay on one line; only long text (names, notes) is allowed to wrap. */
function cellFlow(value: unknown): string {
  return typeof value === 'string' && value.length > 32 ? 'min-w-56' : 'whitespace-nowrap';
}

/** The row's action buttons stay in view while a wide table is scrolled sideways. */
const PINNED = 'sticky right-0';

function columnLabel<T>(column: Column<T, unknown>): string {
  const header = column.columnDef.header;
  return typeof header === 'string' ? header : column.id;
}

/** How a cell shows when the row is stacked into a card on a phone (see index.css). */
function stackProps<T>(column: Column<T, unknown>, titleColumnId: string | undefined) {
  if (column.id === '__select') return { 'data-part': 'select' };
  if (column.id === 'actions') return { 'data-part': 'actions' };
  if (column.id === titleColumnId) return { 'data-part': 'title' };
  const header = column.columnDef.header;
  return { 'data-label': typeof header === 'string' && header ? header : undefined };
}

function toCell(value: unknown): CsvCell {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

export function DataTable<T>({
  columns,
  data,
  loading = false,
  error,
  emptyTitle,
  emptyDescription,
  emptyAction,
  pageSize = 20,
  exportFileName = 'export',
  getRowId,
  onRowClick,
  toolbar,
  selection,
  footer,
  onExport,
  exporting = false,
  summary,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const selectedIds = selection?.selectedIds;
  const onSelectionChange = selection?.onChange;
  const allColumns = useMemo<ColumnDef<T>[]>(() => {
    if (!selectedIds || !onSelectionChange) return columns;
    const toggle = (ids: readonly string[], on: boolean) => {
      const next = new Set(selectedIds);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      onSelectionChange(next);
    };
    const selectColumn: ColumnDef<T> = {
      id: '__select',
      enableSorting: false,
      enableHiding: false,
      header: ({ table: current }) => {
        const ids = current.getFilteredRowModel().rows.map((row) => row.id);
        const chosen = ids.filter((id) => selectedIds.has(id)).length;
        return (
          <input
            type="checkbox"
            aria-label={t('table.selectAll')}
            checked={ids.length > 0 && chosen === ids.length}
            ref={(node) => {
              if (node) node.indeterminate = chosen > 0 && chosen < ids.length;
            }}
            onChange={(event) => toggle(ids, event.target.checked)}
            className="size-4 cursor-pointer rounded border-neutral-300 accent-accent-600"
          />
        );
      },
      cell: ({ row }) => (
        <input
          type="checkbox"
          aria-label={t('table.selectRow')}
          checked={selectedIds.has(row.id)}
          onChange={(event) => toggle([row.id], event.target.checked)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className="size-4 cursor-pointer rounded border-neutral-300 accent-accent-600"
        />
      ),
    };
    return [selectColumn, ...columns];
  }, [columns, selectedIds, onSelectionChange]);

  // TanStack Table returns unmemoizable functions; this app does not use React Compiler.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable<T>({
    data: data as T[],
    columns: allColumns,
    // The library caches accessor values per row. Read them fresh, so names that
    // load after the rows replace the ids shown while waiting.
    defaultColumn: {
      cell: ({ row, column }) => String(column.accessorFn?.(row.original, row.index) ?? ''),
    },
    getRowId,
    state: { sorting, globalFilter, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: footer === undefined ? getPaginationRowModel() : undefined,
    initialState: { pagination: { pageSize } },
  });

  const exportCsv = () => {
    const exportable = table
      .getVisibleLeafColumns()
      .filter((column) => column.accessorFn !== undefined || column.columnDef.meta?.exportValue);
    const header = exportable.map((column) => columnLabel(column));
    // Filtered and sorted rows across all pages: the current view, not just this page.
    const rows = table.getSortedRowModel().rows.map((row) =>
      exportable.map((column) => {
        const custom = column.columnDef.meta?.exportValue;
        return toCell(custom ? custom(row.original) : row.getValue(column.id));
      }),
    );
    downloadCsv(`${exportFileName}-${todayColombo()}.csv`, toCsv([header, ...rows]));
  };

  const filteredCount = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize: currentPageSize } = table.getState().pagination;
  const rangeStart = filteredCount === 0 ? 0 : pageIndex * currentPageSize + 1;
  const rangeEnd = Math.min(filteredCount, (pageIndex + 1) * currentPageSize);
  const visibleColumnCount = table.getVisibleLeafColumns().length;
  const titleColumnId = table.getVisibleLeafColumns().find((c) => c.id !== '__select')?.id;

  let body: ReactNode;
  if (error) {
    body = <EmptyState title={t('table.error')} description={error} />;
  } else if (loading) {
    body = (
      <div className="flex justify-center py-16 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  } else if (data.length === 0) {
    body = (
      <EmptyState
        title={emptyTitle ?? t('table.empty')}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  } else {
    body = (
      // Long lists scroll inside the card, so the headings and the sideways bar stay reachable.
      <div className="relative print:max-h-none print:overflow-visible sm:max-h-[max(20rem,calc(100dvh-15rem))] sm:overflow-auto">
        <table className="stack-table w-full border-collapse text-left text-sm">
          <thead className="top-0 z-20 sm:sticky bg-neutral-50 shadow-[0_1px_0_var(--color-neutral-200)] print:static text-xs uppercase tracking-wide text-neutral-500">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const right = header.column.columnDef.meta?.align === 'right';
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      data-sortable={header.column.getCanSort() || header.column.id === '__select'}
                      aria-sort={
                        sorted === 'asc'
                          ? 'ascending'
                          : sorted === 'desc'
                            ? 'descending'
                            : undefined
                      }
                      className={`whitespace-nowrap px-3 py-2.5 font-medium xl:px-4 ${
                        right ? 'text-right' : 'text-left'
                      } ${header.column.id === 'actions' ? `${PINNED} bg-neutral-50` : ''}`}
                    >
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className={`flex w-full items-center gap-1 uppercase tracking-wide hover:text-neutral-900 ${
                            right ? 'justify-end' : ''
                          }`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUpIcon className="size-3.5" />
                          ) : sorted === 'desc' ? (
                            <ArrowDownIcon className="size-3.5" />
                          ) : (
                            <SortIcon className="size-3.5 text-neutral-300" />
                          )}
                        </button>
                      ) : (
                        <span>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td
                  colSpan={visibleColumnCount}
                  data-part="empty"
                  className="px-4 py-12 text-center text-neutral-500"
                >
                  {t('table.noResults')}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick(row.original);
                          }
                        }
                      : undefined
                  }
                  className={`group ${onRowClick ? 'cursor-pointer hover:bg-neutral-50' : ''}`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      {...stackProps(cell.column, titleColumnId)}
                      className={`px-3 py-3 xl:px-4 ${
                        cell.column.columnDef.meta?.align === 'right'
                          ? 'whitespace-nowrap text-right tabular-nums'
                          : cellFlow(cell.getValue())
                      } ${
                        cell.column.id === 'actions'
                          ? `${PINNED} bg-white has-[[aria-expanded=true]]:z-30 ${
                              onRowClick ? 'group-hover:bg-neutral-50' : ''
                            }`
                          : ''
                      }`}
                    >
                      <div className="stack-value">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </div>
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {summary && table.getFilteredRowModel().rows.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 border-t-2 border-neutral-200 bg-neutral-50 font-semibold print:static">
              {summary(table.getFilteredRowModel().rows.map((row) => row.original))}
            </tfoot>
          )}
        </table>
      </div>
    );
  }

  const showFooter = !error && !loading && data.length > 0 && footer === undefined;

  return (
    <div className="rounded-xl border border-neutral-200 bg-white">
      <div className="table-toolbar flex flex-wrap items-center gap-2 border-b border-neutral-100 p-3">
        <div data-part="search" className="relative w-full sm:w-72">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <Input
            type="search"
            value={globalFilter}
            onChange={(event) => setGlobalFilter(event.target.value)}
            placeholder={t('table.search')}
            aria-label={t('table.search')}
            className="pl-9"
          />
        </div>
        {toolbar}
        <div data-part="actions" className="ml-auto flex items-center justify-end gap-2">
          <Popover
            trigger={(props) => (
              <Button variant="secondary" {...props}>
                <ColumnsIcon className="size-4" />
                {t('table.columns')}
              </Button>
            )}
          >
            {() => (
              <div className="flex flex-col gap-2 p-2">
                {table
                  .getAllLeafColumns()
                  .filter((column) => column.getCanHide())
                  .map((column) => (
                    <Checkbox
                      key={column.id}
                      label={columnLabel(column)}
                      checked={column.getIsVisible()}
                      onChange={column.getToggleVisibilityHandler()}
                    />
                  ))}
              </div>
            )}
          </Popover>
          <Button
            variant="secondary"
            onClick={onExport ?? exportCsv}
            loading={exporting}
            disabled={loading || Boolean(error) || (onExport === undefined && filteredCount === 0)}
          >
            <DownloadIcon className="size-4" />
            {t('table.exportCsv')}
          </Button>
        </div>
      </div>

      {body}

      {footer !== undefined && !error && !loading && data.length > 0 && (
        <div className="border-t border-neutral-100 p-3 text-sm text-neutral-600">{footer}</div>
      )}

      {showFooter && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 p-3 text-sm text-neutral-600">
          <p aria-live="polite">
            {t('table.showing', { from: rangeStart, to: rangeEnd, total: filteredCount })}
          </p>
          <div className="flex items-center gap-2">
            <Select
              aria-label={t('table.rowsPerPage')}
              value={String(currentPageSize)}
              onChange={(event) => table.setPageSize(Number(event.target.value))}
              options={PAGE_SIZES.map((size) => ({
                value: String(size),
                label: t('table.perPage', { count: size }),
              }))}
              className="h-9 w-32"
            />
            <IconButton
              label={t('table.previous')}
              icon={<ChevronLeftIcon />}
              variant="secondary"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            />
            <IconButton
              label={t('table.next')}
              icon={<ChevronRightIcon />}
              variant="secondary"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
