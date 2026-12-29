/**
 * Team users: types, reading user documents, rep codes, form validation and
 * the payloads sent to the createUser and updateUser callables.
 *
 * Money (the daily cash limit) is integer LKR cents. Error messages in the
 * schema are message keys, translated at display.
 */

import { z } from 'zod';
import { isRole, type Role } from './access';
import { parseLkMobile } from './distributors';
import { isSignInName, signInField, signInName } from './signInName';
import { isRecord, readBool, readDate, readInt, readText } from './readers';

/** Roles createUser can make; owners come from company setup only. */
export const CREATABLE_ROLES = ['manager', 'store', 'distributor', 'rep'] as const;
export type CreatableRole = (typeof CREATABLE_ROLES)[number];

/** Highest daily cash limit accepted: Rs. 100,000,000.00 in cents. */
export const MAX_DAILY_CASH_LIMIT_CENTS = 10_000_000_000;

export const REP_CODE_PATTERN = /^[A-Z0-9]{3,4}$/;

// ---------------------------------------------------------------- rep codes

/** Trims and upper-cases a typed rep code. */
export function normalizeRepCode(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidRepCode(input: string): boolean {
  return REP_CODE_PATTERN.test(normalizeRepCode(input));
}

/** The synthetic login a rep signs in with. Never shown: people see the rep code. */
export function repLoginEmail(companyId: string, repCode: string): string {
  return `${normalizeRepCode(repCode).toLowerCase()}@${companyId.toLowerCase()}.rep.local`;
}

/** Invoice number for a rep, e.g. INV-ABC-000123. */
export function formatInvoiceNumber(repCode: string, sequence: number): string {
  return `INV-${normalizeRepCode(repCode)}-${String(sequence).padStart(6, '0')}`;
}

// --------------------------------------------------------------------- users

export type TeamUser = {
  uid: string;
  displayName: string;
  /** The Auth login. For reps this is the synthetic address and must not be shown. */
  email: string;
  phone: string;
  role: Role;
  distributorId: string | null;
  vehicleId: string | null;
  /** Reps only; '' for everyone else. */
  repCode: string;
  /** Reps only, integer cents. */
  dailyCashLimit: number;
  active: boolean;
  /** Managers and store users only; null means full access. */
  accessProfileId?: string | null;
  createdAt: Date | null;
};

function readId(source: Record<string, unknown>, key: string): string | null {
  const value = readText(source, key);
  return value === '' ? null : value;
}

/** Reads a users document. Documents without a known role are skipped by the caller. */
export function parseTeamUser(uid: string, data: unknown): TeamUser | null {
  const source = isRecord(data) ? data : {};
  const role = source.role;
  if (!isRole(role)) return null;
  return {
    uid,
    displayName: readText(source, 'displayName'),
    email: readText(source, 'email'),
    phone: readText(source, 'phone'),
    role,
    distributorId: readId(source, 'distributorId'),
    vehicleId: readId(source, 'vehicleId'),
    repCode: readText(source, 'repCode'),
    dailyCashLimit: readInt(source, 'dailyCashLimit', 0),
    active: readBool(source, 'active', true),
    accessProfileId: readId(source, 'accessProfileId'),
    createdAt: readDate(source, 'createdAt'),
  };
}

/** What a person signs in with: a rep code, or else a username or email. */
export function loginLabel(user: Pick<TeamUser, 'role' | 'repCode' | 'email'>): string {
  return user.role === 'rep' ? user.repCode : signInName(user.email);
}

export function sortUsers(users: readonly TeamUser[]): TeamUser[] {
  return [...users].sort(
    (a, b) => a.displayName.localeCompare(b.displayName) || a.uid.localeCompare(b.uid),
  );
}

/** Whether another user already has this rep code (the server also enforces it). */
export function findRepCodeConflict(
  code: string,
  users: readonly Pick<TeamUser, 'uid' | 'repCode'>[],
  exceptUid: string | null,
): boolean {
  const wanted = normalizeRepCode(code);
  if (wanted === '') return false;
  return users.some((user) => user.uid !== exceptUid && normalizeRepCode(user.repCode) === wanted);
}

export type UserFilter = { role: Role | 'all'; status: 'all' | 'active' | 'inactive' };

export function filterUsers(users: readonly TeamUser[], filter: UserFilter): TeamUser[] {
  return users.filter(
    (user) =>
      (filter.role === 'all' || user.role === filter.role) &&
      (filter.status === 'all' || user.active === (filter.status === 'active')),
  );
}

// ---------------------------------------------------------------------- form

export type UserFormValues = {
  role: CreatableRole;
  displayName: string;
  email: string;
  repCode: string;
  phone: string;
  distributorId: string;
  vehicleId: string;
  routeIds: string[];
  /** Integer cents; null while empty (saved as 0, meaning no limit). */
  dailyCashLimit: number | null;
};

export function emptyUserValues(distributorId = '', role: CreatableRole = 'rep'): UserFormValues {
  return {
    role,
    displayName: '',
    email: '',
    repCode: '',
    phone: '',
    distributorId,
    vehicleId: '',
    routeIds: [],
    dailyCashLimit: null,
  };
}

export function userToFormValues(user: TeamUser, routeIds: readonly string[]): UserFormValues {
  return {
    role: user.role === 'owner' ? 'manager' : (user.role as CreatableRole),
    displayName: user.displayName,
    email: user.role === 'rep' ? '' : signInName(user.email),
    repCode: user.repCode,
    phone: user.phone,
    distributorId: user.distributorId ?? '',
    vehicleId: user.vehicleId ?? '',
    routeIds: [...routeIds],
    dailyCashLimit: user.role === 'rep' ? user.dailyCashLimit : null,
  };
}

const requiredMessage = 'team.error.required';

export const userFormSchema = z
  .object({
    role: z.enum(CREATABLE_ROLES),
    displayName: z
      .string({ error: requiredMessage })
      .trim()
      .min(2, { error: requiredMessage })
      .max(120, { error: 'team.error.tooLong' }),
    email: z.string().trim().toLowerCase(),
    repCode: z.string().trim().toUpperCase(),
    phone: z.string().trim(),
    distributorId: z.string(),
    vehicleId: z.string(),
    routeIds: z.array(z.string()),
    dailyCashLimit: z
      .number({ error: 'team.error.cashLimit' })
      .int({ error: 'team.error.cashLimit' })
      .min(0, { error: 'team.error.cashLimit' })
      .max(MAX_DAILY_CASH_LIMIT_CENTS, { error: 'team.error.cashLimit' })
      .nullable(),
  })
  .superRefine((value, context) => {
    const fail = (path: keyof UserFormValues, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });

    if (value.role === 'rep') {
      // Empty means "make one for me" when creating; an existing code is kept.
      if (value.repCode !== '' && !REP_CODE_PATTERN.test(value.repCode)) {
        fail('repCode', 'team.error.repCode');
      }
    } else if (!isSignInName(value.email)) {
      fail('email', 'team.error.email');
    }
    if (value.phone !== '' && parseLkMobile(value.phone) === null) {
      fail('phone', 'team.error.phone');
    }
    if (value.role === 'rep' || value.role === 'distributor') {
      if (value.distributorId === '') fail('distributorId', requiredMessage);
    }
  });

export type CreateUserPayload = {
  role: CreatableRole;
  displayName: string;
  phone: string | null;
  email?: string;
  username?: string;
  repCode?: string;
  distributorId?: string;
  vehicleId?: string | null;
  dailyCashLimit?: number;
};

export type UpdateUserPayload = {
  uid: string;
  displayName?: string;
  phone?: string | null;
  role?: CreatableRole;
  email?: string;
  username?: string;
  repCode?: string;
  vehicleId?: string | null;
  dailyCashLimit?: number;
};

function storedPhone(input: string): string | null {
  return input.trim() === '' ? null : (parseLkMobile(input) ?? input.trim());
}

/** The createUser request for a validated form. */
export function buildCreatePayload(values: UserFormValues): CreateUserPayload {
  const payload: CreateUserPayload = {
    role: values.role,
    displayName: values.displayName.trim(),
    phone: storedPhone(values.phone),
  };
  if (values.role === 'rep') {
    const code = normalizeRepCode(values.repCode);
    if (code !== '') payload.repCode = code;
    payload.dailyCashLimit = values.dailyCashLimit ?? 0;
    payload.vehicleId = values.vehicleId === '' ? null : values.vehicleId;
  } else {
    Object.assign(payload, signInField(values.email));
  }
  if (values.role === 'rep' || values.role === 'distributor') {
    payload.distributorId = values.distributorId;
  }
  return payload;
}

/**
 * The updateUser request: only what changed, or null when nothing did. The
 * distributor never changes on an existing user.
 */
export function buildUpdatePayload(
  previous: TeamUser,
  values: UserFormValues,
): UpdateUserPayload | null {
  const payload: UpdateUserPayload = { uid: previous.uid };
  const name = values.displayName.trim();
  if (name !== previous.displayName) payload.displayName = name;
  const phone = storedPhone(values.phone);
  if ((phone ?? '') !== previous.phone) payload.phone = phone;

  if (previous.role === 'rep') {
    const code = normalizeRepCode(values.repCode);
    if (code !== '' && code !== previous.repCode) payload.repCode = code;
    const vehicleId = values.vehicleId === '' ? null : values.vehicleId;
    if (vehicleId !== previous.vehicleId) payload.vehicleId = vehicleId;
    const limit = values.dailyCashLimit ?? 0;
    if (limit !== previous.dailyCashLimit) payload.dailyCashLimit = limit;
  } else {
    if (values.role !== previous.role) payload.role = values.role;
    if (values.email.trim().toLowerCase() !== signInName(previous.email).toLowerCase()) {
      Object.assign(payload, signInField(values.email));
    }
  }
  return Object.keys(payload).length > 1 ? payload : null;
}

/** The roles a caller may choose in the form, mirroring what createUser accepts. */
export function assignableRoles(callerRole: Role): readonly CreatableRole[] {
  if (callerRole === 'owner') return ['manager', 'store', 'distributor', 'rep'];
  if (callerRole === 'manager') return ['store', 'distributor', 'rep'];
  if (callerRole === 'distributor') return ['rep'];
  return [];
}

export type Actor = { uid: string; role: Role; distributorId: string | null };

/**
 * Whether the signed-in user may edit, reset or deactivate this user. Mirrors
 * the server (canEditUser): nobody manages themselves or an owner, owners
 * manage everyone else, managers everyone but managers, and a distributor only
 * the reps of its own distributor. The server enforces it again.
 */
export function canManageUser(
  actor: Actor,
  target: Pick<TeamUser, 'uid' | 'role' | 'distributorId'>,
): boolean {
  if (actor.uid === target.uid || target.role === 'owner') return false;
  switch (actor.role) {
    case 'owner':
      return true;
    case 'manager':
      return target.role !== 'manager';
    case 'distributor':
      return (
        target.role === 'rep' &&
        actor.distributorId !== null &&
        target.distributorId === actor.distributorId
      );
    default:
      return false;
  }
}
