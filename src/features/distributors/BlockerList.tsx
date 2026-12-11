import { t } from '../../lib/i18n';
import type { DeactivationBlocker } from '../../lib/distributors';
import { formatLkr } from '../../lib/money';

/** Why a distributor cannot be deactivated, one line per reason. */
export function BlockerList({ blockers }: { blockers: readonly DeactivationBlocker[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-neutral-700">
      {blockers.map((blocker) =>
        blocker.kind === 'balance' ? (
          <li key="balance">
            {t('distributors.deactivate.blockedBalance', { amount: formatLkr(blocker.balance) })}
          </li>
        ) : (
          <li key="orders">{t('distributors.deactivate.blockedOrders')}</li>
        ),
      )}
    </ul>
  );
}
