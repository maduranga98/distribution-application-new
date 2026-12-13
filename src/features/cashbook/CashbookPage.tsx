import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { useDistributors } from '../../data/useDistributors';
import { t } from '../../lib/i18n';
import { Card, EmptyState, PageHeader, Select, Spinner } from '../../ui';
import { CashbookView } from './CashbookView';

/**
 * The cash book. A distributor sees its own; an owner or manager picks a
 * distributor and reads it.
 */
export function CashbookPage() {
  const session = useReadySession();
  const staff = session.role === 'owner' || session.role === 'manager';
  const distributors = useDistributors(staff ? session.companyId : null);
  const [picked, setPicked] = useState('');

  const options = useMemo(
    () =>
      distributors.status === 'ready'
        ? distributors.distributors.map((item) => ({ value: item.id, label: item.name }))
        : [],
    [distributors],
  );
  const distributorId = staff ? picked || (options[0]?.value ?? '') : (session.distributorId ?? '');

  return (
    <>
      <PageHeader
        title={t('cashbook.title')}
        description={t('cashbook.description')}
        actions={
          staff && options.length > 1 ? (
            <Select
              aria-label={t('cashbook.distributor')}
              options={options}
              value={distributorId}
              onChange={(event) => setPicked(event.target.value)}
              className="w-56"
            />
          ) : undefined
        }
      />
      {staff && distributors.status === 'loading' ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : distributorId === '' ? (
        <Card>
          <EmptyState
            title={t('cashbook.noDistributor.title')}
            description={t('cashbook.noDistributor.body')}
          />
        </Card>
      ) : (
        <CashbookView key={distributorId} distributorId={distributorId} />
      )}
    </>
  );
}
