import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { usePlatformCompanies } from '../../data/usePlatformCompanies';
import { isCompanyMode } from '../../lib/access';
import { t } from '../../lib/i18n';
import {
  COMPANY_STATUSES,
  NO_FILTERS,
  PLANS,
  filterCompanies,
  isCompanyStatus,
  isPlan,
  type CompanyFilters,
  type PlatformCompany,
} from '../../lib/platform';
import { Button, DataTable, PageHeader, Select } from '../../ui';
import { ModeBadge, PlanBadge, StatusBadge } from './Badges';
import { countText, dateText } from './format';

function buildColumns(onSupport: (company: PlatformCompany) => void): ColumnDef<PlatformCompany>[] {
  return [
    {
      id: 'name',
      header: t('platform.col.name'),
      accessorFn: (row) => `${row.name} ${row.legalName} ${row.invoicePrefix} ${row.id}`,
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-neutral-900">{row.original.name}</p>
          <p className="truncate text-xs text-neutral-500">{row.original.id}</p>
        </div>
      ),
      meta: { exportValue: (row) => row.name },
    },
    {
      id: 'mode',
      header: t('platform.col.mode'),
      accessorFn: (row) => t(`mode.${row.mode}`),
      cell: ({ row }) => <ModeBadge mode={row.original.mode} />,
    },
    {
      id: 'owner',
      header: t('platform.col.owner'),
      accessorFn: (row) => row.ownerEmail,
    },
    {
      id: 'plan',
      header: t('platform.col.plan'),
      accessorFn: (row) => t(`platform.plan.${row.plan}`),
      cell: ({ row }) => <PlanBadge plan={row.original.plan} />,
    },
    {
      id: 'status',
      header: t('platform.col.status'),
      accessorFn: (row) => t(`platform.status.${row.status}`),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: 'created',
      header: t('platform.col.created'),
      accessorFn: (row) => row.createdAt?.getTime() ?? 0,
      cell: ({ row }) => dateText(row.original.createdAt),
      meta: { exportValue: (row) => dateText(row.createdAt) },
    },
    {
      id: 'distributors',
      header: t('platform.col.distributors'),
      accessorFn: (row) => row.distributors ?? -1,
      cell: ({ row }) => countText(row.original.distributors),
      meta: { align: 'right', exportValue: (row) => row.distributors },
    },
    {
      id: 'reps',
      header: t('platform.col.reps'),
      accessorFn: (row) => row.reps ?? -1,
      cell: ({ row }) => countText(row.original.reps),
      meta: { align: 'right', exportValue: (row) => row.reps },
    },
    {
      id: 'invoices',
      header: t('platform.col.invoices'),
      accessorFn: (row) => row.invoices ?? -1,
      cell: ({ row }) => countText(row.original.invoices),
      meta: { align: 'right', exportValue: (row) => row.invoices },
    },
    {
      id: 'actions',
      header: t('platform.col.actions'),
      enableSorting: false,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            onSupport(row.original);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {t('platform.companies.openSupport')}
        </Button>
      ),
    },
  ];
}

export function CompaniesPage() {
  const navigate = useNavigate();
  const state = usePlatformCompanies();
  const [filters, setFilters] = useState<CompanyFilters>(NO_FILTERS);

  const columns = useMemo(
    () => buildColumns((company) => navigate(`/platform/support/${company.id}`)),
    [navigate],
  );
  const all = useMemo(() => (state.status === 'ready' ? state.companies : []), [state]);
  const rows = useMemo(
    () =>
      filterCompanies(all, filters).sort(
        (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
      ),
    [all, filters],
  );

  const create = (
    <Button onClick={() => navigate('/platform/companies/new')}>{t('platform.nav.create')}</Button>
  );

  return (
    <>
      <PageHeader
        title={t('platform.companies.title')}
        description={t('platform.companies.description')}
        actions={create}
      />
      <DataTable
        columns={columns}
        data={rows}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={all.length === 0 ? t('platform.companies.empty.title') : t('table.noResults')}
        emptyDescription={all.length === 0 ? t('platform.companies.empty.body') : undefined}
        emptyAction={all.length === 0 ? create : undefined}
        exportFileName="companies"
        getRowId={(row) => row.id}
        onRowClick={(row) => navigate(`/platform/companies/${row.id}`)}
        toolbar={
          <>
            <div className="w-36">
              <Select
                aria-label={t('platform.filter.mode')}
                value={filters.mode}
                onChange={(event) => {
                  const value = event.target.value;
                  setFilters({ ...filters, mode: isCompanyMode(value) ? value : '' });
                }}
                placeholder={t('platform.filter.allModes')}
                options={[
                  { value: 'principal', label: t('mode.principal') },
                  { value: 'direct', label: t('mode.direct') },
                ]}
              />
            </div>
            <div className="w-36">
              <Select
                aria-label={t('platform.filter.plan')}
                value={filters.plan}
                onChange={(event) => {
                  const value = event.target.value;
                  setFilters({ ...filters, plan: isPlan(value) ? value : '' });
                }}
                placeholder={t('platform.filter.allPlans')}
                options={PLANS.map((plan) => ({ value: plan, label: t(`platform.plan.${plan}`) }))}
              />
            </div>
            <div className="w-40">
              <Select
                aria-label={t('platform.filter.status')}
                value={filters.status}
                onChange={(event) => {
                  const value = event.target.value;
                  setFilters({ ...filters, status: isCompanyStatus(value) ? value : '' });
                }}
                placeholder={t('platform.filter.allStatuses')}
                options={COMPANY_STATUSES.map((status) => ({
                  value: status,
                  label: t(`platform.status.${status}`),
                }))}
              />
            </div>
          </>
        }
      />
    </>
  );
}
