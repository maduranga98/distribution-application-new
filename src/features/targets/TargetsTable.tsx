import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  emptyDraft,
  progressBp,
  rupeesToCents,
  type Achievement,
  type Subject,
  type TargetDraft,
} from '../../lib/targets';
import { Card, Input } from '../../ui';
import { ProgressBar } from '../reports/ProgressBar';

type TargetsTableProps = {
  title: string;
  subjects: readonly Subject[];
  drafts: ReadonlyMap<string, TargetDraft>;
  achieved: (subjectId: string) => Achievement;
  /** Without it the targets are shown, not edited. */
  onChange?: (id: string, patch: Partial<TargetDraft>) => void;
  invalidId?: string | null;
  /** A second line under a name, e.g. a rep's distributor. */
  detail?: (subject: Subject) => string;
};

type Field = 'sales' | 'collection' | 'visits';

/** Targets of a month beside what has been achieved so far. */
export function TargetsTable(props: TargetsTableProps) {
  const { title, subjects, drafts, achieved, onChange, invalidId, detail } = props;
  const visits = subjects.some((subject) => subject.kind === 'rep');
  const head = [
    t('targets.col.sales'),
    t('targets.col.sold'),
    t('targets.col.collection'),
    t('targets.col.collected'),
    ...(visits ? [t('targets.col.visits'), t('targets.col.visited')] : []),
    t('targets.col.note'),
  ];

  return (
    <Card flush>
      <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-semibold text-neutral-900">
        {title}
      </h2>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[60rem] text-sm">
          <thead>
            <tr className="border-b border-neutral-100 text-left text-xs font-medium text-neutral-500">
              <th scope="col" className="px-4 py-3">
                {t('targets.col.name')}
              </th>
              {head.map((label) => (
                <th key={label} scope="col" className="px-4 py-3">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {subjects.map((subject) => {
              const draft = drafts.get(subject.id) ?? emptyDraft(subject.id);
              const done = achieved(subject.id);
              const note = detail?.(subject) ?? '';
              const cell = (field: Field, label: string, width: string) => {
                const value = draft[field];
                if (!onChange) {
                  const cents = rupeesToCents(value) ?? 0;
                  if (value === '') return <span className="text-neutral-400">–</span>;
                  return (
                    <span className="tabular-nums">
                      {field === 'visits' ? value : formatLkr(cents)}
                    </span>
                  );
                }
                return (
                  <Input
                    inputMode={field === 'visits' ? 'numeric' : 'decimal'}
                    aria-label={`${subject.name}: ${label}`}
                    value={value}
                    invalid={invalidId === subject.id}
                    className={`${width} text-right tabular-nums`}
                    onChange={(e) => onChange(subject.id, { [field]: e.target.value })}
                  />
                );
              };
              const progress = (actual: number, text: string, field: Field, label: string) => {
                const goal =
                  field === 'visits'
                    ? Number(draft.visits) || 0
                    : (rupeesToCents(draft[field]) ?? 0);
                return (
                  <div className="flex flex-col gap-1">
                    <span className="tabular-nums text-neutral-900">{text}</span>
                    {goal > 0 && <ProgressBar bp={progressBp(actual, goal)} label={label} />}
                  </div>
                );
              };
              return (
                <tr key={subject.id} className="align-top">
                  <th scope="row" className="px-4 py-3 text-left font-medium text-neutral-900">
                    {subject.name}
                    {note !== '' && (
                      <span className="block text-xs font-normal text-neutral-500">{note}</span>
                    )}
                  </th>
                  <td className="px-4 py-2">{cell('sales', t('targets.col.sales'), 'w-32')}</td>
                  <td className="px-4 py-3">
                    {progress(
                      done.sales,
                      formatLkr(done.sales),
                      'sales',
                      `${subject.name}: ${t('reports.col.salesProgress')}`,
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {cell('collection', t('targets.col.collection'), 'w-32')}
                  </td>
                  <td className="px-4 py-3">
                    {progress(
                      done.collections,
                      formatLkr(done.collections),
                      'collection',
                      `${subject.name}: ${t('reports.col.collectionProgress')}`,
                    )}
                  </td>
                  {visits && (
                    <>
                      <td className="px-4 py-2">
                        {subject.kind === 'rep' && cell('visits', t('targets.col.visits'), 'w-20')}
                      </td>
                      <td className="px-4 py-3">
                        {subject.kind === 'rep' &&
                          progress(
                            done.visits,
                            String(done.visits),
                            'visits',
                            `${subject.name}: ${t('targets.col.visited')}`,
                          )}
                      </td>
                    </>
                  )}
                  <td className="px-4 py-2">
                    {onChange ? (
                      <Input
                        aria-label={`${subject.name}: ${t('targets.col.note')}`}
                        value={draft.note}
                        maxLength={300}
                        onChange={(e) => onChange(subject.id, { note: e.target.value })}
                      />
                    ) : (
                      <span className="text-neutral-500">{draft.note}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
