import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { usePlatformAudit } from '../../data/usePlatformAudit';
import { t } from '../../lib/i18n';
import { auditDetailText, auditLabel, type PlatformAuditEntry } from '../../lib/platform';
import { Card, DataTable } from '../../ui';
import { dateTimeText } from './format';

function buildColumns(): ColumnDef<PlatformAuditEntry>[] {
  return [
    {
      id: 'when',
      header: t('platform.audit.col.when'),
      accessorFn: (row) => row.at?.getTime() ?? 0,
      cell: ({ row }) => dateTimeText(row.original.at),
      meta: { exportValue: (row) => dateTimeText(row.at) },
    },
    {
      id: 'what',
      header: t('platform.audit.col.what'),
      accessorFn: (row) => auditLabel(row.what),
    },
    {
      id: 'by',
      header: t('platform.audit.col.by'),
      accessorFn: (row) => row.actorEmail || row.actorUid,
    },
    {
      id: 'details',
      header: t('platform.audit.col.details'),
      accessorFn: (row) => auditDetailText(row.detail),
      cell: ({ row }) => (
        <span className="text-neutral-600">{auditDetailText(row.original.detail)}</span>
      ),
    },
  ];
}

/** What platform admins did to one company, newest first. */
export function AuditTable({ companyId }: { companyId: string }) {
  const state = usePlatformAudit(companyId);
  const columns = useMemo(() => buildColumns(), []);

  return (
    <Card title={t('platform.audit.title')} flush>
      <DataTable
        columns={columns}
        data={state.status === 'ready' ? state.value : []}
        loading={state.status === 'loading'}
        error={state.status === 'error' ? state.message : undefined}
        emptyTitle={t('platform.audit.empty.title')}
        emptyDescription={t('platform.audit.empty.body')}
        getRowId={(row) => row.id}
        pageSize={10}
        exportFileName={`audit-${companyId}`}
      />
    </Card>
  );
}
