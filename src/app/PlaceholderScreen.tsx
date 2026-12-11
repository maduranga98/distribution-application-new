import { t } from '../lib/i18n';
import { EmptyState } from '../ui/EmptyState';

export function PlaceholderScreen() {
  return <EmptyState title={t('screen.placeholder.title')} description={t('screen.placeholder.body')} />;
}
