import { areaAllows } from '../lib/accessAreas';
import { can, type Action } from '../lib/permissions';
import { useAuth } from './auth-context';

/** Whether the signed-in user's role may perform `action` (see src/lib/permissions.ts). */
export function useCan(action: Action): boolean {
  const { claims } = useAuth();
  return can(claims?.role ?? null, action) && areaAllows(claims?.off, action);
}
