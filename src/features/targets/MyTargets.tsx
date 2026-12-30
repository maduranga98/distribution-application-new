import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { useTargets } from '../../data/useTargets';
import { useTeamUsers } from '../../data/useTeamUsers';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { scopeFor } from '../../lib/scope';
import type { Subject } from '../../lib/targets';
import { Card, MonthPicker } from '../../ui';
import { useAchievements } from './achievement';
import { initialDrafts, repSubjects } from './subjects';
import { TargetsFallback } from './TargetsFallback';
import { TargetsTable } from './TargetsTable';

/** A distributor's view of the targets the company gave it and its reps. */
export function MyTargets() {
  const session = useReadySession();
  const id = session.distributorId ?? '';
  const [month, setMonth] = useState(() => todayColombo().slice(0, 7));
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const users = useTeamUsers(session.companyId, scope);
  const targets = useTargets(session.companyId, id, month);
  const achievements = useAchievements(session.companyId, id, month);

  let body;
  if (users.status !== 'ready' || targets.status !== 'ready' || achievements.status !== 'ready') {
    body = (
      <TargetsFallback
        failed={[users.status, targets.status, achievements.status].includes('error')}
      />
    );
  } else {
    const own: Subject[] = [
      { kind: 'distributor', id, distributorId: id, name: t('targets.yourBusiness') },
    ];
    const reps = repSubjects(users.rows);
    body = (
      <>
        <TargetsTable
          title={t('targets.yourBusiness')}
          subjects={own}
          drafts={initialDrafts(own, targets.rows)}
          achieved={achievements.of}
        />
        {reps.length > 0 && (
          <TargetsTable
            title={t('targets.reps')}
            subjects={reps}
            drafts={initialDrafts(reps, targets.rows)}
            achieved={achievements.of}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <MonthPicker value={month} onChange={setMonth} label={t('targets.month')} />
          <p className="max-w-md text-sm text-neutral-500">{t('targets.setByCompany')}</p>
        </div>
      </Card>
      {body}
    </div>
  );
}
