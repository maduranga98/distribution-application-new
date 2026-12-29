import type { Role } from '../auth/roles';
import type { OrderStatus } from './model';

/**
 * The order workflow as data. advanceOrder consults this table for every
 * request, and the dashboard keeps a copy in src/lib/orderFlow.ts that its
 * tests compare against, so the buttons it shows are the ones the function
 * will accept.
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

export function isOrderAction(value: unknown): value is OrderAction {
  return typeof value === 'string' && (ORDER_ACTIONS as readonly string[]).includes(value);
}

type Rule = {
  from: readonly OrderStatus[];
  to: OrderStatus;
  roles: readonly Role[];
  /** Later statuses that also mean the action has been done (a repeat is harmless). */
  alsoDone?: readonly OrderStatus[];
};

const BEFORE_SET: readonly OrderStatus[] = ['placed', 'accepted', 'sent_to_store'];

export const TRANSITIONS: Record<OrderAction, Rule> = {
  accept: { from: ['placed'], to: 'accepted', roles: ['owner', 'manager'] },
  sendToStore: { from: ['accepted'], to: 'sent_to_store', roles: ['owner', 'manager'] },
  confirmSet: { from: ['sent_to_store'], to: 'set', roles: ['owner', 'manager', 'store'] },
  bill: { from: ['set'], to: 'billed', roles: ['owner', 'manager'] },
  dispatch: {
    from: ['billed'],
    to: 'dispatched',
    roles: ['owner', 'manager', 'store'],
    alsoDone: ['grn_approved'],
  },
  reject: { from: BEFORE_SET, to: 'rejected', roles: ['owner', 'manager'] },
  cancel: { from: BEFORE_SET, to: 'cancelled', roles: ['owner', 'manager', 'distributor'] },
};

export type ActionCheck =
  | { ok: true; alreadyDone: boolean; to: OrderStatus }
  | { ok: false; code: 'forbidden' | 'wrong_status'; to: OrderStatus };

export type ActionInput = {
  action: OrderAction;
  role: Role;
  status: OrderStatus;
  /** Whether the order belongs to the caller's own distributor. */
  ownDistributor: boolean;
};

/**
 * Whether `role` may run `action` on an order in `status`. The role is judged
 * first, so a caller who may not do this at all is told so whatever the state.
 * An action whose result is already in place is a harmless repeat (alreadyDone).
 */
export function checkAction(input: ActionInput): ActionCheck {
  const rule = TRANSITIONS[input.action];
  if (!rule.roles.includes(input.role)) return { ok: false, code: 'forbidden', to: rule.to };

  if (input.role === 'distributor') {
    // A distributor may only withdraw its own order, and only before the company accepts it.
    if (!input.ownDistributor) return { ok: false, code: 'forbidden', to: rule.to };
    if (input.status !== 'placed' && input.status !== 'cancelled') {
      return { ok: false, code: 'forbidden', to: rule.to };
    }
  }

  if (input.status === rule.to || rule.alsoDone?.includes(input.status))
    return { ok: true, alreadyDone: true, to: rule.to };
  if (!rule.from.includes(input.status)) return { ok: false, code: 'wrong_status', to: rule.to };
  return { ok: true, alreadyDone: false, to: rule.to };
}

/** The actions a role could take at a status (the dashboard's buttons). */
export function allowedActions(
  role: Role,
  status: OrderStatus,
  ownDistributor: boolean,
): OrderAction[] {
  return ORDER_ACTIONS.filter((action) => {
    const rule = TRANSITIONS[action];
    if (!rule.from.includes(status)) return false;
    const check = checkAction({ action, role, status, ownDistributor });
    return check.ok && !check.alreadyDone;
  });
}
