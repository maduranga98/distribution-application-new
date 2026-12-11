import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useDistributorAssignments, usePriceList, usePriceLists } from '../../data/usePriceLists';
import { useProducts } from '../../data/useProducts';
import { formatDate, todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { priceListStatus } from '../../lib/priceLists';
import { Button, EmptyState, PageHeader, Spinner, Tabs, type TabItem } from '../../ui';
import { PriceHistoryTab } from './PriceHistoryTab';
import { PriceListDistributorsTab } from './PriceListDistributorsTab';
import { PriceListFormModal } from './PriceListFormModal';
import { PriceListOverridesTab } from './PriceListOverridesTab';
import { PriceListStatusBadge } from './PriceListStatusBadge';

function BackLink() {
  return (
    <Link
      to="/products/price-lists"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('products.priceLists.back2')}
    </Link>
  );
}

export function PriceListDetailPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const canWrite = useCan('masterData.write');
  const state = usePriceList(session.companyId, id);
  const lists = usePriceLists(session.companyId);
  const products = useProducts(session.companyId);
  const assignments = useDistributorAssignments(session.companyId);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);

  const productLabels = useMemo(
    () =>
      new Map(
        products.status === 'ready'
          ? products.rows.map((item) => [item.id, `${item.code} · ${item.name}`])
          : [],
      ),
    [products],
  );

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
        <EmptyState title={t('products.priceLists.detail.error')} description={state.message} />
      </>
    );
  }
  if (state.status === 'missing') {
    return (
      <>
        <BackLink />
        <EmptyState
          title={t('products.priceLists.detail.notFoundTitle')}
          description={t('products.priceLists.detail.notFoundBody')}
        />
      </>
    );
  }

  const list = state.value;
  const status = priceListStatus(list, todayColombo());
  const assigned =
    assignments.status === 'ready'
      ? assignments.rows.filter((item) => item.priceListId === list.id).length
      : 0;

  const items: TabItem[] = [
    {
      value: 'overrides',
      label: t('products.priceLists.tab.overrides'),
      content: <PriceListOverridesTab list={list} canWrite={canWrite} />,
    },
    {
      value: 'distributors',
      label: t('products.priceLists.tab.distributors'),
      content: <PriceListDistributorsTab list={list} canWrite={canWrite} />,
    },
    {
      value: 'history',
      label: t('products.priceLists.tab.history'),
      content: (
        <PriceHistoryTab parent="priceLists" parentId={list.id} productLabels={productLabels} />
      ),
    },
  ];
  const requested = params.get('tab') ?? 'overrides';
  const tab = items.some((item) => item.value === requested) ? requested : 'overrides';

  return (
    <>
      <BackLink />
      <PageHeader
        title={list.name}
        description={t('products.priceLists.detail.from', {
          date: formatDate(list.effectiveFrom),
          count: assigned,
        })}
        actions={
          <>
            <PriceListStatusBadge status={status} />
            {canWrite && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t('products.priceLists.edit')}
              </Button>
            )}
          </>
        }
      />
      <Tabs
        aria-label={t('products.priceLists.tabs')}
        items={items}
        value={tab}
        onChange={(value) =>
          setParams(value === 'overrides' ? {} : { tab: value }, { replace: true })
        }
      />
      <PriceListFormModal
        open={editing}
        onClose={() => setEditing(false)}
        list={list}
        lists={lists.status === 'ready' ? lists.rows : []}
      />
    </>
  );
}
