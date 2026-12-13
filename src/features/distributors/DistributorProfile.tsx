import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributor } from '../../data/useDistributors';
import type { Distributor } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { can } from '../../lib/permissions';
import { filterProfileTabs, type ProfileAudience } from '../../lib/profileTabs';
import { SETTINGS_DEFAULTS } from '../../lib/settings';
import { Button, EmptyState, PageHeader, Spinner, Tabs, type TabItem } from '../../ui';
import { DistributorFormModal } from './DistributorFormModal';
import { PROFILE_TABS } from './profileTabs';
import { StatusBadge } from './StatusBadge';

type Props = {
  distributorId: string;
  /** 'staff': the company looking at a distributor. 'self': the distributor's own profile. */
  audience: ProfileAudience;
  /** Shown above the header and the error states (staff pages link back to the list). */
  backLink?: ReactNode;
  /** Staff-only header actions (edit, deactivate, create login). Ignored for 'self'. */
  renderActions?: (distributor: Distributor) => ReactNode;
};

/**
 * One distributor's profile: header, tabs from the registry in profileTabs.tsx.
 * The staff page and My business both render this; `audience` decides which
 * tabs, header actions and fields the viewer gets.
 */
export function DistributorProfile({ distributorId, audience, backLink, renderActions }: Props) {
  const session = useReadySession();
  const canUpdateContact = useCan('distributor.updateContact');
  const state = useDistributor(session.companyId, distributorId);
  const settings = useCompanySettings(session.companyId);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);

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
        {backLink}
        <EmptyState title={t('distributors.detail.error')} description={state.message} />
      </>
    );
  }
  if (state.status === 'missing') {
    return (
      <>
        {backLink}
        <EmptyState
          title={t('distributors.detail.notFoundTitle')}
          description={t('distributors.detail.notFoundBody')}
        />
      </>
    );
  }

  const { distributor } = state;
  const defaultTerms =
    settings.status === 'ready'
      ? settings.doc.settings.defaultPaymentTermsDays
      : SETTINGS_DEFAULTS.defaultPaymentTermsDays;
  const tabs = filterProfileTabs(PROFILE_TABS, {
    audience,
    mode: session.company.mode,
    can: (action) => can(session.role, action),
    companySeesShopData: settings.status === 'ready' && settings.doc.settings.companySeesShopData,
  });
  const items: TabItem[] = tabs.map((tab) => ({
    value: tab.value,
    label: t(tab.labelKey),
    content: (
      <tab.Component distributorId={distributor.id} audience={audience} distributor={distributor} />
    ),
  }));
  const requested = params.get('tab') ?? 'overview';
  const tab = items.some((item) => item.value === requested) ? requested : 'overview';

  return (
    <>
      {backLink}
      <PageHeader
        title={distributor.name}
        description={[distributor.code, distributor.area].filter(Boolean).join(' · ')}
        actions={
          audience === 'staff' ? (
            <>
              <StatusBadge active={distributor.active} />
              {renderActions?.(distributor)}
            </>
          ) : (
            canUpdateContact && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t('distributors.contact.edit')}
              </Button>
            )
          )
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
      {audience === 'self' && (
        <DistributorFormModal
          open={editing}
          onClose={() => setEditing(false)}
          distributor={distributor}
          distributors={[]}
          defaultPaymentTermsDays={defaultTerms}
          mode="contact"
        />
      )}
    </>
  );
}
