import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useSetupProgress } from '../../data/useSetupProgress';
import { t } from '../../lib/i18n';
import { Badge, Card, Spinner } from '../../ui';

function CheckMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
        done ? 'border-accent-600 bg-accent-600 text-white' : 'border-neutral-300 bg-white'
      }`}
    >
      {done && (
        <svg
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

/** First-run checklist. Items link to their module and tick as the data appears. */
export function SetupChecklistCard() {
  const { companyId, company } = useReadySession();
  const progress = useSetupProgress(companyId, company.mode);

  return (
    <Card
      title={t('setup.title')}
      actions={
        progress.status === 'ready' ? (
          <Badge tone={progress.complete ? 'success' : 'neutral'}>
            {progress.complete
              ? t('setup.complete')
              : t('setup.progress', { done: progress.doneCount, total: progress.items.length })}
          </Badge>
        ) : undefined
      }
    >
      {progress.status === 'loading' && (
        <div className="flex justify-center py-6">
          <Spinner label={t('common.loading')} />
        </div>
      )}
      {progress.status === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {t('setup.error')}
        </p>
      )}
      {progress.status === 'ready' && (
        <>
          <p className="mb-3 text-sm text-neutral-500">
            {progress.complete ? t('setup.completeBody') : t('setup.intro')}
          </p>
          <ul className="divide-y divide-neutral-100">
            {progress.items.map((item) => (
              <li key={item.step}>
                <Link
                  to={item.to}
                  className="flex items-center gap-3 rounded-lg px-1 py-3 hover:bg-neutral-50"
                >
                  <CheckMark done={item.done} />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-sm font-medium ${
                        item.done ? 'text-neutral-500 line-through' : 'text-neutral-900'
                      }`}
                    >
                      {t(item.titleKey)}
                    </span>
                    <span className="block text-sm text-neutral-500">{t(item.descriptionKey)}</span>
                  </span>
                  <span className="sr-only">{item.done ? t('setup.done') : t('setup.todo')}</span>
                  <span aria-hidden="true" className="text-sm text-accent-700">
                    {item.done ? t('setup.view') : t('setup.start')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
