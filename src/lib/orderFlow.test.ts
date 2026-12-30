import { describe, expect, it } from 'vitest';
import { ROLES, type Role } from './access';
import {
  CLOSED_STATUSES,
  ORDER_ACTIONS,
  ORDER_STATUSES,
  allowedActions,
  isClosed,
  isOrderStatus,
  type OrderAction,
  type OrderStatus,
} from './orderFlow';

const BEFORE_SET: OrderStatus[] = ['placed', 'accepted', 'sent_to_store'];

/** Written out by hand, the same table the functions tests check. */
const EXPECTED: Record<OrderAction, { roles: Role[]; from: OrderStatus[] }> = {
  accept: { roles: ['owner', 'manager'], from: ['placed'] },
  sendToStore: { roles: ['owner', 'manager'], from: ['accepted'] },
  confirmSet: { roles: ['owner', 'manager', 'store'], from: ['sent_to_store'] },
  bill: { roles: ['owner', 'manager'], from: ['set'] },
  dispatch: { roles: ['owner', 'manager', 'store'], from: ['billed'] },
  reject: { roles: ['owner', 'manager'], from: BEFORE_SET },
  cancel: { roles: ['owner', 'manager', 'distributor'], from: BEFORE_SET },
};

describe('allowedActions', () => {
  for (const role of ROLES) {
    for (const status of ORDER_STATUSES) {
      it(`${role} on ${status}`, () => {
        const expected = ORDER_ACTIONS.filter((action) => {
          const rule = EXPECTED[action];
          if (!rule.roles.includes(role) || !rule.from.includes(status)) return false;
          return role !== 'distributor' || status === 'placed';
        });
        expect(allowedActions(role, status, true)).toEqual(expected);
      });
    }
  }

  it('gives a distributor nothing on an order that is not its own', () => {
    expect(allowedActions('distributor', 'placed', false)).toEqual([]);
  });

  it('lets a distributor withdraw only a placed order', () => {
    expect(allowedActions('distributor', 'placed', true)).toEqual(['cancel']);
    expect(allowedActions('distributor', 'accepted', true)).toEqual([]);
  });

  it('offers nothing on a closed order', () => {
    for (const status of CLOSED_STATUSES) {
      for (const role of ROLES) expect(allowedActions(role, status, true)).toEqual([]);
    }
  });
});

describe('statuses', () => {
  it('recognises statuses', () => {
    expect(isOrderStatus('placed')).toBe(true);
    expect(isOrderStatus('delivered')).toBe(false);
    expect(isOrderStatus(3)).toBe(false);
  });

  it('knows which are closed', () => {
    expect(isClosed('grn_approved')).toBe(true);
    expect(isClosed('cancelled')).toBe(true);
    expect(isClosed('dispatched')).toBe(false);
  });
});
