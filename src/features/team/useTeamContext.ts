import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { scopeFor, type Scope } from '../../lib/scope';
import type { Actor } from '../../lib/teamUsers';

/** Who is looking and what they may see, from the session claims. */
export function useTeamContext() {
  const session = useReadySession();
  const { role, distributorId } = session;
  const scope: Scope | null = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  const actor: Actor = useMemo(
    () => ({ uid: session.user.uid, role, distributorId }),
    [session.user.uid, role, distributorId],
  );
  return {
    companyId: session.companyId,
    companyName: session.company.name,
    mode: session.company.mode,
    role,
    scope,
    actor,
  };
}
