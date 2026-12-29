import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { advanceOrder, orderErrorMessage } from '../../data/orderApi';
import { useOrder } from '../../data/useOrders';
import { usePickList } from '../../data/usePickList';
import { formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { allowedActions } from '../../lib/orderFlow';
import { groupByLocation, setPayload, setProblems, type PickLine } from '../../lib/orders';
import { formatQuantity } from '../../lib/units';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  QuantityInput,
  Spinner,
  useToast,
} from '../../ui';

/** The pick list for one order (/orders/:id/pick): tick off, confirm, print. */
export function PickListPage() {
  const { id = null } = useParams();
  const session = useReadySession();
  const toast = useToast();
  const list = usePickList(session.companyId, id);
  const order = useOrder(session.companyId, id);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [entered, setEntered] = useState<ReadonlyMap<string, number>>(new Map());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lines = useMemo(() => (list.status === 'ready' ? list.value.lines : []), [list]);
  const groups = useMemo(() => groupByLocation(lines), [lines]);

  if (list.status === 'loading' || order.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (list.status !== 'ready') {
    return (
      <Card>
        <EmptyState
          title={t('orders.pick.notFound')}
          description={list.status === 'error' ? list.message : t('orders.pick.notFoundBody')}
          action={
            <Link
              to={`/orders/${id ?? ''}`}
              className="text-sm font-medium text-accent-700 hover:underline"
            >
              {t('orders.pick.backToOrder')}
            </Link>
          }
        />
      </Card>
    );
  }

  const pick = list.value;
  const open =
    pick.status === 'open' && order.status === 'ready' && order.value.status === 'sent_to_store';
  const canConfirm =
    open && allowedActions(session.role, 'sent_to_store', false).includes('confirmSet');
  const qtyOf = (line: PickLine) => entered.get(line.productId) ?? line.qty;
  const allTicked = lines.every((line) => ticked.has(line.productId));
  const payload = setPayload(lines, entered);
  const problems = setProblems(lines, payload);
  const short = lines.filter((line) => qtyOf(line) < line.qty);

  const toggle = (productId: string, on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(productId);
      else next.delete(productId);
      return next;
    });

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await advanceOrder({ action: 'confirmSet', orderId: pick.orderId, note: '', lines: payload });
      toast.show(t('orders.toast.set', { number: pick.orderNo }), { tone: 'success' });
      setConfirming(false);
    } catch (caught) {
      setError(orderErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t('orders.pick.title', { number: pick.orderNo })}
        description={`${pick.distributorName}${pick.createdAt ? ` · ${formatDateTime(pick.createdAt)}` : ''}`}
        actions={
          <div className="flex gap-2 print:hidden">
            <Link
              to={`/orders/${pick.orderId}`}
              className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
            >
              {t('orders.pick.backToOrder')}
            </Link>
            <Button variant="secondary" onClick={() => window.print()}>
              {t('orders.pick.print')}
            </Button>
          </div>
        }
      />

      {!open && (
        <p className="mb-4 text-sm text-neutral-500 print:hidden">
          {pick.status === 'cancelled' ? t('orders.pick.cancelled') : t('orders.pick.done')}
        </p>
      )}

      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <Card
            key={group.location}
            title={group.locationName || t('orders.pick.noLocation')}
            flush
          >
            <ul className="divide-y divide-neutral-100">
              {group.lines.map((line) => (
                <li
                  key={line.productId}
                  className="grid items-center gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_12rem_14rem]"
                >
                  <Checkbox
                    label={`${line.name} · ${line.code}`}
                    checked={ticked.has(line.productId) || !open}
                    disabled={!canConfirm}
                    onChange={(event) => toggle(line.productId, event.target.checked)}
                  />
                  <p className="text-sm tabular-nums text-neutral-700">
                    {t('orders.pick.toPick')}{' '}
                    {formatQuantity(line.qty, line.packSize, line.baseUnit)}
                  </p>
                  {canConfirm ? (
                    <div className="print:hidden">
                      <QuantityInput
                        value={qtyOf(line)}
                        onChange={(next) =>
                          setEntered((current) => new Map(current).set(line.productId, next))
                        }
                        packSize={line.packSize}
                        unit={line.baseUnit}
                      />
                    </div>
                  ) : (
                    line.qtySet !== null && (
                      <p className="text-sm tabular-nums text-neutral-700">
                        {t('orders.pick.picked')}{' '}
                        {formatQuantity(line.qtySet, line.packSize, line.baseUnit)}
                      </p>
                    )
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      {canConfirm && (
        <div className="mt-4 flex flex-col items-end gap-2 print:hidden">
          {problems.includes('over') && (
            <p role="alert" className="text-sm text-red-600">
              {t('orders.error.overAccepted')}
            </p>
          )}
          {problems.includes('none') && (
            <p role="alert" className="text-sm text-red-600">
              {t('orders.error.nothingSet')}
            </p>
          )}
          <Button disabled={!allTicked || problems.length > 0} onClick={() => setConfirming(true)}>
            {t('orders.pick.confirm')}
          </Button>
          {!allTicked && <p className="text-sm text-neutral-500">{t('orders.pick.tickAll')}</p>}
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        title={t('orders.pick.confirmTitle', { number: pick.orderNo })}
        message={
          error ??
          (short.length > 0
            ? t('orders.pick.confirmShort', { count: String(short.length) })
            : t('orders.pick.confirmBody'))
        }
        confirmLabel={t('orders.pick.confirm')}
        loading={busy}
        onCancel={() => {
          setConfirming(false);
          setError(null);
        }}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
