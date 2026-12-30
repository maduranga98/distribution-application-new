import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { marketReturnErrorMessage, submitClaim } from '../../data/marketReturnsApi';
import { useDistributors } from '../../data/useDistributors';
import { useMarketClaims, useMarketReturns } from '../../data/useMarketReturns';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { countByStatus, isClaimOutcome, openClaims, totalStuck } from '../../lib/marketReturns';
import { scopeFor } from '../../lib/scope';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  StatCard,
  Tabs,
  useToast,
} from '../../ui';
import { ClaimsTable } from './ClaimsTable';
import { MarketReturnsTable } from './MarketReturnsTable';
import { useReturnNames } from './useReturnNames';

const STAGES = ['collected', 'received', 'inspected', 'claimed', 'settled', 'rejected'] as const;
/** Most returns one claim carries (the function's limit). */
const CLAIM_BATCH = 50;

/**
 * Market returns: the stages as tabs (Collected to Settled), then Claims. Filters,
 * totals at cost and price and CSV live in the table; the stat cards show the stock
 * waiting in the returns area and the claims still open.
 */
export function MarketReturnsPage() {
  const session = useReadySession();
  const toast = useToast();
  const canClaim = useCan('claim.submit');
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const [tab, setTab] = useState<string>(session.role === 'distributor' ? 'collected' : 'claims');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const returns = useMarketReturns(session.companyId, scope);
  const claims = useMarketClaims(session.companyId, scope);
  const rows = useMemo(() => (returns.status === 'ready' ? returns.rows : []), [returns]);
  const customerIds = useMemo(() => rows.map((row) => row.customerId), [rows]);
  const names = useReturnNames(scope, customerIds);
  const isStaff = session.role !== 'distributor';
  const distributors = useDistributors(isStaff ? session.companyId : null);
  const distributorNames = useMemo(
    () =>
      isStaff
        ? new Map(
            distributors.status === 'ready'
              ? distributors.distributors.map((item) => [item.id, item.name])
              : [],
          )
        : undefined,
    [isStaff, distributors],
  );

  const counts = useMemo(() => countByStatus(rows), [rows]);
  const open = useMemo(() => openClaims(claims.status === 'ready' ? claims.rows : []), [claims]);
  const claimable = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.status === 'inspected' && row.lines.some((line) => isClaimOutcome(line.outcome)),
      ),
    [rows],
  );

  if (!scope) {
    return (
      <>
        <PageHeader title={t('marketReturns.title')} />
        <Card>
          <EmptyState
            title={t('marketReturns.noDistributor.title')}
            description={t('marketReturns.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const loading = returns.status === 'loading' || names.loading;
  const error = returns.status === 'error' ? returns.message : undefined;

  const submit = async () => {
    setBusy(true);
    try {
      const result = await submitClaim(
        claimable.slice(0, CLAIM_BATCH).map((row) => row.id),
        '',
      );
      toast.show(t('marketReturns.claims.submitted', { no: result.claimNo }), { tone: 'success' });
      setConfirming(false);
    } catch (caught) {
      toast.show(marketReturnErrorMessage(caught), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const items = [
    ...STAGES.map((stage) => ({
      value: stage,
      label: `${t(`marketReturns.tab.${stage}`)} (${counts[stage]})`,
      content: (
        <Card flush>
          <MarketReturnsTable
            rows={rows}
            status={stage}
            names={names}
            loading={loading}
            error={error}
          />
        </Card>
      ),
    })),
    {
      value: 'claims',
      label: `${t('marketReturns.tab.claims')} (${claims.status === 'ready' ? claims.rows.length : 0})`,
      content: (
        <Card flush>
          <ClaimsTable
            rows={claims.status === 'ready' ? claims.rows : []}
            distributorNames={distributorNames}
            loading={claims.status === 'loading'}
            error={claims.status === 'error' ? claims.message : undefined}
          />
        </Card>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('marketReturns.title')}
        description={t('marketReturns.description')}
        actions={
          canClaim && claimable.length > 0 ? (
            <Button onClick={() => setConfirming(true)}>
              {t('marketReturns.claims.submitAll', {
                count: Math.min(claimable.length, CLAIM_BATCH),
              })}
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label={t('marketReturns.stat.stuck')}
            value={formatLkr(totalStuck(rows))}
            hint={t('marketReturns.stat.stuckHint')}
            loading={loading}
          />
          <StatCard
            label={t('marketReturns.stat.openClaims')}
            value={open.length}
            hint={t('marketReturns.stat.openClaimsHint', {
              value: formatLkr(open.reduce((sum, claim) => sum + claim.totalValue, 0)),
            })}
            loading={claims.status === 'loading'}
          />
          <StatCard
            label={t('marketReturns.stat.toInspect')}
            value={counts.collected + counts.received}
            hint={t('marketReturns.stat.toInspectHint')}
            loading={loading}
          />
        </div>
        <Tabs
          aria-label={t('marketReturns.tabs.label')}
          items={items}
          value={tab}
          onChange={setTab}
        />
      </div>
      <ConfirmDialog
        open={confirming}
        title={t('marketReturns.claims.confirm.title')}
        message={t('marketReturns.claims.confirm.body', {
          count: Math.min(claimable.length, CLAIM_BATCH),
        })}
        confirmLabel={t('marketReturns.claims.confirm.action')}
        loading={busy}
        onConfirm={() => void submit()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
