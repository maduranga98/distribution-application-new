import { Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { NotFoundPage } from '../../app/NotFoundPage';
import { t, type MessageKey } from '../../lib/i18n';
import { canAccess } from '../../lib/access';
import { Card, PageHeader, Skeleton, TableSkeleton } from '../../ui';
import { findReport, GROUP_ORDER, reportsFor, type ReportGroup } from './registry';

const GROUP_KEYS: Record<ReportGroup, MessageKey> = {
  sales: 'reports.group.sales',
  money: 'reports.group.money',
  stock: 'reports.group.stock',
  operations: 'reports.group.operations',
};

/** The list of reports the user may open, grouped by area. */
export function ReportsPage() {
  const { role, company } = useReadySession();
  const available = reportsFor(role, company.mode);
  return (
    <>
      <PageHeader title={t('nav.reports')} description={t('reports.index.description')} />
      <div className="flex flex-col gap-8">
        {GROUP_ORDER.map((group) => {
          const items = available.filter((report) => report.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group} aria-labelledby={`reports-${group}`}>
              <h2 id={`reports-${group}`} className="mb-3 text-sm font-medium text-neutral-500">
                {t(GROUP_KEYS[group])}
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((report) => (
                  <li key={report.id}>
                    <Link
                      to={`/reports/${report.id}`}
                      className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <Card className="h-full transition-colors hover:border-neutral-300">
                        <p className="font-medium">{t(report.titleKey)}</p>
                        <p className="mt-1 text-sm text-neutral-500">{t(report.descriptionKey)}</p>
                      </Card>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

function ReportFallback() {
  return (
    <>
      <Skeleton className="mb-6 h-8 w-64" />
      <TableSkeleton columns={6} label={t('common.loading')} />
    </>
  );
}

/** One report, loaded on demand; unknown or not permitted ids show the not-found page. */
export function ReportRoute() {
  const { reportId } = useParams();
  const { role, company } = useReadySession();
  const report = findReport(reportId);
  if (!report || !canAccess(report, role, company.mode)) return <NotFoundPage />;
  const { Component } = report;
  return (
    <>
      <Link
        to="/reports"
        className="mb-3 inline-block text-sm text-neutral-500 hover:text-neutral-900"
      >
        ← {t('nav.reports')}
      </Link>
      <Suspense fallback={<ReportFallback />}>
        <Component />
      </Suspense>
    </>
  );
}
