import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useClosings, useLoadingsOn, useRepShortages } from '../../data/useClosings';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributors } from '../../data/useDistributors';
import { todayColombo } from '../../lib/dates';
import { notYetClosed } from '../../lib/closings';
import { t } from '../../lib/i18n';
import { scopeFor } from '../../lib/scope';
import { Card, EmptyState, PageHeader } from '../../ui';
import { ClosingsTable } from './ClosingsTable';
import { ShortagesTable } from './ShortagesTable';
import { ShortagesTile } from './ShortagesTile';
import { useClosingNames } from './useClosingNames';

/**
 * Day closings: a strip of vehicles loaded today with no closing yet, the
 * shortages tile, and the table of closings with its filters.
 */
export function ClosingsPage() {
  const session = useReadySession();
  const canReview = useCan('closing.review');
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const staff = session.role === 'owner' || session.role === 'manager';
  const today = todayColombo();
  const [showShortages, setShowShortages] = useState(false);

  const closings = useClosings(session.companyId, scope);
  const shortages = useRepShortages(session.companyId, scope);
  const loadings = useLoadingsOn(session.companyId, scope, today);
  const names = useClosingNames(scope);
  const settings = useCompanySettings(session.companyId);
  const distributors = useDistributors(staff ? session.companyId : null);

  const distributorNames = useMemo(
    () =>
      staff && distributors.status === 'ready'
        ? new Map(distributors.distributors.map((item) => [item.id, item.name]))
        : undefined,
    [staff, distributors],
  );
  const approvalValue =
    settings.status === 'ready' ? settings.doc.settings.stockAdjustApprovalValue : 0;

  const missing = useMemo(
    () =>
      closings.status === 'ready' && loadings.status === 'ready'
        ? notYetClosed(loadings.rows, closings.rows, today)
        : [],
    [closings, loadings, today],
  );

  if (!scope) {
    return (
      <>
        <PageHeader title={t('closings.title')} />
        <Card>
          <EmptyState
            title={t('closings.noDistributor.title')}
            description={t('closings.noDistributor.body')}
          />
        </Card>
      </>
    );
  }

  const loading = closings.status === 'loading' || names.loading;
  const error = closings.status === 'error' ? closings.message : (names.error ?? undefined);
  const shortageRows = shortages.status === 'ready' ? shortages.rows : null;

  return (
    <>
      <PageHeader title={t('closings.title')} description={t('closings.description')} />
      <div className="flex flex-col gap-6">
        {missing.length > 0 && (
          <section
            aria-label={t('closings.notClosed.title')}
            className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4"
          >
            <h2 className="text-sm font-semibold text-amber-900">
              {t('closings.notClosed.title')}
            </h2>
            <p className="mt-0.5 text-sm text-amber-900/80">{t('closings.notClosed.body')}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {missing.map((vehicleId) => (
                <li
                  key={vehicleId}
                  className="rounded-full bg-white px-3 py-1 text-sm font-medium text-neutral-900 ring-1 ring-amber-200"
                >
                  {names.vehicles.get(vehicleId) ?? vehicleId}
                </li>
              ))}
            </ul>
          </section>
        )}

        <ShortagesTile
          rows={shortageRows}
          expanded={showShortages}
          onToggle={() => setShowShortages((value) => !value)}
        />
        {showShortages && (
          <Card flush title={t('shortages.title')}>
            <ShortagesTable
              rows={shortageRows ?? []}
              names={names}
              loading={shortages.status === 'loading' || names.loading}
              error={shortages.status === 'error' ? shortages.message : undefined}
              role={session.role}
              canResolve={canReview}
              approvalValue={approvalValue}
            />
          </Card>
        )}

        <Card flush>
          <ClosingsTable
            rows={closings.status === 'ready' ? closings.rows : []}
            names={names}
            loading={loading}
            error={error}
            distributorNames={distributorNames}
          />
        </Card>
      </div>
    </>
  );
}
