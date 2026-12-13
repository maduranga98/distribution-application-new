import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useTeamUsers } from '../../data/useTeamUsers';
import { t } from '../../lib/i18n';
import { scopeFor } from '../../lib/scope';
import { Card, EmptyState, PageHeader, Spinner, Tabs, type TabItem } from '../../ui';
import { RepShortagesTab } from './RepShortagesTab';

const TAB_VALUES = ['shortages'] as const;
type TabValue = (typeof TAB_VALUES)[number];

function isTab(value: string | null): value is TabValue {
  return value !== null && (TAB_VALUES as readonly string[]).includes(value);
}

const backLink =
  'inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-900 hover:bg-neutral-50';

/** A rep's page, /team/reps/:id?tab=shortages. Today it holds the rep's shortages. */
export function RepPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const [params, setParams] = useSearchParams();
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const users = useTeamUsers(session.companyId, scope);
  const requested = params.get('tab');
  const tab: TabValue = isTab(requested) ? requested : 'shortages';

  if (users.status === 'loading') {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  const rep = users.status === 'ready' ? users.rows.find((user) => user.uid === id) : undefined;
  if (users.status === 'error' || !rep || rep.role !== 'rep') {
    return (
      <>
        <PageHeader title={t('shortages.rep.title')} />
        <Card>
          <EmptyState
            title={t('shortages.rep.notFound')}
            description={users.status === 'error' ? users.message : t('shortages.rep.notFoundBody')}
            action={
              <Link to="/team" className={backLink}>
                {t('shortages.rep.back')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  const items: TabItem[] = [
    { value: 'shortages', label: t('shortages.tab'), content: <RepShortagesTab repId={rep.uid} /> },
  ];

  return (
    <>
      <PageHeader
        title={rep.displayName}
        description={rep.repCode}
        actions={
          <Link to="/team" className={backLink}>
            {t('shortages.rep.back')}
          </Link>
        }
      />
      <Tabs
        items={items}
        value={tab}
        onChange={(value) => setParams({ tab: value }, { replace: true })}
        aria-label={t('shortages.rep.tabs')}
      />
    </>
  );
}
