/** Roles and company modes, and the rules that decide what a user can see. */

export const ROLES = ['owner', 'manager', 'store', 'distributor', 'rep'] as const;
export type Role = (typeof ROLES)[number];

export const COMPANY_MODES = ['principal', 'direct'] as const;
export type CompanyMode = (typeof COMPANY_MODES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function isCompanyMode(value: unknown): value is CompanyMode {
  return typeof value === 'string' && (COMPANY_MODES as readonly string[]).includes(value);
}

export type Access = {
  roles: readonly Role[];
  /** Modes in which the item is visible. */
  modes: readonly CompanyMode[];
};

export function canAccess(access: Access, role: Role, mode: CompanyMode): boolean {
  return access.roles.includes(role) && access.modes.includes(mode);
}
