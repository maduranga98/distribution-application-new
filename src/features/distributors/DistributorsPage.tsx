import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { useCan } from '../../app/useCan';
import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributors } from '../../data/useDistributors';
import {
  distinctAreas,
  filterDistributors,
  toLocalMobile,
  type Distributor,
  type StatusFilter,
} from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import { Button, DataTable, PageHeader, Select, Tabs } from '../../ui';
import { DistributorFormModal } from './DistributorFormModal';
import { DistributorLogins } from './DistributorLogins';
import { StatusBadge } from './StatusBadge';

function buildColumns(): ColumnDef<Distributor>[] {
  return [
    {
      id: 'name',
      header: t('distributors.col.name'),
      accessorFn: (row) => row.name,
      cell: ({ row }) => <span className="font-medium text-neutral-900">{row.original.name}</span>,
    },
    { id: 'code', header: t('distributors.col.code'), accessorFn: (row) => row.code },
    { id: 'owner', header: t('distributors.col.owner'), accessorFn: (row) => row.ownerName },
    {
      id: 'phone',
      header: t('distributors.col.phone'),
      accessorFn: (row) => toLocalMobile(row.phone),
    },
    { id: 'area', header: t('distributors.col.area'), accessorFn: (row) => row.area },
    {
      id: 'balance',
      header: t('distributors.col.balance'),
      accessorFn: (row) => row.balance,
      cell: ({ row }) => formatLkr(row.original.balance),
      meta: { align: 'right', exportValue: (row) => centsToDecimal(row.balance) },
    },
    {
      id: 'creditLimit',
      header: t('distributors.col.creditLimit'),
      accessorFn: (row) => row.creditLimit,
      cell: ({ row }) =>
        row.original.creditLimit === 0
          ? t('distributors.noLimit')
          : formatLkr(row.original.creditLimit),
      meta: { align: 'right', exportValue: (row) => centsToDecimal(row.creditLimit) },
    },
    {
      id: 'status',
      header: t('distributors.col.status'),
      accessorFn: (row) =>
        row.active ? t('distributors.status.active') : t('distributors.status.inactive'),
      cell: ({ row }) => <StatusBadge active={row.original.active} />,
    },
  ];
}

export function DistributorsPage() {
  const session = useReadySession();
  const navigate = useNavigate();
  const canWrite = useCan('masterData.write');
  const state = useDistributors(session.companyId);
  const settings = useCompanySettings(session.companyId);
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [area, setArea] = useState('');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'logins' ? 'logins' : 'list';

  const columns = useMemo(() => buildColumns(), []);
  const all = useMemo(() => (state.status === 'ready' ? state.distributors : []), [state]);
  const areas = useMemo(() => distinctAreas(all), [all]);
  const filtered = useMemo(() => filterDistributors(all, { status, area }), [all, status, area]);
  const defaultTerms =
    settings.status === 'ready'
      ? settings.doc.settings.defaultPaymentTermsDays
      : SETTINGS_DEFAULTS.defaultPaymentTermsDays;

  const newButton = canWrite ? (
    <Button onClick={() => setCreating(true)}>{t('distributors.new')}</Button>
  ) : undefined;

  return (
    <>
      <PageHeader
        title={t('distributors.title')}
        description={t('distributors.description')}
        actions={
          canWrite ? (
            <>
              <Button variant="secondary" onClick={() => navigate('/distributors/import')}>
                {t('distributors.import')}
              </Button>
              {newButton}
            </>
          ) : undefined
        }
      />
      <Tabs
        aria-label={t('distributors.title')}
        value={tab}
        onChange={(value) => setParams(value === 'list' ? {} : { tab: value }, { replace: true })}
        items={[
          {
            value: 'list',
            label: t('distributors.tab.list'),
            content: (
              <DataTable
                columns={columns}
                data={filtered}
                loading={state.status === 'loading'}
                error={state.status === 'error' ? state.message : undefined}
                emptyTitle={all.length === 0 ? t('distributors.empty.title') : t('table.noResults')}
                emptyDescription={all.length === 0 ? t('distributors.empty.body') : undefined}
                emptyAction={all.length === 0 ? newButton : undefined}
                exportFileName="distributors"
                getRowId={(row) => row.id}
                onRowClick={(row) => navigate(`/distributors/${row.id}`)}
                toolbar={
                  <>
                    <div className="w-40">
                      <Select
                        aria-label={t('distributors.filter.status')}
                        value={status}
                        onChange={(event) => setStatus(event.target.value as StatusFilter)}
                        options={[
                          { value: 'all', label: t('distributors.filter.all') },
                          { value: 'active', label: t('distributors.status.active') },
                          { value: 'inactive', label: t('distributors.status.inactive') },
                        ]}
                      />
                    </div>
                    <div className="w-44">
                      <Select
                        aria-label={t('distributors.filter.area')}
                        value={area}
                        onChange={(event) => setArea(event.target.value)}
                        placeholder={t('distributors.filter.allAreas')}
                        options={areas.map((item) => ({ value: item, label: item }))}
                      />
                    </div>
                  </>
                }
              />
            ),
          },
          { value: 'logins', label: t('distributors.tab.logins'), content: <DistributorLogins /> },
        ]}
      />
      <DistributorFormModal
        open={creating}
        onClose={() => setCreating(false)}
        distributor={null}
        distributors={all}
        defaultPaymentTermsDays={defaultTerms}
        onSaved={(id) => navigate(`/distributors/${id}`)}
      />
    </>
  );
}
