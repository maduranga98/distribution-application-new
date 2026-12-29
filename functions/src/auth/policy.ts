import { HttpsError } from 'firebase-functions/v2/https';
import type { Area } from './areas';
import { SELF_DISTRIBUTOR_ID, type CompanyMode, type CreatableRole, type Role } from './roles';

/** The verified identity of whoever called a function (from custom claims). */
export type Caller = {
  uid: string;
  companyId: string;
  role: Role;
  distributorId: string | null;
  /** Areas an access profile has switched off (managers and store users only). */
  off?: readonly Area[];
};

/** Roles that may call createUser and setUserActive. */
const USER_ADMIN_ROLES: readonly Role[] = ['owner', 'manager', 'distributor'];

/**
 * Whether the caller's access profile lets them administer users of this role.
 * Reps and distributor logins belong to their own areas. A restricted user can
 * never create or change company staff, so a profile cannot be worked around by
 * making a less restricted account.
 */
export function profileAllowsUser(caller: Caller, target: Role): boolean {
  const off = caller.off ?? [];
  if (target === 'rep') return !off.includes('reps');
  if (target === 'distributor') return !off.includes('distributors');
  return off.length === 0;
}

/**
 * Who may create which role.
 * Only owners create managers; managers create store, distributor and rep users;
 * distributors create reps of their own distributor only.
 */
const CREATABLE_BY: Record<Role, readonly CreatableRole[]> = {
  owner: ['manager', 'store', 'distributor', 'rep'],
  manager: ['store', 'distributor', 'rep'],
  store: [],
  distributor: ['rep'],
  rep: [],
};

export function canAdministerUsers(role: Role): boolean {
  return USER_ADMIN_ROLES.includes(role);
}

export function canCreateRole(callerRole: Role, target: CreatableRole): boolean {
  return CREATABLE_BY[callerRole].includes(target);
}

export type TargetUser = {
  uid: string;
  role: Role;
  distributorId: string | null;
};

/**
 * Who may enable or disable whom. Nobody changes their own account or an owner.
 * Owners manage everyone else, managers manage non-managers, and distributors
 * manage only the reps of their own distributor.
 */
export function canSetActive(caller: Caller, target: TargetUser): boolean {
  if (caller.uid === target.uid || target.role === 'owner') return false;
  if (!profileAllowsUser(caller, target.role)) return false;
  switch (caller.role) {
    case 'owner':
      return true;
    case 'manager':
      return target.role !== 'manager';
    case 'distributor':
      return (
        target.role === 'rep' &&
        caller.distributorId !== null &&
        target.distributorId === caller.distributorId
      );
    default:
      return false;
  }
}

export type TargetScopeInput = {
  caller: Caller;
  mode: CompanyMode;
  role: CreatableRole;
  distributorId: string | null;
  vehicleId: string | null;
};

export type TargetScope = {
  distributorId: string | null;
  vehicleId: string | null;
};

/**
 * Works out the distributorId and vehicleId for a new user from the caller
 * and the request. A distributor caller can only ever produce its own
 * distributorId. This is pure; existence in the company is checked afterwards.
 */
export function resolveTargetScope(input: TargetScopeInput): TargetScope {
  const { caller, mode, role } = input;

  if (role === 'manager' || role === 'store') {
    if (input.distributorId || input.vehicleId) {
      throw new HttpsError(
        'invalid-argument',
        `A ${role} user cannot have a distributor or vehicle.`,
      );
    }
    return { distributorId: null, vehicleId: null };
  }

  let distributorId: string | null;
  if (caller.role === 'distributor') {
    if (!caller.distributorId) {
      throw new HttpsError('permission-denied', 'Your account has no distributor.');
    }
    if (input.distributorId && input.distributorId !== caller.distributorId) {
      throw new HttpsError('permission-denied', 'You can only manage your own distributor.');
    }
    distributorId = caller.distributorId;
  } else {
    distributorId = input.distributorId ?? (mode === 'direct' ? SELF_DISTRIBUTOR_ID : null);
  }

  if (!distributorId) {
    throw new HttpsError('invalid-argument', 'A distributor is required for this role.');
  }
  if (mode === 'direct' && distributorId !== SELF_DISTRIBUTOR_ID) {
    throw new HttpsError('invalid-argument', 'A direct company has only the self distributor.');
  }

  if (role === 'distributor' && input.vehicleId) {
    throw new HttpsError('invalid-argument', 'A distributor user cannot have a vehicle.');
  }

  return { distributorId, vehicleId: role === 'rep' ? input.vehicleId : null };
}

/**
 * Who may edit a user's profile or reset their password: the same people who
 * may enable or disable them.
 */
export function canEditUser(caller: Caller, target: TargetUser): boolean {
  return canSetActive(caller, target);
}

/**
 * Who may change a user's role. Owners and managers only, between the roles
 * they can create, and never to or from rep: a rep signs in with a rep code
 * and everyone else with an email, so that is a new user, not a role change.
 */
export function canChangeRole(caller: Caller, target: TargetUser, newRole: CreatableRole): boolean {
  if (!canEditUser(caller, target)) return false;
  if (caller.role !== 'owner' && caller.role !== 'manager') return false;
  if (target.role === 'rep' || newRole === 'rep') return false;
  return canCreateRole(caller.role, newRole);
}

/**
 * Whether the caller may manage records of this distributor (vehicles, invoice
 * blocks, devices): owners and managers for any, a distributor for its own.
 */
export function canManageScope(caller: Caller, distributorId: string | null): boolean {
  if (caller.role === 'owner' || caller.role === 'manager') return true;
  return (
    caller.role === 'distributor' &&
    caller.distributorId !== null &&
    caller.distributorId === distributorId
  );
}
