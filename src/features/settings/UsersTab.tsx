import { t } from '../../lib/i18n';
import { Badge, Card } from '../../ui';

/** Placeholder until the users module exists; it will link there. */
export function UsersTab() {
  return (
    <Card title={t('settings.users.title')} actions={<Badge>{t('settings.users.soon')}</Badge>}>
      <p className="max-w-xl text-sm text-neutral-500">{t('settings.users.body')}</p>
    </Card>
  );
}
