import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { voidInvoiceBlock } from '../../data/teamApi';
import { useInvoiceCounts, useRepBlocks, type InvoiceCountSpec } from '../../data/useInvoiceBlocks';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { blockUsage, canVoid, type InvoiceBlock } from '../../lib/invoiceBlocks';
import type { TeamUser } from '../../lib/teamUsers';
import { Badge, Button, ConfirmDialog, DataTable, Modal, useToast } from '../../ui';
import { teamErrorMessage } from './errors';
import type { TeamData } from './useTeamData';

type Props = {
  /** The rep whose blocks are shown; null keeps the dialog closed. */
  rep: TeamUser | null;
  data: TeamData;
  onClose: () => void;
  /** Called after a block was voided, so counts are taken again. */
  onVoided: () => void;
};

export function RepBlocksModal({ rep, data, onClose, onVoided }: Props) {
  return rep ? <Body rep={rep} data={data} onClose={onClose} onVoided={onVoided} /> : null;
}

type Row = { block: InvoiceBlock; used: number | null; remaining: number | null; voided: number };

function Body({ rep, data, onClose, onVoided }: Props & { rep: TeamUser }) {
  const toast = useToast();
  const blocks = useRepBlocks(data.companyId, data.scope, rep.uid);
  const [version, setVersion] = useState(0);
  const [voiding, setVoiding] = useState<InvoiceBlock | null>(null);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => (blocks.status === 'ready' ? blocks.rows : []), [blocks]);
  const specs = useMemo<InvoiceCountSpec[]>(
    () =>
      list.map((block) => ({ key: block.id, repId: rep.uid, start: block.start, end: block.end })),
    [list, rep.uid],
  );
  const counts = useInvoiceCounts(data.companyId, data.scope, specs, version);

  const rows = useMemo<Row[]>(
    () =>
      list.map((block) => {
        const used = counts.status === 'ready' ? (counts.counts.get(block.id) ?? 0) : null;
        const usage = blockUsage(block, used ?? 0);
        return {
          block,
          used,
          voided: usage.voided,
          remaining: used === null ? null : usage.remaining,
        };
      }),
    [list, counts],
  );

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'range',
        header: t('team.blocks.detail.range'),
        accessorFn: (row) => row.block.start,
        cell: ({ row }) => (
          <span className="font-mono">
            {row.original.block.start}–{row.original.block.end}
          </span>
        ),
        meta: { exportValue: (row) => `${row.block.start}-${row.block.end}` },
      },
      {
        id: 'device',
        header: t('team.blocks.detail.device'),
        accessorFn: (row) => row.block.deviceId,
        cell: ({ row }) => (
          <span className="font-mono text-xs" title={row.original.block.deviceId}>
            {row.original.block.deviceId.slice(0, 8)}
          </span>
        ),
      },
      {
        id: 'reserved',
        header: t('team.blocks.detail.reserved'),
        accessorFn: (row) => row.block.reservedAt?.toISOString() ?? '',
        cell: ({ row }) =>
          row.original.block.reservedAt ? formatDateTime(row.original.block.reservedAt) : '—',
      },
      {
        id: 'used',
        header: t('team.blocks.detail.used'),
        accessorFn: (row) => row.used ?? -1,
        cell: ({ row }) => row.original.used ?? '…',
        meta: { align: 'right', exportValue: (row) => row.used ?? '' },
      },
      {
        id: 'remaining',
        header: t('team.blocks.detail.remaining'),
        accessorFn: (row) => row.remaining ?? -1,
        cell: ({ row }) => row.original.remaining ?? '…',
        meta: { align: 'right', exportValue: (row) => row.remaining ?? '' },
      },
      {
        id: 'status',
        header: t('team.users.col.status'),
        accessorFn: (row) => row.block.status,
        cell: ({ row }) =>
          row.original.block.status === 'void' ? (
            <Badge tone="warning">
              {t('team.blocks.detail.voidWithCount', { count: row.original.voided })}
            </Badge>
          ) : (
            <Badge tone="success">{t('team.blocks.detail.active')}</Badge>
          ),
      },
      {
        id: 'void',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) =>
          canVoid(row.original.block) ? (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => setVoiding(row.original.block)}>
                {t('team.blocks.void')}
              </Button>
            </div>
          ) : null,
      },
    ],
    [],
  );

  const confirmVoid = async () => {
    if (!voiding) return;
    setBusy(true);
    try {
      const result = await voidInvoiceBlock(rep.uid, voiding.id);
      toast.show(t('team.blocks.voided', { count: result.voided }), { tone: 'success' });
      setVoiding(null);
      setVersion((current) => current + 1);
      onVoided();
    } catch (caught) {
      toast.show(teamErrorMessage(caught, t('team.error.action')), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={t('team.blocks.detail.title', { name: rep.displayName, code: rep.repCode })}
        description={t('team.blocks.detail.description')}
        footer={
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        }
      >
        <div className="pb-2">
          <DataTable
            columns={columns}
            data={rows}
            loading={blocks.status === 'loading'}
            error={blocks.status === 'error' ? blocks.message : undefined}
            emptyTitle={t('team.blocks.detail.empty')}
            exportFileName={`blocks-${rep.repCode}`}
            getRowId={(row) => row.block.id}
            pageSize={10}
          />
        </div>
      </Modal>
      <ConfirmDialog
        open={voiding !== null}
        title={t('team.blocks.voidTitle', {
          range: voiding ? `${voiding.start}–${voiding.end}` : '',
        })}
        message={t('team.blocks.voidBody')}
        confirmLabel={t('team.blocks.void')}
        destructive
        loading={busy}
        onConfirm={() => void confirmVoid()}
        onCancel={() => setVoiding(null)}
      />
    </>
  );
}
