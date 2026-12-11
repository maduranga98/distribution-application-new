import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { setDeviceRevoked } from '../../data/teamApi';
import { useDevicesOfReps, useRepCounters } from '../../data/useInvoiceBlocks';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import type { RepDevice } from '../../lib/invoiceBlocks';
import { Badge, Button, ConfirmDialog, DataTable, useToast } from '../../ui';
import { teamErrorMessage } from './errors';
import { firstError, isLoading, readyRows, type TeamData } from './useTeamData';

type Props = { data: TeamData };

type Pending = { device: RepDevice; revoke: boolean };

/** Devices that reserved invoice blocks, per rep, with last seen and revoke. */
export function DevicesTab({ data }: Props) {
  const toast = useToast();
  const counters = useRepCounters(data.companyId, data.scope);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const repsById = useMemo(
    () => new Map(readyRows(data.users).map((user) => [user.uid, user])),
    [data.users],
  );
  const repIds = useMemo(
    () =>
      readyRows(counters)
        .filter((counter) => counter.blockCount > 0 && repsById.has(counter.repId))
        .map((counter) => counter.repId)
        .sort(),
    [counters, repsById],
  );
  const devices = useDevicesOfReps(data.companyId, data.scope, repIds);

  const columns = useMemo<ColumnDef<RepDevice>[]>(
    () => [
      {
        id: 'rep',
        header: t('team.devices.col.rep'),
        accessorFn: (row) => repsById.get(row.repId)?.displayName ?? row.repId,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">
            {repsById.get(row.original.repId)?.displayName ?? row.original.repId}
          </span>
        ),
      },
      {
        id: 'code',
        header: t('team.devices.col.code'),
        accessorFn: (row) => repsById.get(row.repId)?.repCode ?? '',
        cell: ({ getValue }) => <span className="font-mono">{getValue<string>()}</span>,
      },
      {
        id: 'device',
        header: t('team.devices.col.device'),
        accessorFn: (row) => row.deviceId,
        cell: ({ row }) => (
          <span className="font-mono text-xs" title={row.original.deviceId}>
            {row.original.deviceId.slice(0, 8)}
          </span>
        ),
      },
      {
        id: 'firstSeen',
        header: t('team.devices.col.firstSeen'),
        accessorFn: (row) => row.firstSeenAt?.toISOString() ?? '',
        cell: ({ row }) =>
          row.original.firstSeenAt ? formatDateTime(row.original.firstSeenAt) : '—',
      },
      {
        id: 'lastSeen',
        header: t('team.devices.col.lastSeen'),
        accessorFn: (row) => row.lastSeenAt?.toISOString() ?? '',
        cell: ({ row }) =>
          row.original.lastSeenAt ? formatDateTime(row.original.lastSeenAt) : '—',
      },
      {
        id: 'blocks',
        header: t('team.devices.col.blocks'),
        accessorFn: (row) => row.blockCount,
        meta: { align: 'right' },
      },
      {
        id: 'status',
        header: t('team.users.col.status'),
        accessorFn: (row) => (row.revoked ? t('team.devices.revoked') : t('team.status.active')),
        cell: ({ row }) =>
          row.original.revoked ? (
            <Badge tone="danger">{t('team.devices.revoked')}</Badge>
          ) : (
            <Badge tone="success">{t('team.status.active')}</Badge>
          ),
      },
      {
        id: 'action',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPending({ device: row.original, revoke: !row.original.revoked })}
            >
              {row.original.revoked ? t('team.devices.restore') : t('team.devices.revoke')}
            </Button>
          </div>
        ),
      },
    ],
    [repsById],
  );

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await setDeviceRevoked(pending.device.repId, pending.device.deviceId, pending.revoke);
      toast.show(
        pending.revoke ? t('team.devices.revokedToast') : t('team.devices.restoredToast'),
        {
          tone: 'success',
        },
      );
      setPending(null);
    } catch (caught) {
      toast.show(teamErrorMessage(caught, t('team.error.action')), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const repName = pending ? (repsById.get(pending.device.repId)?.displayName ?? '') : '';

  return (
    <>
      <p className="mb-4 text-sm text-neutral-500">{t('team.devices.description')}</p>
      <DataTable
        columns={columns}
        data={readyRows(devices)}
        loading={isLoading(data.users, counters, devices)}
        error={firstError(data.users, counters, devices)}
        emptyTitle={t('team.devices.empty.title')}
        emptyDescription={t('team.devices.empty.body')}
        exportFileName="rep-devices"
        getRowId={(row) => `${row.repId}/${row.deviceId}`}
      />
      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.revoke
            ? t('team.devices.revokeTitle', { name: repName })
            : t('team.devices.restoreTitle', { name: repName })
        }
        message={pending?.revoke ? t('team.devices.revokeBody') : t('team.devices.restoreBody')}
        confirmLabel={pending?.revoke ? t('team.devices.revoke') : t('team.devices.restore')}
        destructive={pending?.revoke ?? false}
        loading={busy}
        onConfirm={() => void confirm()}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
