import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSupportCollection } from '../../../data/useSupportData';
import { t } from '../../../lib/i18n';
import {
  cellText,
  supportColumns,
  type SupportCollection,
  type SupportDoc,
} from '../../../lib/platform';
import { Button, DataTable, Drawer, EmptyState } from '../../../ui';

type Props = { companyId: string; collection: SupportCollection };

function buildColumns(docs: readonly SupportDoc[]): ColumnDef<SupportDoc>[] {
  return [
    {
      id: '__id',
      header: 'id',
      accessorFn: (row) => row.id,
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.id}</span>,
    },
    ...supportColumns(docs).map<ColumnDef<SupportDoc>>((key) => ({
      id: key,
      header: key,
      accessorFn: (row) => cellText(row.data[key]),
    })),
  ];
}

/** One company collection, a page at a time. Click a row to read the whole document. */
export function SupportTable({ companyId, collection }: Props) {
  const state = useSupportCollection(companyId, collection);
  const [open, setOpen] = useState<SupportDoc | null>(null);
  const columns = useMemo(() => buildColumns(state.docs), [state.docs]);

  if (state.status === 'error') {
    return (
      <EmptyState
        title={t('table.error')}
        description={state.message}
        action={
          <Button variant="secondary" onClick={state.reload}>
            {t('platform.support.retry')}
          </Button>
        }
      />
    );
  }

  return (
    <>
      <DataTable
        columns={columns}
        data={state.docs}
        loading={state.status === 'loading'}
        emptyTitle={t('platform.support.empty')}
        getRowId={(row) => row.id}
        onRowClick={setOpen}
        exportFileName={`support-${collection}`}
      />
      {state.hasMore && (
        <div className="mt-3 flex justify-center">
          <Button variant="secondary" loading={state.loadingMore} onClick={state.loadMore}>
            {t('platform.support.more')}
          </Button>
        </div>
      )}
      <Drawer
        open={open !== null}
        onClose={() => setOpen(null)}
        title={t('platform.support.doc', { id: open?.id ?? '' })}
      >
        <div className="p-4">
          <p className="mb-3 text-sm text-neutral-500">{t('platform.support.docHint')}</p>
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-neutral-50 p-3 font-mono text-xs text-neutral-800">
            {open ? JSON.stringify(open.data, null, 2) : ''}
          </pre>
        </div>
      </Drawer>
    </>
  );
}
