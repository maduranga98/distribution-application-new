import { useMemo, useState, type DragEvent } from 'react';
import { useCan } from '../../app/useCan';
import { saveRouteOrder } from '../../data/routesWrite';
import { useRouteCustomers } from '../../data/useRouteCustomers';
import { t } from '../../lib/i18n';
import { moveItem, routeOrderUpdates, type Route, type RouteCustomer } from '../../lib/routes';
import { Button, ConfirmDialog, EmptyState, IconButton, Modal, Spinner, useToast } from '../../ui';
import { ArrowDownIcon, ArrowUpIcon } from '../../ui/icons';
import { teamErrorMessage } from './errors';
import { RouteShopPicker } from './RouteShopPicker';
import { useTeamContext } from './useTeamContext';

type Props = {
  /** The route whose customers are ordered; null keeps the dialog closed. */
  route: Route | null;
  routeNames: ReadonlyMap<string, string>;
  onClose: () => void;
};

export function RouteCustomersModal({ route, routeNames, onClose }: Props) {
  // Mounted only for a route, so the draft order starts fresh each time.
  return route ? <Body route={route} routeNames={routeNames} onClose={onClose} /> : null;
}

function Body({ route, routeNames, onClose }: Props & { route: Route }) {
  const { companyId, scope } = useTeamContext();
  const toast = useToast();
  const live = useRouteCustomers(companyId, scope, route.id);
  const [draft, setDraft] = useState<RouteCustomer[] | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [adding, setAdding] = useState(false);
  const canWrite = useCan('route.write');

  const stored = useMemo(() => (live.status === 'ready' ? live.rows : []), [live]);
  const list = draft ?? stored;
  const updates = useMemo(() => routeOrderUpdates(list, stored), [list, stored]);
  const dirty = draft !== null && updates.length > 0;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    setDraft(moveItem(list, from, to));
  };

  const close = () => {
    if (dirty && !saving) setConfirmDiscard(true);
    else onClose();
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveRouteOrder(companyId, updates);
      toast.show(t('team.routes.orderSaved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      toast.show(teamErrorMessage(caught, t('team.error.save')), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const onDragStart = (event: DragEvent<HTMLLIElement>, index: number) => {
    setDragFrom(index);
    event.dataTransfer.effectAllowed = 'move';
    // Firefox only starts a drag when some data is set.
    event.dataTransfer.setData('text/plain', String(index));
  };
  const onDragOver = (event: DragEvent<HTMLLIElement>, index: number) => {
    if (dragFrom === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOver !== index) setDragOver(index);
  };
  const onDrop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    if (dragFrom !== null) move(dragFrom, index);
    setDragFrom(null);
    setDragOver(null);
  };
  const endDrag = () => {
    setDragFrom(null);
    setDragOver(null);
  };

  let body;
  if (live.status === 'loading') {
    body = (
      <div className="flex justify-center py-12 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  } else if (live.status === 'error') {
    body = <EmptyState title={t('table.error')} description={live.message} />;
  } else if (list.length === 0) {
    body = (
      <EmptyState
        title={t('team.routes.customers.empty.title')}
        description={t('team.routes.customers.empty.body')}
      />
    );
  } else {
    body = (
      <ol className="flex flex-col gap-1.5" aria-label={t('team.routes.customers.list')}>
        {list.map((customer, index) => (
          <li
            key={customer.id}
            draggable={!saving}
            onDragStart={(event) => onDragStart(event, index)}
            onDragOver={(event) => onDragOver(event, index)}
            onDrop={(event) => onDrop(event, index)}
            onDragEnd={endDrag}
            className={`flex cursor-grab items-center gap-3 rounded-lg border bg-white px-3 py-2 active:cursor-grabbing ${
              dragOver === index && dragFrom !== index
                ? 'border-accent-600 bg-accent-50'
                : 'border-neutral-200'
            } ${dragFrom === index ? 'opacity-50' : ''}`}
          >
            <span
              aria-hidden="true"
              className="select-none text-neutral-400"
              title={t('team.routes.customers.drag')}
            >
              ⠿
            </span>
            <span className="w-8 shrink-0 text-right text-sm tabular-nums text-neutral-500">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-neutral-900">{customer.name}</p>
              {customer.address && (
                <p className="truncate text-xs text-neutral-500">{customer.address}</p>
              )}
            </div>
            <IconButton
              label={t('team.routes.customers.moveUp', { name: customer.name })}
              icon={<ArrowUpIcon />}
              className="size-8"
              disabled={index === 0 || saving}
              onClick={() => move(index, index - 1)}
            />
            <IconButton
              label={t('team.routes.customers.moveDown', { name: customer.name })}
              icon={<ArrowDownIcon />}
              className="size-8"
              disabled={index === list.length - 1 || saving}
              onClick={() => move(index, index + 1)}
            />
          </li>
        ))}
      </ol>
    );
  }

  return (
    <>
      <Modal
        open
        onClose={close}
        size="lg"
        title={t('team.routes.customers.title', { name: route.name })}
        description={t('team.routes.customers.description')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void save()} loading={saving} disabled={!dirty}>
              {t('team.routes.customers.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          {canWrite && live.status === 'ready' && !adding && (
            <div>
              <Button
                variant="secondary"
                size="sm"
                disabled={dirty}
                onClick={() => setAdding(true)}
              >
                {t('routes.add.open')}
              </Button>
            </div>
          )}
          {adding && (
            <RouteShopPicker
              route={route}
              routeNames={routeNames}
              last={Math.max(0, ...stored.map((item) => item.routeOrder ?? 0), stored.length)}
              onDone={() => {
                setDraft(null);
                setAdding(false);
              }}
            />
          )}
          {body}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('team.discard.title')}
        message={t('team.routes.customers.discardBody')}
        confirmLabel={t('team.discard.confirm')}
        destructive
        onConfirm={onClose}
        onCancel={() => setConfirmDiscard(false)}
      />
    </>
  );
}
