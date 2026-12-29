import { Link } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useDismissed } from '../../data/useDismissed';
import { useSetupProgress } from '../../data/useSetupProgress';
import { t } from '../../lib/i18n';
import { Badge, Card, IconButton } from '../../ui';
import { CloseIcon } from '../../ui/icons';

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

/**
 * First-run checklist. Items link to their module and tick as the data appears.
 * It goes away once every step is done, or when the user closes it.
 */
export function SetupChecklistCard() {
  const { companyId, company, user } = useReadySession();
  const [dismissed, dismiss] = useDismissed(`setup-dismissed:${companyId}:${user.uid}`);
  const progress = useSetupProgress(companyId, company.mode);

  // Nothing while loading either, so a finished company never sees it flash past.
  if (dismissed || progress.status === 'loading') return null;
  if (progress.status === 'ready' && progress.complete) return null;

  return (
    <Card
      title={t('setup.title')}
      actions={
        <div className="flex items-center gap-2">
          {progress.status === 'ready' && (
            <Badge>
              {t('setup.progress', { done: progress.doneCount, total: progress.items.length })}
            </Badge>
          )}
          <IconButton
            label={t('setup.close')}
            icon={<CloseIcon className="size-4" />}
            onClick={dismiss}
            className="-my-1 -mr-2 size-8"
          />
        </div>
      }
    >
      {progress.status === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {t('setup.error')}
        </p>
      )}
      {progress.status === 'ready' && (
        <>
          <p className="mb-3 text-sm text-neutral-500">{t('setup.intro')}</p>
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
