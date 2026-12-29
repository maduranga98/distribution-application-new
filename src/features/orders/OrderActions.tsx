import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { creditWarningOf } from '../../data/billApi';
import { advanceOrder, orderErrorMessage } from '../../data/orderApi';
import type { CreditWarning } from '../../lib/bills';
import { t, type MessageKey } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { orderTotal, type Order } from '../../lib/orders';
import { allowedActions, type OrderAction, type OrderStatus } from '../../lib/orderFlow';
import { Button, ConfirmDialog, useToast } from '../../ui';
import { CreditOverrideModal } from '../bills/CreditOverrideModal';
import { ReasonModal } from '../grn/ReasonModal';
import { AcceptOrderModal } from './AcceptOrderModal';
import { DispatchModal } from './DispatchModal';

type Dialog = 'accept' | 'send' | 'bill' | 'dispatch' | 'reject' | 'cancel' | null;

const NEXT_STEP_KEYS: Partial<Record<OrderStatus, MessageKey>> = {
  placed: 'orders.next.placed',
  accepted: 'orders.next.accepted',
  sent_to_store: 'orders.next.sent_to_store',
  set: 'orders.next.set',
  billed: 'orders.next.billed',
  dispatched: 'orders.next.dispatched',
};

const linkClass =
  'inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors';

/** The actions this user may take on this order at its current status. */
export function OrderActions({ order }: { order: Order }) {
  const session = useReadySession();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [credit, setCredit] = useState<CreditWarning | null>(null);

  const own = session.distributorId !== null && session.distributorId === order.distributorId;
  const actions = allowedActions(session.role, order.status, own);
  const has = (action: OrderAction) => actions.includes(action);

  const close = () => {
    setDialog(null);
    setError(null);
  };
  const done = (message: string) => {
    toast.show(message, { tone: 'success' });
    close();
  };

  /** Runs an action that needs no more input than a confirmation. */
  const run = async (action: 'sendToStore' | 'bill', message: string) => {
    setBusy(true);
    setError(null);
    try {
      await advanceOrder({ action, orderId: order.id });
      setBusy(false);
      done(message);
    } catch (caught) {
      // Over the credit limit: ask the owner (or a manager, where allowed) before billing anyway.
      const warning = action === 'bill' ? creditWarningOf(caught) : null;
      if (warning) {
        setCredit(warning);
        setDialog(null);
        setError(null);
      } else {
        setError(orderErrorMessage(caught));
      }
      setBusy(false);
    }
  };

  /** Bills the order past the credit limit. The server checks the role and writes the audit entry. */
  const billAnyway = async (reason: string) => {
    try {
      await advanceOrder({ action: 'bill', orderId: order.id, creditOverride: { reason } });
    } catch (caught) {
      throw new Error(orderErrorMessage(caught), { cause: caught });
    }
    setCredit(null);
    done(t('orders.toast.billed', { number: order.orderNo }));
  };

  const withReason = (action: 'reject' | 'cancel', message: string) => async (reason: string) => {
    try {
      await advanceOrder({ action, orderId: order.id, reason });
    } catch (caught) {
      throw new Error(orderErrorMessage(caught), { cause: caught });
    }
    done(message);
  };

  const canViewPick =
    order.storeId !== null &&
    ['owner', 'manager', 'store'].includes(session.role) &&
    ['sent_to_store', 'set', 'billed', 'dispatched', 'grn_approved'].includes(order.status);

  // Company staff are told what comes next, so no order waits without anyone knowing why.
  const nextKey =
    session.role === 'owner' || session.role === 'manager'
      ? NEXT_STEP_KEYS[order.status]
      : undefined;

  if (actions.length === 0 && !canViewPick && !nextKey) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {nextKey && <p className="w-full text-sm text-neutral-500">{t(nextKey)}</p>}
      {has('accept') && (
        <Button onClick={() => setDialog('accept')}>{t('orders.action.accept')}</Button>
      )}
      {has('sendToStore') && (
        <Button onClick={() => setDialog('send')}>{t('orders.action.sendToStore')}</Button>
      )}
      {has('confirmSet') && (
        <Link
          to={`/orders/${order.id}/pick`}
          className={`${linkClass} bg-accent-600 text-white hover:bg-accent-700`}
        >
          {t('orders.action.pick')}
        </Link>
      )}
      {has('bill') && <Button onClick={() => setDialog('bill')}>{t('orders.action.bill')}</Button>}
      {has('dispatch') && (
        <Button onClick={() => setDialog('dispatch')}>{t('orders.action.dispatch')}</Button>
      )}
      {canViewPick && !has('confirmSet') && (
        <Link
          to={`/orders/${order.id}/pick`}
          className={`${linkClass} border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50`}
        >
          {t('orders.action.viewPick')}
        </Link>
      )}
      {has('reject') && (
        <Button variant="ghost" className="text-red-700" onClick={() => setDialog('reject')}>
          {t('orders.action.reject')}
        </Button>
      )}
      {has('cancel') && (
        <Button variant="ghost" className="text-red-700" onClick={() => setDialog('cancel')}>
          {t('orders.action.cancel')}
        </Button>
      )}

      <AcceptOrderModal
        open={dialog === 'accept'}
        order={order}
        onClose={close}
        onDone={() => done(t('orders.toast.accepted', { number: order.orderNo }))}
      />
      <DispatchModal
        open={dialog === 'dispatch'}
        order={order}
        onClose={close}
        onDone={(grnNo) =>
          done(t('orders.toast.dispatched', { number: order.orderNo, grn: grnNo }))
        }
      />
      <ConfirmDialog
        open={dialog === 'send'}
        title={t('orders.send.title', { number: order.orderNo })}
        message={error ?? t('orders.send.body')}
        confirmLabel={t('orders.action.sendToStore')}
        loading={busy}
        onCancel={close}
        onConfirm={() => void run('sendToStore', t('orders.toast.sent', { number: order.orderNo }))}
      />
      <ConfirmDialog
        open={dialog === 'bill'}
        title={t('orders.bill.title', { number: order.orderNo })}
        message={error ?? t('orders.bill.body', { total: formatLkr(orderTotal(order.items)) })}
        confirmLabel={t('orders.action.bill')}
        loading={busy}
        onCancel={close}
        onConfirm={() => void run('bill', t('orders.toast.billed', { number: order.orderNo }))}
      />
      <CreditOverrideModal
        warning={credit}
        onProceed={billAnyway}
        onClose={() => setCredit(null)}
      />
      <ReasonModal
        open={dialog === 'reject'}
        title={t('orders.reject.title', { number: order.orderNo })}
        description={t('orders.reject.body')}
        label={t('orders.reason.label')}
        confirmLabel={t('orders.action.reject')}
        required
        onClose={close}
        onSubmit={withReason('reject', t('orders.toast.rejected', { number: order.orderNo }))}
      />
      <ReasonModal
        open={dialog === 'cancel'}
        title={t('orders.cancel.title', { number: order.orderNo })}
        description={t('orders.cancel.body')}
        label={t('orders.reason.label')}
        confirmLabel={t('orders.action.cancel')}
        required
        onClose={close}
        onSubmit={withReason('cancel', t('orders.toast.cancelled', { number: order.orderNo }))}
      />
    </div>
  );
}
