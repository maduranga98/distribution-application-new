import { draftFrom, emptyDraft, subjectIdOf, type Subject, type Target } from '../../lib/targets';
import type { TeamUser } from '../../lib/teamUsers';

/** The active reps, by name, as targets subjects. */
export function repSubjects(users: readonly TeamUser[]): Subject[] {
  return users
    .filter((user) => user.role === 'rep' && user.active && user.distributorId !== null)
    .map((user) => ({
      kind: 'rep' as const,
      id: user.uid,
      distributorId: user.distributorId ?? '',
      name: user.displayName || user.repCode || user.uid,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function initialDrafts(subjects: readonly Subject[], existing: readonly Target[]) {
  const stored = new Map(existing.map((target) => [subjectIdOf(target), target]));
  return new Map(
    subjects.map((subject) => {
      const target = stored.get(subject.id);
      return [subject.id, target ? draftFrom(target) : emptyDraft(subject.id)] as const;
    }),
  );
}
