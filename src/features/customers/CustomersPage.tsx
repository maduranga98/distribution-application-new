import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { saveCustomer } from '../../data/customersWrite';
import { useCustomerRequests } from '../../data/useCustomerRequests';
import { emptyCustomerValues } from '../../lib/customers';
import { t } from '../../lib/i18n';
import { Button, EmptyState, PageHeader, Tabs, type TabItem } from '../../ui';
import { CustomerFormModal } from './CustomerFormModal';
import { CustomersList } from './CustomersList';
import { RequestsQueue } from './RequestsQueue';
import { useCustomerContext } from './useCustomerContext';
import { useCustomerLookups } from './useCustomerLookups';

export function CustomersPage() {
  const context = useCustomerContext();
  const navigate = useNavigate();
  const lookups = useCustomerLookups(context.companyId, context.scope);
  const requests = useCustomerRequests(context.companyId, context.scope, context.defaultCreditDays);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<string | null>(null);

  const { access, creatorId } = context;
  const pending = requests.status === 'ready' ? requests.rows.length : 0;
  const canCreate = access.write && creatorId !== null;

  const items = useMemo<TabItem[]>(() => {
    const list: TabItem[] = [];
    if (access.viewList) {
      list.push({
        value: 'customers',
        label: t('customers.tab.customers'),
        content: (
          <CustomersList
            context={context}
            lookups={lookups}
            onCreate={canCreate ? () => setCreating(true) : undefined}
          />
        ),
      });
    }
    if (access.approve) {
      list.push({
        value: 'requests',
        label:
          pending > 0
            ? t('customers.tab.requestsCount', { count: pending })
            : t('customers.tab.requests'),
        content: <RequestsQueue context={context} lookups={lookups} requests={requests} />,
      });
    }
    return list;
  }, [access.viewList, access.approve, context, lookups, requests, pending, canCreate]);

  if (!access.module || items.length === 0) {
    return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
  }

  const active = items.some((item) => item.value === tab) ? (tab ?? '') : (items[0]?.value ?? '');
  const readOnly = !access.write;

  return (
    <>
      <PageHeader
        title={t('customers.title')}
        description={readOnly ? t('customers.description.readOnly') : t('customers.description')}
        actions={
          access.write ? (
            <>
              <Button variant="secondary" onClick={() => navigate('/customers/import')}>
                {t('customers.import')}
              </Button>
              {canCreate && <Button onClick={() => setCreating(true)}>{t('customers.new')}</Button>}
            </>
          ) : undefined
        }
      />
      {items.length === 1 ? (
        items[0]?.content
      ) : (
        <Tabs
          items={items}
          value={active}
          onChange={setTab}
          aria-label={t('customers.tabs.label')}
        />
      )}

      {creatorId !== null && (
        <CustomerFormModal
          open={creating}
          onClose={() => setCreating(false)}
          title={t('customers.form.createTitle')}
          submitLabel={t('customers.form.create')}
          initialValues={emptyCustomerValues({ creditDays: context.defaultCreditDays })}
          distributorId={creatorId}
          lookups={lookups}
          savedMessage={t('customers.form.created')}
          onSubmit={(values) =>
            saveCustomer({
              companyId: context.companyId,
              actor: context.actor,
              distributorId: creatorId,
              previous: null,
              values,
            })
          }
          onSaved={(id) => navigate(`/customers/${id}`)}
        />
      )}
    </>
  );
}
