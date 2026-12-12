import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useSupportCompany } from '../../data/useSupportData';
import { t } from '../../lib/i18n';
import {
  SUPPORT_COLLECTIONS,
  isSupportCollection,
  type SupportCollection,
} from '../../lib/platform';
import { Button, EmptyState, Skeleton } from '../../ui';
import { SupportBanner } from './support/SupportBanner';
import { SupportOverview } from './support/SupportOverview';
import { SupportTable } from './support/SupportTable';

const OVERVIEW = 'overview' as const;

/**
 * A company in read-only support mode. The platform admin has no company
 * claims, so everything here comes through the platformSupportRead callable.
 * There is no form and no write call anywhere on this page.
 */
export function SupportPage() {
  const { companyId = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state, reload } = useSupportCompany(companyId || null);
  const rawTab = params.get('tab') ?? OVERVIEW;
  const tab = rawTab === OVERVIEW || isSupportCollection(rawTab) ? rawTab : OVERVIEW;

  const exit = () => navigate(`/platform/companies/${companyId}`);

  if (state.status === 'loading') {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <EmptyState
        title={t('platform.support.error')}
        description={state.message}
        action={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={reload}>
              {t('platform.support.retry')}
            </Button>
            <Button variant="ghost" onClick={() => navigate('/platform')}>
              {t('platform.detail.back')}
            </Button>
          </div>
        }
      />
    );
  }

  const company = state.value;
  const name = typeof company.data.name === 'string' ? company.data.name : company.id;
  const tabs: readonly (typeof OVERVIEW | SupportCollection)[] = [OVERVIEW, ...SUPPORT_COLLECTIONS];

  return (
    <div>
      <SupportBanner companyName={name} onExit={exit} />
      <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
      <p className="mt-1 text-sm text-neutral-500">{t('platform.support.hint')}</p>

      <nav
        aria-label={t('platform.support.tabs')}
        className="-mx-1 mt-5 mb-4 flex gap-1 overflow-x-auto px-1 pb-1"
      >
        {tabs.map((item) => (
          <button
            key={item}
            type="button"
            aria-current={item === tab ? 'page' : undefined}
            onClick={() => setParams(item === OVERVIEW ? {} : { tab: item }, { replace: true })}
            className={`h-9 shrink-0 rounded-lg px-3 text-sm font-medium transition-colors ${
              item === tab
                ? 'bg-accent-50 text-accent-700'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            {t(`platform.support.tab.${item}`)}
          </button>
        ))}
      </nav>

      {tab === OVERVIEW ? (
        <SupportOverview company={company} />
      ) : (
        <SupportTable key={tab} companyId={companyId} collection={tab} />
      )}
    </div>
  );
}
