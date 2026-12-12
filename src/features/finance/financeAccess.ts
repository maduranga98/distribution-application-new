import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import type { AuditActor } from '../../data/audit';
import { scopeFor, type Scope } from '../../lib/scope';
import type { PartyType } from '../../lib/financeSources';
import type { Payment } from '../../lib/payments';

export type FinanceAccess = {
  companyId: string;
  /** Null when the user is a distributor without a distributor claim: nothing may be read. */
  scope: Scope | null;
  /** The distributor to filter by, or null for company staff. */
  distributorId: string | null;
  actor: AuditActor;
  direct: boolean;
  isOwner: boolean;
  isDistributor: boolean;
  /** Owner and manager may record a distributor's payment (principal mode only). */
  canRecord: boolean;
  /** Only the owner adds manual adjustments and recalculates a balance. */
  canAdjust: boolean;
  /** Whether this user may bank, bounce or cancel the payment. */
  canChangeStatus: (payment: Pick<Payment, 'type'>) => boolean;
  /** Whether this user may open the statement of a party type. */
  canSeeParty: (partyType: PartyType) => boolean;
};

/** What the signed-in user may see and do in the finance screens. */
export function useFinanceAccess(): FinanceAccess {
  const session = useReadySession();
  const canCreate = useCan('payment.create');
  return useMemo(() => {
    const scope = scopeFor(session.role, session.distributorId);
    const direct = session.company.mode === 'direct';
    const isDistributor = session.role === 'distributor';
    const staff = session.role === 'owner' || session.role === 'manager';
    return {
      companyId: session.companyId,
      scope,
      distributorId: scope?.kind === 'distributor' ? scope.distributorId : null,
      actor: {
        uid: session.user.uid,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.role,
      },
      direct,
      isOwner: session.role === 'owner',
      isDistributor,
      canRecord: canCreate && staff && !direct,
      canAdjust: session.role === 'owner',
      canChangeStatus: (payment) => staff || (isDistributor && payment.type === 'customer'),
      canSeeParty: (partyType) => (partyType === 'distributor' ? !direct : true),
    };
  }, [session, canCreate]);
}
