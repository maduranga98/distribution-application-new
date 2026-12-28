import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useTeamUsers } from '../../data/useTeamUsers';
import { useVehicles } from '../../data/useVehicles';
import type { CompanyDoc } from '../../lib/settings';
import { scopeFor, type Scope } from '../../lib/scope';
import type { Vehicle } from '../../lib/vehicles';
import { useGrnNames } from '../grn/useGrnNames';

export type LoadingNames = {
  /** The vehicles in scope, by registration. */
  vehicles: readonly Vehicle[];
  vehicleNames: ReadonlyMap<string, string>;
  /** Active reps who can take a vehicle out, by name. */
  reps: readonly { uid: string; name: string; distributorId: string | null }[];
  /** Rep uid -> display name. */
  repNames: ReadonlyMap<string, string>;
  /** Distributor id -> name. A distributor user sees only its own. */
  distributors: ReadonlyMap<string, string>;
  distributorDetails: ReadonlyMap<string, { phone: string; address: string }>;
  company: CompanyDoc | null;
  loading: boolean;
  error: string | null;
};

/**
 * Names for the loading screens: vehicles, reps, distributors and the company
 * profile. `distributorId` narrows vehicles and reps to one distributor (a
 * distributor's own screens, and a distributor's profile tab); null shows all.
 */
export function useLoadingNames(distributorId: string | null): LoadingNames {
  const session = useReadySession();
  const grnNames = useGrnNames();
  const scope = useMemo<Scope | null>(
    () =>
      distributorId !== null
        ? { kind: 'distributor', distributorId }
        : scopeFor(session.role, session.distributorId),
    [distributorId, session.role, session.distributorId],
  );
  const vehicles = useVehicles(session.companyId, scope);
  const users = useTeamUsers(session.companyId, scope);

  return useMemo(() => {
    const vehicleRows = vehicles.status === 'ready' ? vehicles.rows : [];
    const failed = [vehicles, users].find((state) => state.status === 'error');
    return {
      vehicles: vehicleRows,
      vehicleNames: new Map(vehicleRows.map((vehicle) => [vehicle.id, vehicle.registrationNo])),
      reps:
        users.status === 'ready'
          ? users.rows
              .filter((user) => user.role === 'rep' && user.active)
              .map((user) => ({ uid: user.uid, name: user.displayName, distributorId: user.distributorId }))
              .sort((a, b) => a.name.localeCompare(b.name))
          : [],
      repNames: new Map(
        users.status === 'ready'
          ? users.rows.filter((user) => user.role === 'rep').map((user) => [user.uid, user.displayName])
          : [],
      ),
      distributors: grnNames.distributors,
      distributorDetails: grnNames.distributorDetails,
      company: grnNames.company,
      loading: vehicles.status === 'loading' || users.status === 'loading' || grnNames.loading,
      error: failed && 'message' in failed ? failed.message : grnNames.error,
    };
  }, [vehicles, users, grnNames]);
}
