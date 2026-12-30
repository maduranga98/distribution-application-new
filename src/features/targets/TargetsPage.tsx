import { useMemo, useState } from 'react';
import { useCan } from '../../app/useCan';
import { useReadySession } from '../../app/session-context';
import { saveTargets, TargetDraftError } from '../../data/targetsWrite';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributors } from '../../data/useDistributors';
import { loadTargets, useTargets } from '../../data/useTargets';
import { useTeamUsers } from '../../data/useTeamUsers';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { scopeFor } from '../../lib/scope';
import {
  copyFromLastMonth,
  emptyDraft,
  lastMonthOf,
  readDraft,
  type Achievement,
  type Subject,
  type Target,
  type TargetDraft,
} from '../../lib/targets';
import { Button, Card, EmptyState, MonthPicker, PageHeader, useToast } from '../../ui';
import { useAchievements } from './achievement';
import { initialDrafts, repSubjects } from './subjects';
import { TargetsFallback } from './TargetsFallback';
import { TargetsTable } from './TargetsTable';

/**
 * The company assigns each distributor and rep a month's sales and collection
 * target (and a rep's shop visits), and follows progress here.
 */
export function TargetsPage() {
  const session = useReadySession();
  const canWrite = useCan('target.write');
  const [month, setMonth] = useState(() => todayColombo().slice(0, 7));
  const scope = useMemo(() => scopeFor(session.role, null), [session.role]);
  const users = useTeamUsers(session.companyId, scope);
  const distributors = useDistributors(session.companyId);
  const settings = useCompanySettings(session.companyId);
  const targets = useTargets(session.companyId, null, month);
  const achievements = useAchievements(session.companyId, null, month);

  const failed =
    users.status === 'error' ||
    distributors.status === 'error' ||
    targets.status === 'error' ||
    achievements.status === 'error';

  let body;
  if (
    users.status !== 'ready' ||
    distributors.status !== 'ready' ||
    settings.status !== 'ready' ||
    targets.status !== 'ready' ||
    achievements.status !== 'ready'
  ) {
    body = <TargetsFallback failed={failed} />;
  } else {
    const names = new Map(distributors.distributors.map((d) => [d.id, d.name]));
    const own: Subject[] =
      settings.doc.settings.mode === 'direct'
        ? []
        : distributors.distributors
            .filter((d) => d.active)
            .map((d) => ({ kind: 'distributor', id: d.id, distributorId: d.id, name: d.name }));
    const reps = repSubjects(users.rows);
    body =
      own.length + reps.length === 0 ? (
        <EmptyState title={t('targets.noReps.title')} description={t('targets.noReps.body')} />
      ) : (
        <TargetsForm
          // A new form for each month, and again once that month's targets have arrived.
          key={`${month}/${targets.rows.map((row) => row.id).join(',')}`}
          month={month}
          distributors={own}
          reps={reps}
          distributorName={(id) => names.get(id) ?? ''}
          existing={targets.rows}
          achieved={achievements.of}
          readOnly={!canWrite}
        />
      );
  }

  return (
    <>
      <PageHeader title={t('targets.title')} description={t('targets.description')} />
      <div className="flex flex-col gap-4">
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <MonthPicker value={month} onChange={setMonth} label={t('targets.month')} />
            <p className="max-w-md text-sm text-neutral-500">{t('targets.hint')}</p>
          </div>
        </Card>
        {body}
      </div>
    </>
  );
}

type FormProps = {
  month: string;
  distributors: readonly Subject[];
  reps: readonly Subject[];
  distributorName: (id: string) => string;
  existing: readonly Target[];
  achieved: (subjectId: string) => Achievement;
  readOnly: boolean;
};

function TargetsForm(props: FormProps) {
  const { month, distributors, reps, distributorName, existing, achieved, readOnly } = props;
  const session = useReadySession();
  const toast = useToast();
  const subjects = [...distributors, ...reps];
  const [drafts, setDrafts] = useState(() => initialDrafts(subjects, existing));
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  const change = (id: string, patch: Partial<TargetDraft>) => {
    setInvalid(null);
    setDrafts((current) =>
      new Map(current).set(id, { ...(current.get(id) ?? emptyDraft(id)), ...patch }),
    );
  };

  const copy = async () => {
    setCopying(true);
    try {
      const last = await loadTargets(session.companyId, null, lastMonthOf(month));
      if (last.length === 0) {
        toast.show(t('targets.copy.none'));
        return;
      }
      setDrafts((current) =>
        copyFromLastMonth(
          subjects.map((subject) => subject.id),
          last,
          current,
          false,
        ),
      );
      toast.show(t('targets.copy.done'));
    } catch {
      toast.show(t('targets.copy.failed'));
    } finally {
      setCopying(false);
    }
  };

  const save = async () => {
    const bad = subjects.find((s) => !readDraft(drafts.get(s.id) ?? emptyDraft(s.id)).ok);
    if (bad) {
      setInvalid(bad.id);
      return;
    }
    setSaving(true);
    try {
      const result = await saveTargets({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        month,
        subjects,
        drafts,
        existing,
      });
      const count = result.created + result.updated;
      toast.show(count === 0 ? t('targets.nothingChanged') : t('targets.saved', { count }));
    } catch (error) {
      if (error instanceof TargetDraftError) setInvalid(error.subjectId);
      else toast.show(t('targets.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const table = { drafts, achieved, invalidId: invalid, onChange: readOnly ? undefined : change };

  return (
    <>
      {distributors.length > 0 && (
        <TargetsTable {...table} title={t('targets.distributors')} subjects={distributors} />
      )}
      {reps.length > 0 && (
        <TargetsTable
          {...table}
          title={t('targets.reps')}
          subjects={reps}
          detail={(rep) => distributorName(rep.distributorId)}
        />
      )}
      {invalid !== null && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {t('targets.invalid')}
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="secondary" onClick={() => void copy()} loading={copying}>
            {t('targets.copy')}
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            {t('targets.save')}
          </Button>
        </div>
      )}
    </>
  );
}
