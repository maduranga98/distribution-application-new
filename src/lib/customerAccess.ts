/**
 * What each role may do with customers, and which distributor a new customer
 * belongs to.
 *
 * Distributors own their customers. In 'principal' mode the company sees them
 * read-only, and only when the company setting companySeesShopData is on;
 * otherwise the module is hidden from the owner. A manager always keeps the
 * approval queue (managers approve rep requests for distributors) but sees the
 * customer list only when the company may see shop data. In 'direct' mode the
 * company is its own distributor ('self') and owner and manager manage shops.
 */

import type { CompanyMode, Role } from './access';
import { SELF_DISTRIBUTOR_ID } from '../data/constants';
import { scopeFor, type Scope } from './scope';

export type CustomerAccess = {
  /** The Customers entry in the navigation and its route. */
  module: boolean;
  /** The customer list and detail pages. */
  viewList: boolean;
  /** Create, edit, import, merge, opening balances, deactivate. */
  write: boolean;
  /** The approval queue for rep requests. */
  approve: boolean;
};

const NONE: CustomerAccess = { module: false, viewList: false, write: false, approve: false };

export function customerAccess(
  role: Role,
  mode: CompanyMode,
  companySeesShopData: boolean,
): CustomerAccess {
  switch (role) {
    case 'distributor':
      return { module: true, viewList: true, write: true, approve: true };
    case 'owner':
    case 'manager':
      if (mode === 'direct') return { module: true, viewList: true, write: true, approve: true };
      if (role === 'owner') {
        return {
          module: companySeesShopData,
          viewList: companySeesShopData,
          write: false,
          approve: false,
        };
      }
      return { module: true, viewList: companySeesShopData, write: false, approve: true };
    default:
      return NONE;
  }
}

/**
 * The distributor a customer is created for, from the claims and never from
 * anything the browser sends: a distributor's own claim, 'self' in direct mode.
 * Null when the caller may not create customers directly.
 */
export function creatorDistributorId(
  role: Role,
  mode: CompanyMode,
  claimDistributorId: string | null,
): string | null {
  if (role === 'distributor') return claimDistributorId;
  if ((role === 'owner' || role === 'manager') && mode === 'direct') return SELF_DISTRIBUTOR_ID;
  return null;
}

/**
 * The distributor an approved request belongs to. The request carries the
 * distributor of the rep who made it; the approver may only approve requests
 * inside their own scope.
 */
export function requestDistributorId(
  scope: Scope | null,
  request: { distributorId: string },
): string | null {
  if (!scope || request.distributorId === '') return null;
  if (scope.kind === 'distributor' && scope.distributorId !== request.distributorId) return null;
  return request.distributorId;
}

/**
 * The scope customer queries run in. A distributor (and, in direct mode, the
 * company's own users) is pinned to its distributor; company staff in principal
 * mode query everything, optionally narrowed to one distributor by the filter.
 */
export function customerQueryScope(
  role: Role,
  claimDistributorId: string | null,
  filterDistributorId: string,
): Scope | null {
  const base = scopeFor(role, claimDistributorId);
  if (!base) return null;
  if (base.kind === 'distributor') return base;
  return filterDistributorId === ''
    ? base
    : { kind: 'distributor', distributorId: filterDistributorId };
}
