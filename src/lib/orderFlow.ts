import type { Role } from './access';

/**
 * The order workflow as the dashboard sees it. This is a copy of the table in
 * functions/src/orders/transitions.ts, which advanceOrder enforces; the tests
 * check this copy against the same hand-written expectations, so the buttons
 * the dashboard shows are the ones the function accepts.
 *
 *   placed        -> accepted        accept        owner, manager
 *   accepted      -> sent_to_store   sendToStore   owner, manager
 *   sent_to_store -> set             confirmSet    owner, manager, store
 *   set           -> billed          bill          owner, manager
 *   billed        -> dispatched      dispatch      owner, manager, store
 *   dispatched    -> grn_approved    (system, when the linked GRN is approved)
 *   placed | accepted | sent_to_store -> rejected   reject   owner, manager
 *   placed | accepted | sent_to_store -> cancelled  cancel   owner, manager;
 *                                      a distributor only its own, only while placed
 */

export const ORDER_STATUSES = [
  'placed',
  'accepted',
  'sent_to_store',
  'set',
  'billed',
  'dispatched',
  'grn_approved',
  'cancelled',
  'rejected',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export const ORDER_ACTIONS = [
  'accept',
  'sendToStore',
  'confirmSet',
  'bill',
  'dispatch',
  'reject',
  'cancel',
] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

type Rule = {
  from: readonly OrderStatus[];
  to: OrderStatus;
  roles: readonly Role[];
};

const BEFORE_SET: readonly OrderStatus[] = ['placed', 'accepted', 'sent_to_store'];

export const TRANSITIONS: Record<OrderAction, Rule> = {
  accept: { from: ['placed'], to: 'accepted', roles: ['owner', 'manager'] },
  sendToStore: { from: ['accepted'], to: 'sent_to_store', roles: ['owner', 'manager'] },
  confirmSet: { from: ['sent_to_store'], to: 'set', roles: ['owner', 'manager', 'store'] },
  bill: { from: ['set'], to: 'billed', roles: ['owner', 'manager'] },
  dispatch: { from: ['billed'], to: 'dispatched', roles: ['owner', 'manager', 'store'] },
  reject: { from: BEFORE_SET, to: 'rejected', roles: ['owner', 'manager'] },
  cancel: { from: BEFORE_SET, to: 'cancelled', roles: ['owner', 'manager', 'distributor'] },
};

/**
 * The actions this role can take on an order in this status: what the order
 * page offers. A distributor can only withdraw its own placed order.
 */
export function allowedActions(
  role: Role,
  status: OrderStatus,
  ownDistributor: boolean,
): OrderAction[] {
  return ORDER_ACTIONS.filter((action) => {
    const rule = TRANSITIONS[action];
    if (!rule.roles.includes(role) || !rule.from.includes(status)) return false;
    if (role === 'distributor') return ownDistributor && status === 'placed';
    return true;
  });
}

/** Statuses an order can no longer leave. */
export const CLOSED_STATUSES: readonly OrderStatus[] = ['grn_approved', 'cancelled', 'rejected'];

export function isClosed(status: OrderStatus): boolean {
  return CLOSED_STATUSES.includes(status);
}
