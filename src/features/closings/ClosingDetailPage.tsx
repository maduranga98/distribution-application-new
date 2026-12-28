import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useClosing } from '../../data/useClosings';
import { useCheques } from '../../data/usePayments';
import { formatDateTime, formatDate } from '../../lib/dates';
import { closingActions, type Closing, type Totals } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { scopeFor } from '../../lib/scope';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../../ui';
import { AdjustClosingModal } from './AdjustClosingModal';
import { CashCard, ChequesCard, StockCard } from './ClosingCards';
import { ClosingStatusBadge, DifferenceBadge } from './ClosingStatusBadge';
import { DayCards } from './DayCards';
import { ReviewClosingModal } from './ReviewClosingModal';
import { productName, useClosingNames, type ClosingNames } from './useClosingNames';

const secondaryLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';

/** One closing: stock, cash and cheques, each with expected, declared and difference. */
export function ClosingDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const closing = useClosing(session.companyId, id);
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const names = useClosingNames(scope);

  if (closing.status === 'loading' || names.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (closing.status === 'error' || closing.status === 'missing') {
    return (
      <>
        <PageHeader title={t('closings.title')} />
        <Card>
          <EmptyState
            title={t(
              closing.status === 'missing'
                ? 'closings.detail.notFound'
                : 'closings.detail.loadError',
            )}
            description={
              closing.status === 'error' ? closing.message : t('closings.detail.notFoundBody')
            }
            action={
              <Link to="/closings" className={secondaryLink}>
                {t('closings.detail.back')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  return <ClosingDetail closing={closing.value} names={names} />;
}

type Dialog = 'approve' | 'reject' | 'adjust' | null;

function ClosingDetail({ closing, names }: { closing: Closing; names: ClosingNames }) {
  const session = useReadySession();
  const canReview = useCan('closing.review');
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const cheques = useCheques(session.companyId, scope);
  const [dialog, setDialog] = useState<Dialog>(null);
  const actions = closingActions(closing);
  // Only the distributor of the closing corrects counts; owner and manager approve or reject.
  const canAdjust = actions.canAdjust && session.role === 'distributor';

  return (
    <>
      <PageHeader
        title={t('closings.detail.title', {
          date: closing.date ? formatDate(closing.date) : '—',
        })}
        description={t('closings.detail.subtitle', {
          vehicle: names.vehicles.get(closing.vehicleId) ?? closing.vehicleId,
          rep: names.reps.get(closing.repId) ?? closing.repId,
        })}
        actions={
          <>
            <ClosingStatusBadge status={closing.status} />
            <DifferenceBadge closing={closing} />
            {canReview && actions.canReject && (
              <Button variant="secondary" onClick={() => setDialog('reject')}>
                {t('closings.action.reject')}
              </Button>
            )}
            {canReview && canAdjust && (
              <Button variant="secondary" onClick={() => setDialog('adjust')}>
                {t('closings.action.adjust')}
              </Button>
            )}
            {canReview && actions.canApprove && (
              <Button onClick={() => setDialog('approve')}>{t('closings.action.approve')}</Button>
            )}
          </>
        }
      />

      <div className="flex max-w-4xl flex-col gap-4">
        {closing.expected === null && closing.status !== 'rejected' && (
          <p
            role="status"
            className="rounded-xl border border-accent-200 bg-accent-50 px-5 py-4 text-sm text-accent-700"
          >
            {t('closings.detail.pending')}
          </p>
        )}
        {closing.status === 'rejected' && (
          <div
            role="status"
            className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800"
          >
            <p className="font-medium">{t('closings.detail.rejectedTitle')}</p>
            {closing.reviewNote !== '' && <p className="mt-1">{closing.reviewNote}</p>}
          </div>
        )}
        {closing.status === 'approved' && closing.hasSurplus && (
          <p
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
          >
            {t('closings.detail.surplus')}
          </p>
        )}

        {closing.summary && <DayCards summary={closing.summary} names={names} />}
        <StockCard closing={closing} names={names} />
        <CashCard closing={closing} />
        <ChequesCard
          closing={closing}
          cheques={cheques.status === 'ready' ? cheques.rows : []}
          loading={cheques.status === 'loading'}
          error={cheques.status === 'error' ? cheques.message : undefined}
        />
        <NotesCard closing={closing} names={names} />
      </div>

      <ReviewClosingModal
        mode={dialog === 'approve' || dialog === 'reject' ? dialog : null}
        closingId={closing.id}
        onClose={() => setDialog(null)}
      />
      <AdjustClosingModal
        closing={dialog === 'adjust' ? closing : null}
        names={names}
        onClose={() => setDialog(null)}
      />
    </>
  );
}

function summary(totals: Totals, names: ClosingNames): string {
  const stock = totals.stock
    .filter((line) => line.qty > 0)
    .map((line) => `${productName(names, line.productId)} ${line.qty}`)
    .join(', ');
  return [stock, formatLkr(totals.cash), formatLkr(totals.cheques)].filter(Boolean).join(' · ');
}

function Note({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-neutral-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap text-neutral-900">{children}</dd>
    </div>
  );
}

/** The rep's note, the reviewer's note and every correction with both values. */
function NotesCard({ closing, names }: { closing: Closing; names: ClosingNames }) {
  const empty = closing.repNote === '' && closing.reviewNote === '' && closing.history.length === 0;
  return (
    <Card title={t('closings.detail.notes')}>
      {empty ? (
        <p className="text-sm text-neutral-500">{t('closings.detail.noNotes')}</p>
      ) : (
        <dl className="flex flex-col gap-4 text-sm">
          {closing.repNote !== '' && (
            <Note label={t('closings.detail.repNote')}>{closing.repNote}</Note>
          )}
          {closing.reviewNote !== '' && closing.status !== 'rejected' && (
            <Note label={t('closings.detail.reviewNote')}>{closing.reviewNote}</Note>
          )}
          {closing.history.length > 0 && (
            <div>
              <dt className="text-neutral-500">{t('closings.detail.history')}</dt>
              <dd className="mt-1 flex flex-col gap-3">
                {closing.history.map((entry, index) => (
                  <div key={index} className="rounded-lg bg-neutral-50 px-4 py-3">
                    <p className="font-medium text-neutral-900">
                      {t('closings.detail.historyEntry', {
                        when: entry.at ? formatDateTime(entry.at) : '—',
                        note: entry.note,
                      })}
                    </p>
                    <p className="mt-1 text-neutral-600">
                      {t('closings.detail.historyBefore', {
                        summary: summary(entry.before, names),
                      })}
                    </p>
                    <p className="text-neutral-600">
                      {t('closings.detail.historyAfter', { summary: summary(entry.after, names) })}
                    </p>
                  </div>
                ))}
              </dd>
            </div>
          )}
        </dl>
      )}
    </Card>
  );
}
