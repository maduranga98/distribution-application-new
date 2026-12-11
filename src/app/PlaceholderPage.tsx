import { t, type MessageKey } from '../lib/i18n';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { PageHeader } from '../ui/PageHeader';

export function PlaceholderPage({ titleKey }: { titleKey: MessageKey }) {
  return (
    <>
      <PageHeader title={t(titleKey)} />
      <Card>
        <EmptyState title={t('page.placeholder.title')} description={t('page.placeholder.body')} />
      </Card>
    </>
  );
}
