import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { cancelPurchaseReceipt } from '../../data/purchasingApi';
import { useCompanyAccountList } from '../../data/useCompanyAccounts';
import type { ExpenseRow } from '../../lib/companyAccounts';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { centsToDecimal, formatLkr } from '../../lib/money';
import type { SupplierBill } from '../../lib/purchasing';
import { Badge, Button, DataTable, FormField, Input, Modal, useToast } from '../../ui';
import { PayModal } from '../accounts/PayModal';
import { BILL_TONES } from './status';

type Props = {
  bills: readonly SupplierBill[];
  loading: boolean;
  error?: string;
  /** False for users who may not see what was paid. */
  money: boolean;
};

/** Goods received, with what is owed for each and the actions on it. */
export function ReceiptsTable({ bills, loading, error, money }: Props) {
  const session = useReadySession();
  const canPay = useCan('accounts.write');
  const canCancel = useCan('purchase.order');
  const accounts = useCompanyAccountList(money ? session.companyId : null);
  const [paying, setPaying] = useState<ExpenseRow | null>(null);
  const [cancelling, setCancelling] = useState<SupplierBill | null>(null);

  const columns = useMemo<ColumnDef<SupplierBill>[]>(() => {
    const list: ColumnDef<SupplierBill>[] = [
      {
        id: 'receipt',
        header: t('purchasing.col.receipt'),
        accessorFn: (row) => `${row.receiptNo} ${row.poNo}`,
        cell: ({ row }) => (
          <span className="font-medium text-neutral-900">
            {row.original.receiptNo}
            <span className="ml-2 font-normal text-neutral-500">{row.original.poNo}</span>
          </span>
        ),
      },
      { id: 'supplier', header: t('purchasing.col.supplier'), accessorFn: (r) => r.supplierName },
      {
        id: 'supplierRef',
        header: t('purchasing.col.supplierRef'),
        accessorFn: (row) => row.supplierRef,
      },
      {
        id: 'date',
        header: t('purchasing.col.date'),
        accessorFn: (row) => row.date,
        cell: ({ row }) => formatDate(row.original.date),
      },
      {
        id: 'total',
        header: t('purchasing.col.total'),
        accessorFn: (row) => row.total,
        cell: ({ row }) => formatLkr(row.original.total),
        enableGlobalFilter: false,
        meta: { align: 'right', exportValue: (row) => centsToDecimal(row.total) },
      },
    ];
    if (!money) return list;
    return [
      ...list,
      {
        id: 'due',
        header: t('purchasing.col.due'),
        accessorFn: (row) => row.dueDate,
        cell: ({ row }) => formatDate(row.original.dueDate),
      },
      {
        id: 'status',
        header: t('purchasing.col.status'),
        accessorFn: (row) => t(`purchasing.bill.${row.status}`),
        cell: ({ row }) => (
          <Badge tone={BILL_TONES[row.original.status]}>
            {t(`purchasing.bill.${row.original.status}`)}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: t('purchasing.col.actions'),
        enableSorting: false,
        cell: ({ row }) => {
          const { status, expense } = row.original;
          if (status === 'cancelled' || status === 'paid') return null;
          return (
            <div className="flex justify-end gap-2">
              {canPay && expense && (
                <Button size="sm" onClick={() => setPaying(expense)}>
                  {t('purchasing.pay')}
                </Button>
              )}
              {canCancel && (
                <Button size="sm" variant="ghost" onClick={() => setCancelling(row.original)}>
                  {t('purchasing.cancelReceipt')}
                </Button>
              )}
            </div>
          );
        },
      },
    ];
  }, [money, canPay, canCancel]);

  return (
    <>
      <DataTable
        columns={columns}
        data={bills}
        loading={loading}
        error={error}
        getRowId={(row) => row.id}
        exportFileName="goods-received"
        emptyTitle={t('purchasing.bills.empty')}
      />
      {paying && (
        <PayModal
          companyId={session.companyId}
          uid={session.user.uid}
          expense={paying}
          accounts={accounts.status === 'ready' ? accounts.rows : []}
          onClose={() => setPaying(null)}
        />
      )}
      {cancelling && (
        <CancelReceiptModal receipt={cancelling} onClose={() => setCancelling(null)} />
      )}
    </>
  );
}

function CancelReceiptModal({ receipt, onClose }: { receipt: SupplierBill; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    if (reason.trim() === '') return setError(t('purchasing.error.required'));
    setBusy(true);
    setError('');
    try {
      await cancelPurchaseReceipt(receipt.id, reason.trim());
      toast.show(t('purchasing.cancelled'), { tone: 'success' });
      onClose();
    } catch (caught) {
      const refused = (caught as { code?: string }).code === 'functions/failed-precondition';
      setError(refused ? (caught as Error).message : t('purchasing.error.save'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="sm"
      role="alertdialog"
      onClose={busy ? () => undefined : onClose}
      title={t('purchasing.cancelReceipt.title', { number: receipt.receiptNo })}
      description={t('purchasing.cancelReceipt.body')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void confirm()}>
            {t('purchasing.cancelReceipt')}
          </Button>
        </>
      }
    >
      <FormField label={t('purchasing.cancelReceipt.reason')} error={error || undefined} required>
        <Input maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      </FormField>
    </Modal>
  );
}
