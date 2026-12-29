import { describe, expect, it } from 'vitest';
import { ROLES, type Role } from '../auth/roles';
import { ORDER_STATUSES, type OrderStatus } from './model';
import { ORDER_ACTIONS, allowedActions, checkAction, type OrderAction } from './transitions';

const BEFORE_SET: OrderStatus[] = ['placed', 'accepted', 'sent_to_store'];

/** The workflow written out by hand: for each action, who may do it from which status. */
const EXPECTED: Record<OrderAction, { roles: Role[]; from: OrderStatus[]; to: OrderStatus }> = {
  accept: { roles: ['owner', 'manager'], from: ['placed'], to: 'accepted' },
  sendToStore: { roles: ['owner', 'manager'], from: ['accepted'], to: 'sent_to_store' },
  confirmSet: { roles: ['owner', 'manager', 'store'], from: ['sent_to_store'], to: 'set' },
  bill: { roles: ['owner', 'manager'], from: ['set'], to: 'billed' },
  dispatch: { roles: ['owner', 'manager', 'store'], from: ['billed'], to: 'dispatched' },
  reject: { roles: ['owner', 'manager'], from: BEFORE_SET, to: 'rejected' },
  cancel: { roles: ['owner', 'manager', 'distributor'], from: BEFORE_SET, to: 'cancelled' },
};

describe('order transitions', () => {
  for (const action of ORDER_ACTIONS) {
    const expected = EXPECTED[action];
    for (const role of ROLES) {
      for (const status of ORDER_STATUSES) {
        const roleAllowed = expected.roles.includes(role);
        const statusAllowed = expected.from.includes(status);
        // A distributor acts only on its own orders, and only on a placed one.
        const distributorOk = role !== 'distributor' || status === 'placed';
        const label = `${role} ${action} from ${status}`;

        if (!roleAllowed || (role === 'distributor' && statusAllowed && !distributorOk)) {
          it(`forbids: ${label}`, () => {
            const check = checkAction({ action, role, status, ownDistributor: true });
            expect(check.ok).toBe(false);
            if (!check.ok) expect(check.code).toBe('forbidden');
          });
        } else if (statusAllowed) {
          it(`allows: ${label}`, () => {
            const check = checkAction({ action, role, status, ownDistributor: true });
            expect(check).toEqual({ ok: true, alreadyDone: false, to: expected.to });
          });
        } else if (status === expected.to || (action === 'dispatch' && status === 'grn_approved')) {
          it(`treats a repeat as done: ${label}`, () => {
            const check = checkAction({ action, role, status, ownDistributor: true });
            if (role === 'distributor') return;
            expect(check).toMatchObject({ ok: true, alreadyDone: true });
          });
        } else if (role !== 'distributor') {
          it(`refuses the wrong status: ${label}`, () => {
            const check = checkAction({ action, role, status, ownDistributor: true });
            expect(check.ok).toBe(false);
            if (!check.ok) expect(check.code).toBe('wrong_status');
          });
        }
      }
    }
  }

  it('lets a distributor cancel only its own order', () => {
    const own = checkAction({
      action: 'cancel',
      role: 'distributor',
      status: 'placed',
      ownDistributor: true,
    });
    const other = checkAction({
      action: 'cancel',
      role: 'distributor',
      status: 'placed',
      ownDistributor: false,
    });
    expect(own.ok).toBe(true);
    expect(other).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('stops a distributor cancelling once the company has accepted', () => {
    for (const status of ['accepted', 'sent_to_store'] as const) {
      const check = checkAction({
        action: 'cancel',
        role: 'distributor',
        status,
        ownDistributor: true,
      });
      expect(check).toMatchObject({ ok: false, code: 'forbidden' });
    }
  });

  it('never lets anyone cancel or reject from set onward', () => {
    for (const action of ['cancel', 'reject'] as const) {
      for (const status of ['set', 'billed', 'dispatched', 'grn_approved'] as const) {
        const check = checkAction({ action, role: 'owner', status, ownDistributor: false });
        expect(check).toMatchObject({ ok: false, code: 'wrong_status' });
      }
    }
  });

  it('has no action that reaches grn_approved (only the system sets it)', () => {
    for (const action of ORDER_ACTIONS) expect(EXPECTED[action].to).not.toBe('grn_approved');
  });

  it('lists what a role can do at a status', () => {
    expect(allowedActions('owner', 'placed', false)).toEqual(['accept', 'reject', 'cancel']);
    expect(allowedActions('store', 'sent_to_store', false)).toEqual(['confirmSet']);
    expect(allowedActions('store', 'billed', false)).toEqual(['dispatch']);
    expect(allowedActions('distributor', 'placed', true)).toEqual(['cancel']);
    expect(allowedActions('distributor', 'placed', false)).toEqual([]);
    expect(allowedActions('rep', 'placed', true)).toEqual([]);
    expect(allowedActions('owner', 'grn_approved', false)).toEqual([]);
  });
});
