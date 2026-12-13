import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { t } from '../../lib/i18n';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import { Button, EmptyState, PageHeader, Spinner, Tabs, type TabItem } from '../../ui';
import { BillsTab, CustomersTab, OrdersTab, PaymentsTab } from './ActivityTabs';
import { CreateLoginModal } from './CreateLoginModal';
import { ChequesPage } from '../finance/ChequesPage';
import { CreditTab } from './CreditTab';
import { DeactivateDialog } from './DeactivateDialog';
import { DistributorFormModal } from './DistributorFormModal';
import { LoadingList } from '../loading/LoadingList';
import { OverviewTab } from './OverviewTab';
import { ReactivateDialog } from './ReactivateDialog';
import { StatusBadge } from './StatusBadge';
import { UsersTab } from './UsersTab';

type Dialog = 'edit' | 'login' | 'deactivate' | 'reactivate' | null;

function BackLink() {
  return (
    <Link
      to="/distributors"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('distributors.detail.back')}
    </Link>
  );
}

export function DistributorDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const canWrite = useCan('masterData.write');
  const canCreateUsers = useCan('user.create');
  const canReadLoadings = useCan('loading.read');
  const canReadReports = useCan('report.read');
  const canReadPayments = useCan('payment.read');
  const state = useDistributor(session.companyId, id);
  const list = useDistributors(session.companyId);
  const settings = useCompanySettings(session.companyId);
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>(null);

  if (state.status === 'loading') {
    return (
      <div className="flex justify-center py-24 text-neutral-500">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <>
        <BackLink />
        <EmptyState title={t('distributors.detail.error')} description={state.message} />
      </>
    );
  }
  if (state.status === 'missing') {
    return (
      <>
        <BackLink />
        <EmptyState
          title={t('distributors.detail.notFoundTitle')}
          description={t('distributors.detail.notFoundBody')}
        />
      </>
    );
  }

  const { distributor } = state;
  const showShops = settings.status === 'ready' && settings.doc.settings.companySeesShopData;
  const defaultTerms =
    settings.status === 'ready'
      ? settings.doc.settings.defaultPaymentTermsDays
      : SETTINGS_DEFAULTS.defaultPaymentTermsDays;

  const items: TabItem[] = [
    {
      value: 'overview',
      label: t('distributors.tab.overview'),
      content: <OverviewTab distributor={distributor} />,
    },
    {
      value: 'orders',
      label: t('distributors.tab.orders'),
      content: <OrdersTab distributorId={distributor.id} />,
    },
    {
      value: 'bills',
      label: t('distributors.tab.bills'),
      content: <BillsTab distributorId={distributor.id} />,
    },
    {
      value: 'payments',
      label: t('distributors.tab.payments'),
      content: <PaymentsTab distributorId={distributor.id} />,
    },
    ...(showShops
      ? [
          {
            value: 'customers',
            label: t('distributors.tab.customers'),
            content: <CustomersTab distributorId={distributor.id} />,
          },
        ]
      : []),
    ...(canReadLoadings
      ? [
          {
            value: 'loadings',
            label: t('distributors.tab.loadings'),
            content: <LoadingList distributorId={distributor.id} embedded />,
          },
        ]
      : []),
    ...(canReadReports
      ? [
          {
            value: 'credit',
            label: t('distributors.tab.credit'),
            content: <CreditTab distributorId={distributor.id} />,
          },
        ]
      : []),
    ...(canReadPayments
      ? [
          {
            value: 'cheques',
            label: t('distributors.tab.cheques'),
            content: <ChequesPage distributorId={distributor.id} />,
          },
        ]
      : []),
    {
      value: 'users',
      label: t('distributors.tab.users'),
      content: (
        <UsersTab
          distributorId={distributor.id}
          canCreate={distributor.active}
          allowed={canCreateUsers}
          onCreate={() => setDialog('login')}
        />
      ),
    },
  ];
  const requested = params.get('tab') ?? 'overview';
  const tab = items.some((item) => item.value === requested) ? requested : 'overview';

  return (
    <>
      <BackLink />
      <PageHeader
        title={distributor.name}
        description={[distributor.code, distributor.area].filter(Boolean).join(' · ')}
        actions={
          <>
            <StatusBadge active={distributor.active} />
            {canCreateUsers && distributor.active && (
              <Button variant="secondary" onClick={() => setDialog('login')}>
                {t('distributors.users.create')}
              </Button>
            )}
            {canWrite && (
              <>
                <Button variant="secondary" onClick={() => setDialog('edit')}>
                  {t('distributors.edit')}
                </Button>
                {distributor.active ? (
                  <Button variant="secondary" onClick={() => setDialog('deactivate')}>
                    {t('distributors.deactivate.action')}
                  </Button>
                ) : (
                  <Button onClick={() => setDialog('reactivate')}>
                    {t('distributors.reactivate.action')}
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <Tabs
        aria-label={t('distributors.tabs.label')}
        items={items}
        value={tab}
        onChange={(value) =>
          setParams(value === 'overview' ? {} : { tab: value }, { replace: true })
        }
      />
      <DistributorFormModal
        open={dialog === 'edit'}
        onClose={() => setDialog(null)}
        distributor={distributor}
        distributors={list.status === 'ready' ? list.distributors : []}
        defaultPaymentTermsDays={defaultTerms}
      />
      <CreateLoginModal
        open={dialog === 'login'}
        onClose={() => setDialog(null)}
        distributor={distributor}
      />
      <DeactivateDialog
        open={dialog === 'deactivate'}
        onClose={() => setDialog(null)}
        distributor={distributor}
      />
      <ReactivateDialog
        open={dialog === 'reactivate'}
        onClose={() => setDialog(null)}
        distributor={distributor}
      />
    </>
  );
}
