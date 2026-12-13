import { LoadingList } from '../loading/LoadingList';

/** The distributor's loadings, the same list as the Loading page, scoped to one distributor. */
export function LoadingsTab({ distributorId }: { distributorId: string }) {
  return <LoadingList distributorId={distributorId} embedded />;
}
