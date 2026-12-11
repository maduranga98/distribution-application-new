export const ROLES = ['owner', 'manager', 'store', 'distributor', 'rep'] as const;
export type Role = (typeof ROLES)[number];

export const COMPANY_MODES = ['principal', 'direct'] as const;
export type CompanyMode = (typeof COMPANY_MODES)[number];

/** The distributor id used for the single distributor of a 'direct' company. */
export const SELF_DISTRIBUTOR_ID = 'self';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Roles that can be created through createUser (owners are made by createCompany only). */
export const CREATABLE_ROLES = ['manager', 'store', 'distributor', 'rep'] as const;
export type CreatableRole = (typeof CREATABLE_ROLES)[number];
