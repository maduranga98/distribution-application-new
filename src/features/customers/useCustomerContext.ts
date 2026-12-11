import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import type { AuditActor } from '../../data/audit';
import { useCompanySettings } from '../../data/useCompanySettings';
import {
  customerAccess,
  creatorDistributorId,
  type CustomerAccess,
} from '../../lib/customerAccess';
import { scopeFor, type Scope } from '../../lib/scope';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import type { CompanyMode, Role } from '../../lib/access';

export type CustomerContext = {
  companyId: string;
  role: Role;
  mode: CompanyMode;
  /** The distributorId claim of the signed-in user, if any. */
  claimDistributorId: string | null;
  /** The signed-in user's own scope: their distributor, or the whole company for staff. */
  scope: Scope | null;
  actor: AuditActor;
  access: CustomerAccess;
  /** The distributor new customers belong to (claims only), or null when the user cannot create. */
  creatorId: string | null;
  /** Payment terms from settings, used as the default credit days of a new shop. */
  defaultCreditDays: number;
};

/** Who is looking at customers, what they may do, and the company defaults. */
export function useCustomerContext(): CustomerContext {
  const session = useReadySession();
  const settings = useCompanySettings(session.companyId);
  const { role, distributorId, company, user } = session;

  const scope = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  const actor = useMemo<AuditActor>(
    () => ({ uid: user.uid, email: user.email, displayName: user.displayName, role }),
    [user.uid, user.email, user.displayName, role],
  );
  const access = useMemo(
    () => customerAccess(role, company.mode, company.companySeesShopData),
    [role, company.mode, company.companySeesShopData],
  );

  return {
    companyId: session.companyId,
    role,
    mode: company.mode,
    claimDistributorId: distributorId,
    scope,
    actor,
    access,
    creatorId: creatorDistributorId(role, company.mode, distributorId),
    defaultCreditDays:
      settings.status === 'ready'
        ? settings.doc.settings.defaultPaymentTermsDays
        : SETTINGS_DEFAULTS.defaultPaymentTermsDays,
  };
}
