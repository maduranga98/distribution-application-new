import { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { LiveList } from '../../data/useLive';
import { approveRequest, DuplicateCodeError } from '../../data/customersWrite';
import type { CustomerRequest } from '../../lib/customerRequests';
import { requestDistributorId } from '../../lib/customerAccess';
import { isCompleteCustomer, toStoredFields } from '../../lib/customers';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button, ConfirmDialog, DataTable, useToast } from '../../ui';
import { CustomerFormModal } from './CustomerFormModal';
import { RejectRequestModal } from './RejectRequestModal';
import type { CustomerContext } from './useCustomerContext';
import type { CustomerLookups } from './useCustomerLookups';

type Props = {
  context: CustomerContext;
  lookups: CustomerLookups;
  requests: LiveList<CustomerRequest>;
};

type Action = { kind: 'approve' | 'edit' | 'reject'; request: CustomerRequest } | null;

/** Customer requests from reps, waiting for the distributor or a manager. */
export function RequestsQueue({ context, lookups, requests }: Props) {
  const toast = useToast();
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const canAct = context.access.approve;

  const approveNow = async (request: CustomerRequest) => {
    setBusy(true);
    try {
      await approveRequest({
        companyId: context.companyId,
        actor: context.actor,
        request,
        values: request.draft,
      });
      toast.show(t('customers.requests.approved'), { tone: 'success' });
      setAction(null);
    } catch (caught) {
      setAction(null);
      if (caught instanceof DuplicateCodeError) {
        toast.show(t('customers.error.codeUsed'), { tone: 'error' });
        setAction({ kind: 'edit', request });
      } else {
        toast.show(t('customers.requests.error.approve'), { tone: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  /** Approve straight away when the draft is complete; otherwise open the form to finish it. */
  const scope = context.scope;
  const startApprove = useCallback(
    (request: CustomerRequest) => {
      if (requestDistributorId(scope, request) === null) {
        toast.show(t('customers.requests.error.scope'), { tone: 'error' });
        return;
      }
      setAction({ kind: isCompleteCustomer(request.draft) ? 'approve' : 'edit', request });
    },
    [scope, toast],
  );

  const columns = useMemo<ColumnDef<CustomerRequest>[]>(() => {
    const cols: ColumnDef<CustomerRequest>[] = [
      {
        id: 'name',
        header: t('customers.col.name'),
        accessorFn: (row) => `${row.draft.name} ${row.draft.code}`,
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-medium text-neutral-900">{row.original.draft.name || '—'}</span>
            <span className="text-xs text-neutral-500">
              {row.original.draft.code || t('customers.requests.noCode')}
            </span>
          </div>
        ),
      },
      {
        id: 'owner',
        header: t('customers.col.owner'),
        accessorFn: (row) => row.draft.ownerName,
      },
      { id: 'phone', header: t('customers.col.phone'), accessorFn: (row) => row.draft.phone },
      { id: 'area', header: t('customers.col.area'), accessorFn: (row) => row.draft.area },
      {
        id: 'rep',
        header: t('customers.requests.col.requestedBy'),
        accessorFn: (row) => row.repName || lookups.repNames.get(row.repId) || row.repId,
      },
      {
        id: 'requested',
        header: t('customers.requests.col.requested'),
        accessorFn: (row) => row.createdAt?.getTime() ?? 0,
        cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt) : '—'),
      },
    ];
    if (scope?.kind === 'company' && context.mode === 'principal') {
      cols.push({
        id: 'distributor',
        header: t('customers.col.distributor'),
        accessorFn: (row) => lookups.distributorNames.get(row.distributorId) ?? row.distributorId,
      });
    }
    if (canAct) {
      cols.push({
        id: 'actions',
        header: t('customers.requests.col.actions'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
            <Button size="sm" onClick={() => startApprove(row.original)}>
              {t('customers.requests.approve')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAction({ kind: 'edit', request: row.original })}
            >
              {t('customers.requests.editApprove')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setAction({ kind: 'reject', request: row.original })}
            >
              {t('customers.requests.reject')}
            </Button>
          </div>
        ),
        meta: { align: 'right' },
      });
    }
    return cols;
  }, [lookups, canAct, scope, context.mode, startApprove]);

  const editing = action?.kind === 'edit' ? action.request : null;
  const approving = action?.kind === 'approve' ? action.request : null;

  return (
    <>
      <DataTable
        columns={columns}
        data={requests.status === 'ready' ? requests.rows : []}
        loading={requests.status === 'loading'}
        error={requests.status === 'error' ? requests.message : undefined}
        emptyTitle={t('customers.requests.empty.title')}
        emptyDescription={t('customers.requests.empty.body')}
        exportFileName="customer-requests"
        getRowId={(row) => row.id}
      />

      {editing && (
        <CustomerFormModal
          open
          onClose={() => setAction(null)}
          title={t('customers.requests.editTitle')}
          submitLabel={t('customers.requests.editApprove')}
          initialValues={editing.draft}
          distributorId={editing.distributorId}
          lookups={lookups}
          validateOnOpen
          savedMessage={t('customers.requests.approved')}
          onSubmit={async (values) => ({
            id: await approveRequest({
              companyId: context.companyId,
              actor: context.actor,
              request: editing,
              values,
            }),
          })}
        />
      )}

      <ConfirmDialog
        open={approving !== null}
        title={t('customers.requests.approveTitle', { name: approving?.draft.name ?? '' })}
        message={t('customers.requests.approveBody', {
          code: approving ? toStoredFields(approving.draft).code : '',
        })}
        confirmLabel={t('customers.requests.approve')}
        loading={busy}
        onConfirm={() => approving && void approveNow(approving)}
        onCancel={() => setAction(null)}
      />

      <RejectRequestModal
        companyId={context.companyId}
        actor={context.actor}
        request={action?.kind === 'reject' ? action.request : null}
        onClose={() => setAction(null)}
      />
    </>
  );
}
