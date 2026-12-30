import { Link } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { PageHeader } from '../../ui';
import { MyTargets } from './MyTargets';

/** The standalone page at /team/targets: the distributor's targets with a way back. */
export function MyTargetsPage() {
  return (
    <>
      <PageHeader
        title={t('targets.title')}
        description={t('targets.setByCompany')}
        actions={
          <Link
            to="/team?tab=targets"
            className="text-sm font-medium text-accent-700 hover:underline"
          >
            {t('targets.backToTeam')}
          </Link>
        }
      />
      <MyTargets />
    </>
  );
}
