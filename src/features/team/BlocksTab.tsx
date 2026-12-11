import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  useBlocksOfReps,
  useInvoiceCounts,
  useRepCounters,
  type InvoiceCountSpec,
} from '../../data/useInvoiceBlocks';
import { t } from '../../lib/i18n';
import { repUsage, type InvoiceBlock } from '../../lib/invoiceBlocks';
import type { TeamUser } from '../../lib/teamUsers';
import { Button, DataTable } from '../../ui';
import { RepBlocksModal } from './RepBlocksModal';
import { firstError, isLoading, readyRows, type TeamData } from './useTeamData';

type Row = {
  rep: TeamUser;
  blocks: number;
  /** The highest invoice number handed out so far. */
  lastNumber: number;
  allocated: number;
  used: number | null;
  voided: number;
  remaining: number | null;
};

type Props = { data: TeamData };

/** Per rep: invoice number blocks reserved, used and remaining, with void for lost devices. */
export function BlocksTab({ data }: Props) {
  const counters = useRepCounters(data.companyId, data.scope);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<TeamUser | null>(null);

  const reps = useMemo(
    () => readyRows(data.users).filter((user) => user.role === 'rep'),
    [data.users],
  );
  const counterByRep = useMemo(
    () => new Map(readyRows(counters).map((counter) => [counter.repId, counter])),
    [counters],
  );
  const reservedRepIds = useMemo(
    () =>
      reps.filter((rep) => (counterByRep.get(rep.uid)?.blockCount ?? 0) > 0).map((rep) => rep.uid),
    [reps, counterByRep],
  );

  const blocks = useBlocksOfReps(data.companyId, data.scope, reservedRepIds);
  const specs = useMemo<InvoiceCountSpec[]>(
    () => reservedRepIds.map((repId) => ({ key: repId, repId })),
    [reservedRepIds],
  );
  const counts = useInvoiceCounts(data.companyId, data.scope, specs, version);

  const rows = useMemo<Row[]>(() => {
    const byRep = new Map<string, InvoiceBlock[]>();
    for (const block of readyRows(blocks)) {
      byRep.set(block.repId, [...(byRep.get(block.repId) ?? []), block]);
    }
    return reps.map((rep) => {
      const counter = counterByRep.get(rep.uid);
      const repBlocks = byRep.get(rep.uid) ?? [];
      const reserved = (counter?.blockCount ?? 0) > 0;
      const used = !reserved
        ? 0
        : counts.status === 'ready'
          ? (counts.counts.get(rep.uid) ?? 0)
          : null;
      const usage = repUsage(repBlocks, used ?? 0);
      return {
        rep,
        blocks: counter?.blockCount ?? 0,
        lastNumber: counter?.lastEnd ?? 0,
        allocated: usage.allocated,
        used,
        voided: usage.voided,
        remaining: used === null ? null : usage.remaining,
      };
    });
  }, [reps, counterByRep, blocks, counts]);

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'rep',
        header: t('team.blocks.col.rep'),
        accessorFn: (row) => row.rep.displayName,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.rep.displayName}</span>
        ),
      },
      {
        id: 'code',
        header: t('team.blocks.col.code'),
        accessorFn: (row) => row.rep.repCode,
        cell: ({ row }) => <span className="font-mono">{row.original.rep.repCode}</span>,
      },
      {
        id: 'distributor',
        header: t('team.blocks.col.distributor'),
        accessorFn: (row) =>
          row.rep.distributorId
            ? (data.distributors.names.get(row.rep.distributorId) ?? row.rep.distributorId)
            : '',
      },
      {
        id: 'blocks',
        header: t('team.blocks.col.blocks'),
        accessorFn: (row) => row.blocks,
        meta: { align: 'right' },
      },
      {
        id: 'allocated',
        header: t('team.blocks.col.allocated'),
        accessorFn: (row) => row.allocated,
        meta: { align: 'right' },
      },
      {
        id: 'used',
        header: t('team.blocks.col.used'),
        accessorFn: (row) => row.used ?? -1,
        cell: ({ row }) => row.original.used ?? '…',
        meta: { align: 'right', exportValue: (row) => row.used ?? '' },
      },
      {
        id: 'voided',
        header: t('team.blocks.col.voided'),
        accessorFn: (row) => row.voided,
        meta: { align: 'right' },
      },
      {
        id: 'remaining',
        header: t('team.blocks.col.remaining'),
        accessorFn: (row) => row.remaining ?? -1,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">{row.original.remaining ?? '…'}</span>
        ),
        meta: { align: 'right', exportValue: (row) => row.remaining ?? '' },
      },
      {
        id: 'open',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          row.original.blocks > 0 ? (
            <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
              <Button variant="secondary" size="sm" onClick={() => setSelected(row.original.rep)}>
                {t('team.blocks.open')}
              </Button>
            </div>
          ) : null,
      },
    ],
    [data.distributors.names],
  );

  return (
    <>
      <p className="mb-4 text-sm text-neutral-500">{t('team.blocks.description')}</p>
      <DataTable
        columns={columns}
        data={rows}
        loading={isLoading(data.users, counters, blocks)}
        error={firstError(data.users, counters, blocks)}
        emptyTitle={t('team.blocks.empty.title')}
        emptyDescription={t('team.blocks.empty.body')}
        exportFileName="invoice-blocks"
        getRowId={(row) => row.rep.uid}
      />
      {counts.status === 'error' && (
        <p role="alert" className="mt-3 text-sm text-amber-700">
          {t('team.blocks.countsFailed')}
        </p>
      )}
      <RepBlocksModal
        rep={selected}
        data={data}
        onClose={() => setSelected(null)}
        onVoided={() => setVersion((current) => current + 1)}
      />
    </>
  );
}
