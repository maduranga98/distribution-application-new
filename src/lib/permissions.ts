import type { Role } from './access';

/**
 * The single role-to-action table. Firestore rules, callable functions and
 * the UI all follow it: each rule in firestore.rules names the action it
 * enforces, and tests/rules checks the two agree.
 *
 * Action names are `<thing>.<verb>`. Reads and creates that are scoped to a
 * distributor (or, for reps, to their own documents) are scoped by the rules;
 * the table says only whether the role may do the action at all.
 */
export const PERMISSIONS = {
  owner: [
    'dashboard.open',
    'settings.update',
    'masterData.read',
    'masterData.write',
    'customer.read',
    'customer.write',
    'order.read',
    'order.create',
    'order.advance',
    'grn.read',
    'grn.create',
    'grn.send',
    'grn.cancel',
    'invoice.read',
    'payment.read',
    'payment.create',
    'bill.read',
    'stock.read',
    'stock.adjust',
    'report.read',
    'user.read',
    'user.create',
    'user.createManager',
    'user.setActive',
    'user.update',
    'user.resetPassword',
    'vehicle.write',
    'route.write',
    'repBlock.read',
    'repBlock.void',
    'repDevice.revoke',
  ],
  manager: [
    'dashboard.open',
    'settings.update',
    'masterData.read',
    'masterData.write',
    'customer.read',
    'customer.write',
    'order.read',
    'order.create',
    'order.advance',
    'grn.read',
    'grn.create',
    'grn.send',
    'grn.cancel',
    'invoice.read',
    'payment.read',
    'payment.create',
    'bill.read',
    'stock.read',
    'stock.adjust',
    'report.read',
    'user.read',
    'user.create',
    'user.setActive',
    'user.update',
    'user.resetPassword',
    'vehicle.write',
    'route.write',
    'repBlock.read',
    'repBlock.void',
    'repDevice.revoke',
  ],
  store: [
    'dashboard.open',
    'masterData.read',
    'order.read',
    'order.advance',
    'grn.read',
    'grn.create',
    'grn.send',
    'grn.cancel',
    'stock.read',
    'stock.adjust',
  ],
  distributor: [
    'dashboard.open',
    'masterData.read',
    'customer.read',
    'customer.write',
    'order.read',
    'order.create',
    'order.advance',
    'grn.read',
    'grn.create',
    'grn.approve',
    'grn.reject',
    'invoice.read',
    'invoice.create',
    'payment.read',
    'payment.create',
    'bill.read',
    'stock.read',
    'report.read',
    'user.read',
    'user.create',
    'user.setActive',
    'user.update',
    'user.resetPassword',
    'vehicle.write',
    'route.write',
    'repBlock.read',
    'repBlock.void',
    'repDevice.revoke',
  ],
  rep: [
    'masterData.read',
    'customer.read',
    'order.read',
    'order.create',
    'invoice.read',
    'invoice.create',
    'payment.read',
    'payment.create',
    'stock.read',
  ],
} as const satisfies Record<Role, readonly string[]>;

export type Action = (typeof PERMISSIONS)[Role][number];

/** Every action that appears in the table, without duplicates. */
export const ALL_ACTIONS: readonly Action[] = [
  ...new Set(Object.values(PERMISSIONS).flat()),
] as Action[];

/** Roles that may open the company dashboard. Reps use the rep app. */
export const DASHBOARD_ROLES: readonly Role[] = (Object.keys(PERMISSIONS) as Role[]).filter(
  (role) => (PERMISSIONS[role] as readonly Action[]).includes('dashboard.open'),
);

/** Whether `role` may perform `action`. A missing role can do nothing. */
export function can(role: Role | null, action: Action): boolean {
  if (!role) return false;
  return (PERMISSIONS[role] as readonly Action[]).includes(action);
}
