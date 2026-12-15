import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCan } from '../../app/useCan';
import { useReadySession } from '../../app/session-context';
import { saveTargets, TargetDraftError } from '../../data/targetsWrite';
import { loadTargets, useTargets } from '../../data/useTargets';
import { useTeamUsers } from '../../data/useTeamUsers';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  copyFromLastMonth,
  draftFrom,
  emptyDraft,
  lastMonthOf,
  readDraft,
  type Target,
  type TargetDraft,
} from '../../lib/targets';
import { scopeFor } from '../../lib/scope';
import {
  Button,
  Card,
  EmptyState,
  Input,
  MonthPicker,
  PageHeader,
  Skeleton,
  useToast,
} from '../../ui';

type Rep = { id: string; name: string };

/**
 * Sets a month's sales, collection and visit targets for every active rep of the
 * signed-in distributor in one grid (action target.write). The page itself is
 * the content of the Targets tab of the team page and of /team/targets.
 */
export function TargetsPage() {
  const session = useReadySession();
  const allowed = useCan('target.write');
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const [month, setMonth] = useState(() => todayColombo().slice(0, 7));
  const users = useTeamUsers(session.companyId, scope);
  const distributorId = scope?.kind === 'distributor' ? scope.distributorId : null;
  const targets = useTargets(session.companyId, distributorId, month);

  if (!allowed || distributorId === null) {
    return (
      <EmptyState
        title={t('targets.notAllowed.title')}
        description={t('targets.notAllowed.body')}
      />
    );
  }
  const reps: Rep[] =
    users.status === 'ready'
      ? users.rows
          .filter((user) => user.role === 'rep' && user.active)
          .map((user) => ({ id: user.uid, name: user.displayName || user.repCode || user.uid }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  const failed = users.status === 'error' || targets.status === 'error';

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <MonthPicker value={month} onChange={setMonth} label={t('targets.month')} />
          <p className="max-w-md text-sm text-neutral-500">{t('targets.hint')}</p>
        </div>
      </Card>
      {failed ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {t('targets.loadFailed')}
        </p>
      ) : users.status !== 'ready' || targets.status !== 'ready' ? (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{t('common.loading')}</span>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      ) : reps.length === 0 ? (
        <EmptyState title={t('targets.noReps.title')} description={t('targets.noReps.body')} />
      ) : (
        <TargetsGrid
          // A new grid for each month, and again once that month's targets have arrived.
          key={`${month}/${targets.rows.map((row) => row.id).join(',')}`}
          companyId={session.companyId}
          distributorId={distributorId}
          month={month}
          reps={reps}
          existing={targets.rows}
          actor={{
            uid: session.user.uid,
            email: session.user.email,
            displayName: session.user.displayName,
            role: session.role,
          }}
        />
      )}
    </div>
  );
}

type GridProps = {
  companyId: string;
  distributorId: string;
  month: string;
  reps: readonly Rep[];
  existing: readonly Target[];
  actor: Parameters<typeof saveTargets>[0]['actor'];
};

function initialDrafts(reps: readonly Rep[], existing: readonly Target[]): Map<string, TargetDraft> {
  const byRep = new Map(existing.map((target) => [target.repId, target]));
  return new Map(
    reps.map((rep) => {
      const target = byRep.get(rep.id);
      return [rep.id, target ? draftFrom(target) : emptyDraft(rep.id)] as const;
    }),
  );
}

function TargetsGrid({ companyId, distributorId, month, reps, existing, actor }: GridProps) {
  const toast = useToast();
  const [drafts, setDrafts] = useState(() => initialDrafts(reps, existing));
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  const change = (repId: string, patch: Partial<TargetDraft>) => {
    setInvalid(null);
    setDrafts((current) => {
      const next = new Map(current);
      next.set(repId, { ...(current.get(repId) ?? emptyDraft(repId)), ...patch });
      return next;
    });
  };

  const copy = useCallback(async () => {
    const previous = lastMonthOf(month);
    setCopying(true);
    try {
      const last = await loadTargets(companyId, distributorId, previous);
      if (last.length === 0) {
        toast.show(t('targets.copy.none'));
        return;
      }
      setDrafts((current) =>
        copyFromLastMonth(
          reps.map((rep) => rep.id),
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
  }, [companyId, distributorId, month, reps, toast]);

  const save = async () => {
    const list = reps.map((rep) => drafts.get(rep.id) ?? emptyDraft(rep.id));
    const bad = list.find((draft) => !readDraft(draft).ok);
    if (bad) {
      setInvalid(bad.repId);
      return;
    }
    setSaving(true);
    try {
      const result = await saveTargets({
        companyId,
        actor,
        distributorId,
        month,
        drafts: list,
        existing,
      });
      toast.show(
        result.created + result.updated === 0
          ? t('targets.nothingChanged')
          : t('targets.saved', { count: result.created + result.updated }),
      );
    } catch (error) {
      if (error instanceof TargetDraftError) setInvalid(error.repId);
      else toast.show(t('targets.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card flush>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm">
          <thead>
            <tr className="border-b border-neutral-100 text-left text-xs font-medium text-neutral-500">
              <th scope="col" className="px-4 py-3">
                {t('targets.col.rep')}
              </th>
              <th scope="col" className="px-4 py-3">
                {t('targets.col.sales')}
              </th>
              <th scope="col" className="px-4 py-3">
                {t('targets.col.collection')}
              </th>
              <th scope="col" className="px-4 py-3">
                {t('targets.col.visits')}
              </th>
              <th scope="col" className="px-4 py-3">
                {t('targets.col.note')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {reps.map((rep) => {
              const draft = drafts.get(rep.id) ?? emptyDraft(rep.id);
              const bad = invalid === rep.id;
              return (
                <tr key={rep.id}>
                  <th scope="row" className="px-4 py-2 text-left font-medium text-neutral-900">
                    {rep.name}
                  </th>
                  <td className="px-4 py-2">
                    <Input
                      inputMode="decimal"
                      aria-label={`${rep.name}: ${t('targets.col.sales')}`}
                      value={draft.sales}
                      invalid={bad}
                      className="w-36 text-right tabular-nums"
                      onChange={(e) => change(rep.id, { sales: e.target.value })}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      inputMode="decimal"
                      aria-label={`${rep.name}: ${t('targets.col.collection')}`}
                      value={draft.collection}
                      invalid={bad}
                      className="w-36 text-right tabular-nums"
                      onChange={(e) => change(rep.id, { collection: e.target.value })}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      inputMode="numeric"
                      aria-label={`${rep.name}: ${t('targets.col.visits')}`}
                      value={draft.visits}
                      invalid={bad}
                      className="w-24 text-right tabular-nums"
                      onChange={(e) => change(rep.id, { visits: e.target.value })}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input
                      aria-label={`${rep.name}: ${t('targets.col.note')}`}
                      value={draft.note}
                      maxLength={300}
                      onChange={(e) => change(rep.id, { note: e.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {invalid !== null && (
        <p role="alert" className="border-t border-neutral-100 px-4 py-3 text-sm text-red-700">
          {t('targets.invalid')}
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-3 border-t border-neutral-100 px-4 py-3">
        <Button variant="secondary" onClick={() => void copy()} loading={copying}>
          {t('targets.copy')}
        </Button>
        <Button onClick={() => void save()} loading={saving}>
          {t('targets.save')}
        </Button>
      </div>
    </Card>
  );
}

/** The standalone page at /team/targets: the same grid with a heading and a way back. */
export function TargetsRoutePage() {
  return (
    <>
      <PageHeader
        title={t('targets.title')}
        description={t('targets.description')}
        actions={
          <Link to="/team?tab=targets" className="text-sm font-medium text-accent-700 hover:underline">
            {t('targets.backToTeam')}
          </Link>
        }
      />
      <TargetsPage />
    </>
  );
}
