import type { Action } from './permissions';

/**
 * The parts of the company app an access profile can switch off for a manager
 * or store user. Mirrors functions/src/auth/areas.ts and areaOn() in
 * firestore.rules. A switched-off area is hidden and its changes are refused.
 */
export const AREAS = [
  'distributors',
  'reps',
  'products',
  'stock',
  'orders',
  'finance',
  'settings',
] as const;
export type Area = (typeof AREAS)[number];

export function readAreas(value: unknown): Area[] {
  if (!Array.isArray(value)) return [];
  return AREAS.filter((area) => value.includes(area));
}

const ACTION_AREAS: Partial<Record<Action, Area>> = {
  'settings.update': 'settings',
  'order.create': 'orders',
  'order.advance': 'orders',
  'grn.create': 'orders',
  'grn.send': 'orders',
  'grn.cancel': 'orders',
  'stock.adjust': 'stock',
  'costing.manage': 'products',
  'material.move': 'stock',
  'purchase.order': 'stock',
  'purchase.receive': 'stock',
  'payment.create': 'finance',
  'accounts.write': 'finance',
  'credit.manage': 'finance',
  'cheque.deposit': 'finance',
  'vehicle.write': 'reps',
  'route.write': 'reps',
  'repBlock.void': 'reps',
  'repDevice.revoke': 'reps',
  'loading.post': 'reps',
  'loading.cancel': 'reps',
  'closing.review': 'reps',
  'target.write': 'reps',
  'claim.decide': 'stock',
};

/** Whether the switched-off areas still leave this action open. */
export function areaAllows(off: readonly Area[] | undefined, action: Action): boolean {
  const area = ACTION_AREAS[action];
  return !area || !off?.includes(area);
}
