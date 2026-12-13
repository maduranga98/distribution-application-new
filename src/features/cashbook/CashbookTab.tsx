import { useReadySession } from '../../app/session-context';
import { CashbookView } from './CashbookView';

/**
 * A distributor's cash book for a tab of its profile. Takes only the distributor
 * id, so one registry line adds it. A distributor sees its own whatever id is passed.
 */
export function CashbookTab({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const own =
    session.role === 'distributor' ? (session.distributorId ?? distributorId) : distributorId;
  return <CashbookView distributorId={own} />;
}
