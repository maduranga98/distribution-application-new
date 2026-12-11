import type { Role } from './access';

/**
 * What part of the company a signed-in user may see. Owners and managers see
 * everything; a distributor (and a rep) sees only records whose distributorId
 * equals the one in their claims. Every query on distributor-scoped data adds
 * where('distributorId', '==', claim) for the second kind, and the Firestore
 * rules refuse the query when it is missing.
 */
export type Scope = { kind: 'company' } | { kind: 'distributor'; distributorId: string };

/**
 * The scope for a role and its distributorId claim, or null when a role that
 * needs a distributor has none (then nothing may be queried).
 */
export function scopeFor(role: Role, distributorId: string | null): Scope | null {
  if (role === 'distributor' || role === 'rep') {
    return distributorId ? { kind: 'distributor', distributorId } : null;
  }
  return { kind: 'company' };
}

/** A stable string for hook dependencies and query keys. */
export function scopeKey(scope: Scope): string {
  return scope.kind === 'company' ? 'company' : `distributor:${scope.distributorId}`;
}

/** The distributor to filter queries by, or null for no filter. */
export function scopeDistributorId(scope: Scope): string | null {
  return scope.kind === 'distributor' ? scope.distributorId : null;
}

/** Whether a record belongs to the scope. */
export function inScope(scope: Scope, record: { distributorId: string | null }): boolean {
  return scope.kind === 'company' || record.distributorId === scope.distributorId;
}

/** Keeps only the records in scope. A second line of defence behind the scoped queries. */
export function filterToScope<T extends { distributorId: string | null }>(
  scope: Scope,
  records: readonly T[],
): T[] {
  return records.filter((record) => inScope(scope, record));
}
