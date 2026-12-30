import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useDistributor } from '../../data/useDistributors';
import { useMarketClaim, useMarketReturns } from '../../data/useMarketReturns';
import { formatDate, formatDateTime } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { REASON_KEYS } from '../../lib/marketReturns';
import { scopeFor } from '../../lib/scope';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../../ui';
import { DecideClaimModal } from './DecideClaimModal';
import { ReturnPhotos } from './ReturnPhotos';
import { ClaimStatusBadge } from './StatusBadges';
import { useReturnNames } from './useReturnNames';

const secondaryLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';
const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const NUM = 'px-5 py-2.5 text-right tabular-nums';

/**
 * One claim to the company: its items, the company's decision and credit note
 * once made, and a printable claim form with the photos of the returns in it.
 */
export function ClaimDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const claim = useMarketClaim(session.companyId, id);
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const returns = useMarketReturns(session.companyId, scope);
  const names = useReturnNames(scope, []);
  const canDecide = useCan('claim.decide');
  const [deciding, setDeciding] = useState(false);
  const distributor = useDistributor(
    session.companyId,
    claim.status === 'ready' ? claim.value.distributorId : null,
  );

  if (claim.status === 'loading' || returns.status === 'loading' || names.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (claim.status === 'error' || claim.status === 'missing') {
    return (
      <>
        <PageHeader title={t('marketReturns.claims.title')} />
        <Card>
          <EmptyState
            title={t(
              claim.status === 'missing'
                ? 'marketReturns.claim.notFound'
                : 'marketReturns.claim.loadError',
            )}
            description={claim.status === 'error' ? claim.message : undefined}
            action={
              <Link to="/market-returns" className={secondaryLink}>
                {t('marketReturns.claim.back')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  const data = claim.value;
  const included =
    returns.status === 'ready' ? returns.rows.filter((row) => data.returnIds.includes(row.id)) : [];
  const photos = included.flatMap((row) => [
    ...row.photoPaths,
    ...row.lines.map((line) => line.photoPath).filter(Boolean),
  ]);
  const decided = data.decidedAt !== null || data.status !== 'submitted';
  const supplier = distributor.status === 'ready' ? distributor.distributor : null;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={t('marketReturns.claim.title', { no: data.claimNo })}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <ClaimStatusBadge status={data.status} />
              {canDecide && data.status === 'submitted' && supplier && (
                <Button onClick={() => setDeciding(true)}>
                  {t('marketReturns.decide.action')}
                </Button>
              )}
              <Link to="/market-returns" className={secondaryLink}>
                {t('marketReturns.claim.back')}
              </Link>
              <Button variant="secondary" onClick={() => window.print()}>
                {t('marketReturns.claim.print')}
              </Button>
            </div>
          }
        />
      </div>

      <div className="flex flex-col gap-6">
        <h1 className="hidden text-xl font-semibold print:block">
          {t('marketReturns.claim.formTitle')} · {data.claimNo}
        </h1>
        <Card title={t('marketReturns.claim.summary')}>
          <dl className="grid gap-4 text-sm sm:grid-cols-4">
            <Item label={t('marketReturns.claim.distributor')} value={supplier?.name ?? '—'} />
            <Item
              label={t('marketReturns.claim.submittedAt')}
              value={data.submittedAt ? formatDateTime(data.submittedAt) : '—'}
            />
            <Item label={t('marketReturns.claim.claimed')} value={formatLkr(data.totalValue)} />
            <Item label={t('marketReturns.detail.note')} value={data.note || '—'} />
          </dl>
        </Card>

        <Card title={t('marketReturns.claim.decision')}>
          {decided ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-4">
              <Item
                label={t('marketReturns.claim.decidedAt')}
                value={data.decidedAt ? formatDateTime(data.decidedAt) : '—'}
              />
              <Item
                label={t('marketReturns.claim.approvedValue')}
                value={data.approvedValue === null ? '—' : formatLkr(data.approvedValue)}
              />
              <Item label={t('marketReturns.claim.creditNote')} value={data.creditNoteNo || '—'} />
              <Item
                label={t('marketReturns.claim.decisionNote')}
                value={data.decisionNote || '—'}
              />
            </dl>
          ) : (
            <p className="text-sm text-neutral-500">{t('marketReturns.claim.undecided')}</p>
          )}
        </Card>

        <Card title={t('marketReturns.claim.lines')} flush>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-100">
                <tr>
                  <th className={HEAD}>{t('marketReturns.line.product')}</th>
                  <th className={HEAD}>{t('marketReturns.line.reason')}</th>
                  <th className={HEAD}>{t('marketReturns.line.batch')}</th>
                  <th className={`${HEAD} text-right`}>{t('marketReturns.col.items')}</th>
                  <th className={`${HEAD} text-right`}>{t('marketReturns.claim.col.value')}</th>
                  {decided && (
                    <>
                      <th className={`${HEAD} text-right`}>
                        {t('marketReturns.claim.col.approvedQty')}
                      </th>
                      <th className={`${HEAD} text-right`}>
                        {t('marketReturns.claim.col.credit')}
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {data.lines.map((line, index) => (
                  <tr key={index}>
                    <td className="px-5 py-2.5 font-medium text-neutral-900">
                      {names.products.get(line.productId)?.name ?? line.productId}
                    </td>
                    <td className="px-5 py-2.5">{t(REASON_KEYS[line.reason])}</td>
                    <td className="px-5 py-2.5 text-neutral-600">{line.batchNo || '—'}</td>
                    <td className={NUM}>{line.qty}</td>
                    <td className={NUM}>{formatLkr(line.claimValue)}</td>
                    {decided && (
                      <>
                        <td className={NUM}>{line.approvedQty ?? '—'}</td>
                        <td className={NUM}>
                          {line.approvedValue === null ? '—' : formatLkr(line.approvedValue)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-neutral-200">
                <tr>
                  <td colSpan={4} className="px-5 py-2.5 text-right font-medium">
                    {t('marketReturns.claim.claimed')}
                  </td>
                  <td className={`${NUM} font-semibold`}>{formatLkr(data.totalValue)}</td>
                  {decided && (
                    <>
                      <td />
                      <td className={`${NUM} font-semibold`}>
                        {data.approvedValue === null ? '—' : formatLkr(data.approvedValue)}
                      </td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>

        <Card title={t('marketReturns.claim.returns')}>
          <ul className="flex flex-col gap-1 text-sm">
            {data.returnIds.map((returnId) => {
              const row = included.find((item) => item.id === returnId);
              return (
                <li key={returnId}>
                  <Link to={`/market-returns/${returnId}`} className="font-medium hover:underline">
                    {returnId}
                  </Link>
                  {row?.date && (
                    <span className="ml-2 text-neutral-500">{formatDate(row.date)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={t('marketReturns.detail.photos')}>
          <ReturnPhotos paths={photos} />
        </Card>

        <div className="mt-8 hidden grid-cols-2 gap-12 print:grid">
          <div className="border-t border-neutral-400 pt-2 text-sm">
            {t('marketReturns.claim.signature')}
          </div>
        </div>
      </div>
      {deciding && supplier && (
        <DecideClaimModal
          claim={data}
          distributor={supplier}
          companyId={session.companyId}
          products={names.products}
          onClose={() => setDeciding(false)}
        />
      )}
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-neutral-900">{value}</dd>
    </div>
  );
}
