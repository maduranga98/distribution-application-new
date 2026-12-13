import { NO_FILTERS, hasActiveFilter, type CreditFilters } from '../../lib/creditFilters';
import { t } from '../../lib/i18n';
import { Button, Checkbox, Input } from '../../ui';

type Props = { value: CreditFilters; onChange: (next: CreditFilters) => void };

const DEFAULT_OVERDUE_DAYS = 30;

/** The credit filters of the Balances page: over limit, overdue by N days, on hold, has open promise. */
export function CreditFilterBar({ value, onChange }: Props) {
  const patch = (changes: Partial<CreditFilters>) => onChange({ ...value, ...changes });
  const overdueOn = value.overdueDays !== null;
  return (
    <div
      className="flex flex-wrap items-center gap-x-5 gap-y-2"
      role="group"
      aria-label={t('balances.filters')}
    >
      <Checkbox
        label={t('balances.filter.overLimit')}
        checked={value.overLimit}
        onChange={(event) => patch({ overLimit: event.target.checked })}
      />
      <div className="flex items-center gap-2">
        <Checkbox
          label={t('balances.filter.overdue')}
          checked={overdueOn}
          onChange={(event) =>
            patch({ overdueDays: event.target.checked ? DEFAULT_OVERDUE_DAYS : null })
          }
        />
        <Input
          type="number"
          min={0}
          max={3650}
          step={1}
          inputMode="numeric"
          aria-label={t('balances.filter.overdueDays')}
          className="w-20"
          disabled={!overdueOn}
          value={value.overdueDays ?? ''}
          onChange={(event) => {
            const days = Number(event.target.value);
            patch({ overdueDays: Number.isInteger(days) && days >= 0 ? days : 0 });
          }}
        />
        <span className="text-sm text-neutral-500">{t('balances.filter.days')}</span>
      </div>
      <Checkbox
        label={t('balances.filter.onHold')}
        checked={value.onHold}
        onChange={(event) => patch({ onHold: event.target.checked })}
      />
      <Checkbox
        label={t('balances.filter.openPromise')}
        checked={value.openPromise}
        onChange={(event) => patch({ openPromise: event.target.checked })}
      />
      {hasActiveFilter(value) && (
        <Button variant="ghost" onClick={() => onChange(NO_FILTERS)}>
          {t('balances.filter.clear')}
        </Button>
      )}
    </div>
  );
}
