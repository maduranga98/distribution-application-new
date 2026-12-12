import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { refreshCompanyStats } from '../../data/platformApi';
import { usePlatformCompany } from '../../data/usePlatformCompany';
import { t } from '../../lib/i18n';
import type { PlatformCompany } from '../../lib/platform';
import { Button, Card, EmptyState, PageHeader, Skeleton, useToast } from '../../ui';
import { AuditTable } from './AuditTable';
import { ModeBadge, PlanBadge, StatusBadge } from './Badges';
import { DangerZone } from './DangerZone';
import { countText, dateTimeText } from './format';
import { OwnerCard } from './OwnerCard';
import { PlanCard } from './PlanCard';
import { platformErrorMessage } from './errors';

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-neutral-900">
        {children === '' ? '–' : children}
      </dd>
    </div>
  );
}

function Summary({ company }: { company: PlatformCompany }) {
  const toast = useToast();
  const [counting, setCounting] = useState(false);

  const recount = async () => {
    setCounting(true);
    try {
      await refreshCompanyStats(company.id);
      toast.show(t('platform.detail.recounted'), { tone: 'success' });
    } catch (error) {
      toast.show(platformErrorMessage(error, 'error.generic'), { tone: 'error' });
    } finally {
      setCounting(false);
    }
  };

  return (
    <Card title={t('platform.detail.summary')}>
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Item label={t('platform.detail.id')}>
          <span className="font-mono">{company.id}</span>
        </Item>
        <Item label={t('platform.col.mode')}>
          <ModeBadge mode={company.mode} />
        </Item>
        <Item label={t('platform.col.status')}>
          <StatusBadge status={company.status} />
        </Item>
        <Item label={t('platform.col.plan')}>
          <PlanBadge plan={company.plan} />
        </Item>
        <Item label={t('platform.detail.legalName')}>{company.legalName}</Item>
        <Item label={t('platform.detail.prefix')}>{company.invoicePrefix}</Item>
        <Item label={t('platform.detail.timezone')}>{company.timezone}</Item>
        <Item label={t('platform.col.created')}>{dateTimeText(company.createdAt)}</Item>
        <Item label={t('platform.detail.ownerName')}>{company.ownerEmail}</Item>
      </dl>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-neutral-100 pt-4">
        <dl className="flex gap-8">
          <Item label={t('platform.col.distributors')}>{countText(company.distributors)}</Item>
          <Item label={t('platform.col.reps')}>{countText(company.reps)}</Item>
          <Item label={t('platform.col.invoices')}>{countText(company.invoices)}</Item>
        </dl>
        <Button variant="ghost" size="sm" loading={counting} onClick={() => void recount()}>
          {t('platform.detail.recount')}
        </Button>
      </div>
    </Card>
  );
}

/** One company, for the platform admin: plan, owner, audit log and the danger zone. */
export function CompanyDetailPage() {
  const { companyId = '' } = useParams();
  const navigate = useNavigate();
  const state = usePlatformCompany(companyId || null);

  if (state.status === 'loading') {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return <EmptyState title={t('table.error')} description={state.message} />;
  }
  if (state.status === 'missing') {
    return (
      <EmptyState
        title={t('platform.detail.notFound.title')}
        description={t('platform.detail.notFound.body')}
        action={
          <Button variant="secondary" onClick={() => navigate('/platform')}>
            {t('platform.detail.back')}
          </Button>
        }
      />
    );
  }

  const { company } = state;
  return (
    <div className="max-w-5xl">
      <Link to="/platform" className="mb-3 inline-block text-sm text-accent-700 hover:underline">
        ← {t('platform.detail.back')}
      </Link>
      <PageHeader
        title={company.name}
        description={company.legalName || undefined}
        actions={
          <Button variant="secondary" onClick={() => navigate(`/platform/support/${company.id}`)}>
            {t('platform.detail.support')}
          </Button>
        }
      />
      {company.status === 'suspended' && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {t('platform.detail.suspendedBanner')}
          {company.statusReason &&
            ` ${t('platform.detail.suspendedReason', { reason: company.statusReason })}`}
        </p>
      )}
      <div className="flex flex-col gap-4">
        <Summary company={company} />
        <div className="grid gap-4 md:grid-cols-2">
          <PlanCard company={company} />
          <OwnerCard company={company} />
        </div>
        <AuditTable companyId={company.id} />
        <DangerZone company={company} />
      </div>
    </div>
  );
}
