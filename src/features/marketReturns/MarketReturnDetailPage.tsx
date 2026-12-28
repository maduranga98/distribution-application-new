import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { marketReturnErrorMessage, submitClaim } from '../../data/marketReturnsApi';
import { useMarketReturn } from '../../data/useMarketReturns';
import { formatDateTime, formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  OUTCOME_KEYS,
  REASON_KEYS,
  isClaimOutcome,
  returnActions,
  shortLines,
  type MarketReturn,
} from '../../lib/marketReturns';
import { scopeFor } from '../../lib/scope';
import { Button, Card, EmptyState, PageHeader, Spinner, useToast } from '../../ui';
import { InspectReturnModal } from './InspectReturnModal';
import { ReceiveReturnModal } from './ReceiveReturnModal';
import { ReturnPhotos } from './ReturnPhotos';
import { ReturnStatusBadge } from './StatusBadges';
import { nameOf, useReturnNames, type ReturnNames } from './useReturnNames';

const secondaryLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';
const HEAD = 'px-5 py-2 text-left text-xs font-medium uppercase tracking-wide text-neutral-500';
const NUM = 'px-5 py-2.5 text-right tabular-nums';

/** One market return: photos, lines, history, and the actions its status allows. */
export function MarketReturnDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const row = useMarketReturn(session.companyId, id);
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const customerIds = useMemo(() => (row.status === 'ready' ? [row.value.customerId] : []), [row]);
  const names = useReturnNames(scope, customerIds);
  const settings = useCompanySettings(session.companyId);

  if (row.status === 'loading' || names.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (row.status === 'error' || row.status === 'missing') {
    return (
      <>
        <PageHeader title={t('marketReturns.title')} />
        <Card>
          <EmptyState
            title={t(
              row.status === 'missing'
                ? 'marketReturns.detail.notFound'
                : 'marketReturns.detail.loadError',
            )}
            description={
              row.status === 'error' ? row.message : t('marketReturns.detail.notFoundBody')
            }
            action={
              <Link to="/market-returns" className={secondaryLink}>
                {t('marketReturns.detail.back')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  const approvalValue =
    settings.status === 'ready' ? settings.doc.settings.stockAdjustApprovalValue : 0;
  return (
    <ReturnDetail
      row={row.value}
      names={names}
      companyId={session.companyId}
      approvalValue={approvalValue}
    />
  );
}

function ReturnDetail({
  row,
  names,
  companyId,
  approvalValue,
}: {
  row: MarketReturn;
  names: ReturnNames;
  companyId: string;
  approvalValue: number;
}) {
  const toast = useToast();
  const canInspect = useCan('marketReturn.inspect');
  const canClaim = useCan('claim.submit');
  const [modal, setModal] = useState<'receive' | 'inspect' | null>(null);
  const [claiming, setClaiming] = useState(false);
  const actions = returnActions(row.status);
  const short = shortLines(row.lines);
  const hasClaimLines = row.lines.some((line) => isClaimOutcome(line.outcome));
  const readyToClaim = row.status === 'inspected' && hasClaimLines && canClaim;

  const claim = async () => {
    setClaiming(true);
    try {
      const result = await submitClaim([row.id], '');
      toast.show(
        t(result.alreadyDone ? 'marketReturns.claims.already' : 'marketReturns.claims.submitted', {
          no: result.claimNo,
        }),
        { tone: 'success' },
      );
    } catch (caught) {
      toast.show(marketReturnErrorMessage(caught), { tone: 'error' });
    } finally {
      setClaiming(false);
    }
  };

  const history: { label: string; at: Date | null; extra?: ReactNode }[] = [
    { label: t('marketReturns.history.collected'), at: row.createdAt },
    ...(row.receivedAt ? [{ label: t('marketReturns.history.received'), at: row.receivedAt }] : []),
    ...(row.inspectedAt
      ? [{ label: t('marketReturns.history.inspected'), at: row.inspectedAt }]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={row.returnNo}
        description={`${nameOf(names.customers, row.customerId)} · ${row.date ? formatDate(row.date) : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ReturnStatusBadge status={row.status} />
            <Link to="/market-returns" className={secondaryLink}>
              {t('marketReturns.detail.back')}
            </Link>
            {actions.receive && canInspect && (
              <Button onClick={() => setModal('receive')}>
                {t('marketReturns.action.receive')}
              </Button>
            )}
            {actions.inspect && canInspect && (
              <Button onClick={() => setModal('inspect')}>
                {t('marketReturns.action.inspect')}
              </Button>
            )}
            {readyToClaim && (
              <Button loading={claiming} onClick={() => void claim()}>
                {t('marketReturns.action.submitClaim')}
              </Button>
            )}
          </div>
        }
      />
      <div className="flex flex-col gap-6">
        <Card title={t('marketReturns.detail.summary')}>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Item
              label={t('marketReturns.detail.shop')}
              value={nameOf(names.customers, row.customerId)}
            />
            <Item label={t('marketReturns.detail.rep')} value={nameOf(names.reps, row.repId)} />
            <Item label={t('marketReturns.detail.vehicle')} value={row.vehicleId || '—'} />
            <Item label={t('marketReturns.col.atCost')} value={formatLkr(row.totalAtCost)} />
            <Item label={t('marketReturns.col.atPrice')} value={formatLkr(row.totalAtPrice)} />
            <Item
              label={t('marketReturns.detail.credit')}
              value={
                row.billNo !== ''
                  ? t('marketReturns.detail.onBill', { no: row.billNo })
                  : row.creditTotal > 0
                    ? `${formatLkr(row.creditTotal)} · ${t('marketReturns.detail.creditNote', { no: row.creditNoteNo })}`
                  : t('marketReturns.detail.noCredit')
              }
            />
            {row.claimId && (
              <Item
                label={t('marketReturns.tab.claims')}
                value={
                  <Link
                    to={`/market-returns/claims/${row.claimId}`}
                    className="font-medium hover:underline"
                  >
                    {t('marketReturns.detail.claim', { no: row.claimNo })}
                  </Link>
                }
              />
            )}
            {row.note && <Item label={t('marketReturns.detail.note')} value={row.note} />}
          </dl>
        </Card>

        <Card title={t('marketReturns.detail.lines')} flush>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-100">
                <tr>
                  <th className={HEAD}>{t('marketReturns.line.product')}</th>
                  <th className={HEAD}>{t('marketReturns.line.reason')}</th>
                  <th className={HEAD}>{t('marketReturns.line.batch')}</th>
                  <th className={`${HEAD} text-right`}>{t('marketReturns.line.collected')}</th>
                  <th className={`${HEAD} text-right`}>{t('marketReturns.line.received')}</th>
                  <th className={HEAD}>{t('marketReturns.line.outcome')}</th>
                  <th className={`${HEAD} text-right`}>{t('marketReturns.line.credit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {row.lines.map((line, index) => (
                  <tr key={index}>
                    <td className="px-5 py-2.5 font-medium text-neutral-900">
                      {line.name || names.products.get(line.productId)?.name || line.productId}
                    </td>
                    <td className="px-5 py-2.5">{t(REASON_KEYS[line.reason])}</td>
                    <td className="px-5 py-2.5 text-neutral-600">
                      {[line.batchNo, line.expiryDate && formatDate(line.expiryDate)]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className={NUM}>{line.qty}</td>
                    <td className={NUM}>
                      {line.receivedQty === null ? '—' : line.receivedQty}
                      {line.receivedQty !== null && line.receivedQty < line.qty && (
                        <span className="ml-2 text-xs font-medium text-amber-700">
                          {t('marketReturns.detail.shortFlag', {
                            count: line.qty - line.receivedQty,
                          })}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-2.5">
                      {line.outcome ? t(OUTCOME_KEYS[line.outcome]) : '—'}
                    </td>
                    <td className={NUM}>
                      {line.creditAmount > 0 ? formatLkr(line.creditAmount) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {short.length > 0 && (
            <p className="border-t border-neutral-100 px-5 py-3 text-sm text-amber-700">
              {t('marketReturns.detail.shortFlag', {
                count: short.reduce((sum, line) => sum + line.qty - (line.receivedQty ?? 0), 0),
              })}
            </p>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title={t('marketReturns.detail.photos')}>
            <ReturnPhotos
              paths={[
                ...row.photoPaths,
                ...row.lines.map((line) => line.photoPath).filter(Boolean),
              ]}
            />
          </Card>
          <Card title={t('marketReturns.detail.history')}>
            <ol className="flex flex-col gap-3 text-sm">
              {history.map((entry) => (
                <li key={entry.label} className="flex justify-between gap-3">
                  <span className="text-neutral-900">{entry.label}</span>
                  <span className="text-neutral-500">
                    {entry.at ? formatDateTime(entry.at) : '—'}
                  </span>
                </li>
              ))}
              {row.claimNo && (
                <li className="text-neutral-900">
                  {t('marketReturns.history.claimed', { no: row.claimNo })}
                </li>
              )}
            </ol>
          </Card>
        </div>
      </div>

      <ReceiveReturnModal
        row={modal === 'receive' ? row : null}
        names={names}
        onClose={() => setModal(null)}
      />
      <InspectReturnModal
        row={modal === 'inspect' ? row : null}
        companyId={companyId}
        distributorId={row.distributorId}
        approvalValue={approvalValue}
        names={names}
        onClose={() => setModal(null)}
      />
    </>
  );
}

function Item({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-neutral-900">{value}</dd>
    </div>
  );
}
