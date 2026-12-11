import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { fetchCustomers } from '../../data/customersRead';
import {
  NO_FILTERS,
  PAGE_SIZES,
  useCustomersPage,
  type CustomerFilters,
} from '../../data/useCustomersPage';
import { customerQueryScope } from '../../lib/customerAccess';
import { customersCsvRows } from '../../lib/customerExport';
import { toCsv, downloadCsv } from '../../lib/csv';
import { isOverLimit, phoneSearchText, toLocalPhone, type Customer } from '../../lib/customers';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { Button, Checkbox, DataTable, IconButton, Select, useToast } from '../../ui';
import { ChevronLeftIcon, ChevronRightIcon } from '../../ui/icons';
import { StatusBadge } from './StatusBadge';
import type { CustomerContext } from './useCustomerContext';
import type { CustomerLookups } from './useCustomerLookups';

type Props = {
  context: CustomerContext;
  lookups: CustomerLookups;
  onCreate?: () => void;
};

function buildColumns(lookups: CustomerLookups, showDistributor: boolean): ColumnDef<Customer>[] {
  const columns: ColumnDef<Customer>[] = [
    {
      id: 'name',
      header: t('customers.col.name'),
      // The code is part of the searchable text; the cell shows it under the name.
      accessorFn: (row) => `${row.name} ${row.code}`,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-medium text-neutral-900">{row.original.name}</span>
          <span className="text-xs text-neutral-500">{row.original.code}</span>
        </div>
      ),
    },
    { id: 'owner', header: t('customers.col.owner'), accessorFn: (row) => row.ownerName },
    {
      id: 'phone',
      header: t('customers.col.phone'),
      accessorFn: (row) => phoneSearchText(row),
      cell: ({ row }) => row.original.phones.map(toLocalPhone).join(' / '),
      meta: { exportValue: (row) => row.phones.map(toLocalPhone).join(' / ') },
    },
    { id: 'area', header: t('customers.col.area'), accessorFn: (row) => row.area },
    {
      id: 'route',
      header: t('customers.col.route'),
      accessorFn: (row) => lookups.routeNames.get(row.routeId) ?? '',
    },
    {
      id: 'rep',
      header: t('customers.col.rep'),
      accessorFn: (row) => lookups.repNames.get(row.repId) ?? '',
    },
  ];
  if (showDistributor) {
    columns.push({
      id: 'distributor',
      header: t('customers.col.distributor'),
      accessorFn: (row) => lookups.distributorNames.get(row.distributorId) ?? row.distributorId,
    });
  }
  columns.push(
    {
      id: 'creditLimit',
      header: t('customers.col.creditLimit'),
      accessorFn: (row) => row.creditLimit,
      cell: ({ row }) =>
        row.original.creditLimit === 0
          ? t('customers.noLimit')
          : formatLkr(row.original.creditLimit),
      meta: { align: 'right', exportValue: (row) => centsToDecimal(row.creditLimit) },
    },
    {
      id: 'balance',
      header: t('customers.col.balance'),
      accessorFn: (row) => row.balance,
      cell: ({ row }) => (
        <span className={isOverLimit(row.original) ? 'font-medium text-red-600' : undefined}>
          {formatLkr(row.original.balance)}
        </span>
      ),
      meta: { align: 'right', exportValue: (row) => centsToDecimal(row.balance) },
    },
    {
      id: 'lastBill',
      header: t('customers.col.lastBill'),
      accessorFn: (row) => row.lastBillAt?.getTime() ?? 0,
      cell: ({ row }) =>
        row.original.lastBillAt ? formatDate(row.original.lastBillAt) : t('customers.never'),
      meta: {
        exportValue: (row) => (row.lastBillAt ? formatDate(row.lastBillAt) : ''),
      },
    },
    {
      id: 'status',
      header: t('customers.col.status'),
      accessorFn: (row) =>
        row.mergedInto !== ''
          ? t('customers.status.merged')
          : row.active
            ? t('customers.status.active')
            : t('customers.status.inactive'),
      cell: ({ row }) => (
        <StatusBadge active={row.original.active} merged={row.original.mergedInto !== ''} />
      ),
    },
  );
  return columns;
}

/** The paged customer list: server paging by cursor, local search and filters on the loaded page. */
export function CustomersList({ context, lookups, onCreate }: Props) {
  const navigate = useNavigate();
  const toast = useToast();
  const [filters, setFilters] = useState<CustomerFilters>(NO_FILTERS);
  const [distributorFilter, setDistributorFilter] = useState('');
  const [overLimit, setOverLimit] = useState(false);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [exporting, setExporting] = useState(false);

  const principalStaff = context.scope?.kind === 'company' && context.mode === 'principal';
  const scope = useMemo(
    () =>
      customerQueryScope(
        context.role,
        context.claimDistributorId,
        principalStaff ? distributorFilter : '',
      ),
    [context.role, context.claimDistributorId, principalStaff, distributorFilter],
  );

  const page = useCustomersPage({ companyId: context.companyId, scope, filters, pageSize });
  const columns = useMemo(() => buildColumns(lookups, principalStaff), [lookups, principalStaff]);
  const rows = useMemo(
    () =>
      page.state.status === 'ready'
        ? overLimit
          ? page.state.rows.filter(isOverLimit)
          : page.state.rows
        : [],
    [page.state, overLimit],
  );

  const routeOptions = lookups.routes
    .filter((route) => distributorFilter === '' || route.distributorId === distributorFilter)
    .map((route) => ({ value: route.id, label: route.name }));
  const repOptions = lookups.reps
    .filter((rep) => distributorFilter === '' || rep.distributorId === distributorFilter)
    .map((rep) => ({ value: rep.uid, label: rep.displayName }));

  const change = (patch: Partial<CustomerFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));

  const exportAll = async () => {
    if (!scope) return;
    setExporting(true);
    try {
      const all = await fetchCustomers(context.companyId, scope, filters);
      const visible = overLimit ? all.filter(isOverLimit) : all;
      downloadCsv(
        `customers-${todayColombo()}.csv`,
        toCsv(
          customersCsvRows(visible, {
            routes: lookups.routeNames,
            reps: lookups.repNames,
            distributors: lookups.distributorNames,
          }),
        ),
      );
    } catch {
      toast.show(t('customers.export.failed'), { tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const filtered = filters.routeId !== '' || filters.repId !== '' || filters.status !== 'all';
  const empty =
    page.state.status === 'ready' && page.state.rows.length === 0 && page.pageIndex === 0;

  return (
    <DataTable
      columns={columns}
      data={rows}
      loading={page.state.status === 'loading'}
      error={page.state.status === 'error' ? page.state.message : undefined}
      emptyTitle={empty && !filtered ? t('customers.empty.title') : t('table.noResults')}
      emptyDescription={empty && !filtered ? t('customers.empty.body') : undefined}
      emptyAction={
        empty && !filtered && onCreate ? (
          <Button onClick={onCreate}>{t('customers.new')}</Button>
        ) : undefined
      }
      pageSize={pageSize}
      getRowId={(row) => row.id}
      onRowClick={(row) => navigate(`/customers/${row.id}`)}
      onExport={() => void exportAll()}
      exporting={exporting}
      toolbar={
        <>
          {principalStaff && (
            <div className="w-48">
              <Select
                aria-label={t('customers.filter.distributor')}
                value={distributorFilter}
                onChange={(event) => {
                  setDistributorFilter(event.target.value);
                  setFilters((current) => ({ ...current, routeId: '', repId: '' }));
                }}
                placeholder={t('customers.filter.allDistributors')}
                options={[...lookups.distributorNames].map(([value, label]) => ({ value, label }))}
              />
            </div>
          )}
          <div className="w-40">
            <Select
              aria-label={t('customers.filter.route')}
              value={filters.routeId}
              onChange={(event) => change({ routeId: event.target.value })}
              placeholder={t('customers.filter.allRoutes')}
              options={routeOptions}
            />
          </div>
          <div className="w-40">
            <Select
              aria-label={t('customers.filter.rep')}
              value={filters.repId}
              onChange={(event) => change({ repId: event.target.value })}
              placeholder={t('customers.filter.allReps')}
              options={repOptions}
            />
          </div>
          <div className="w-36">
            <Select
              aria-label={t('customers.filter.status')}
              value={filters.status}
              onChange={(event) =>
                change({ status: event.target.value as CustomerFilters['status'] })
              }
              options={[
                { value: 'all', label: t('customers.filter.all') },
                { value: 'active', label: t('customers.status.active') },
                { value: 'inactive', label: t('customers.status.inactive') },
              ]}
            />
          </div>
          <Checkbox
            label={t('customers.filter.overLimit')}
            checked={overLimit}
            onChange={(event) => setOverLimit(event.target.checked)}
          />
        </>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p aria-live="polite">
            {t('customers.page.status', { page: page.pageIndex + 1, count: rows.length })}
            <span className="ml-2 text-neutral-500">{t('customers.page.localHint')}</span>
          </p>
          <div className="flex items-center gap-2">
            <Select
              aria-label={t('table.rowsPerPage')}
              value={String(pageSize)}
              onChange={(event) => setPageSize(Number(event.target.value))}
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
              disabled={page.pageIndex === 0}
              onClick={page.previous}
            />
            <IconButton
              label={t('table.next')}
              icon={<ChevronRightIcon />}
              variant="secondary"
              disabled={!page.hasNext}
              onClick={page.next}
            />
          </div>
        </div>
      }
    />
  );
}
