import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { t } from '../../lib/i18n';
import { ConfirmDialog, EmptyState, PageHeader, Spinner, Tabs, type TabItem } from '../../ui';
import { CompanyTab } from './CompanyTab';
import { MessagingTab } from './MessagingTab';
import { NumberingTab } from './NumberingTab';
import { SalesTab } from './SalesTab';
import { StockTab } from './StockTab';
import { UsersTab } from './UsersTab';

const TAB_VALUES = ['company', 'numbering', 'stock', 'sales', 'messaging', 'users'] as const;
type TabValue = (typeof TAB_VALUES)[number];

function toTab(value: string | null): TabValue {
  return TAB_VALUES.find((tab) => tab === value) ?? 'company';
}

export function SettingsPage() {
  const { companyId, role } = useReadySession();
  const state = useCompanySettings(companyId);
  const [params, setParams] = useSearchParams();
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<TabValue | null>(null);
  const tab = toTab(params.get('tab'));
  const canEdit = role === 'owner' || role === 'manager';

  const goTo = useCallback(
    (next: TabValue) => {
      setDirty(false);
      setParams({ tab: next }, { replace: true });
    },
    [setParams],
  );

  const onTabChange = (value: string) => {
    const next = toTab(value);
    if (next === tab) return;
    if (dirty) setPendingTab(next);
    else goTo(next);
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (state.status === 'loading') {
    return (
      <>
        <PageHeader title={t('nav.settings')} />
        <div className="flex justify-center py-16">
          <Spinner size="lg" label={t('common.loading')} />
        </div>
      </>
    );
  }

  if (state.status === 'error') {
    return (
      <>
        <PageHeader title={t('nav.settings')} />
        <EmptyState title={t('settings.error.load')} description={state.message} />
      </>
    );
  }

  const tabProps = { doc: state.doc, canEdit, onDirtyChange: setDirty };
  const items: TabItem[] = [
    { value: 'company', label: t('settings.tab.company'), content: <CompanyTab {...tabProps} /> },
    {
      value: 'numbering',
      label: t('settings.tab.numbering'),
      content: <NumberingTab {...tabProps} />,
    },
    { value: 'stock', label: t('settings.tab.stock'), content: <StockTab {...tabProps} /> },
    { value: 'sales', label: t('settings.tab.sales'), content: <SalesTab {...tabProps} /> },
    {
      value: 'messaging',
      label: t('settings.tab.messaging'),
      content: <MessagingTab {...tabProps} />,
    },
    { value: 'users', label: t('settings.tab.users'), content: <UsersTab /> },
  ];

  return (
    <>
      <PageHeader title={t('nav.settings')} description={t('settings.description')} />
      <Tabs items={items} value={tab} onChange={onTabChange} aria-label={t('settings.tabs')} />
      <ConfirmDialog
        open={pendingTab !== null}
        title={t('settings.discard.title')}
        message={t('settings.discard.message')}
        confirmLabel={t('settings.discard.confirm')}
        destructive
        onCancel={() => setPendingTab(null)}
        onConfirm={() => {
          if (pendingTab) goTo(pendingTab);
          setPendingTab(null);
        }}
      />
    </>
  );
}
