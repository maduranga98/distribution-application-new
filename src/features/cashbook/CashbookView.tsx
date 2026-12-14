import { useMemo, useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useCashbookMonth, useExpensesMonth, useOpeningCash } from '../../data/useCashbook';
import { monthRange, openingFor } from '../../lib/cashbook';
import { dayFigures } from '../../lib/cashbook';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import type { Scope } from '../../lib/scope';
import { Button, Card, EmptyState, Input, Tabs } from '../../ui';
import { AddExpenseDrawer } from './AddExpenseDrawer';
import { BankDepositModal } from './BankDepositModal';
import { CloseDayModal } from './CloseDayModal';
import { DayView } from './DayView';
import { MonthView } from './MonthView';

/**
 * One distributor's cash book: a day (opening cash, entries by kind, closing cash)
 * and a month (collections, expenses by category, net). Only the distributor
 * itself records expenses, bank deposits and the day's count; staff read.
 */
export function CashbookView({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const canWriteAction = useCan('cashbook.write');
  const canWrite = canWriteAction && session.role === 'distributor';
  const today = todayColombo();
  const [date, setDate] = useState(today);
  const [tab, setTab] = useState('day');
  const [dialog, setDialog] = useState<'expense' | 'deposit' | 'close' | null>(null);

  const scope = useMemo<Scope>(() => ({ kind: 'distributor', distributorId }), [distributorId]);
  const { start, end } = useMemo(() => monthRange(date), [date]);
  const entries = useCashbookMonth(session.companyId, scope, start, end);
  const expenses = useExpensesMonth(session.companyId, scope, start, end);
  const monthOpening = useOpeningCash(session.companyId, scope, start);

  const monthEntries = useMemo(() => (entries.status === 'ready' ? entries.rows : []), [entries]);
  const dayEntries = useMemo(
    () => monthEntries.filter((entry) => entry.date === date),
    [monthEntries, date],
  );
  const failure =
    entries.status === 'error'
      ? entries.message
      : expenses.status === 'error'
        ? expenses.message
        : monthOpening.state.status === 'error'
          ? monthOpening.state.message
          : null;
  const loading =
    entries.status === 'loading' ||
    expenses.status === 'loading' ||
    monthOpening.state.status === 'loading';
  const opening = openingFor(
    monthOpening.state.status === 'ready' ? monthOpening.state.value : 0,
    monthEntries,
    date,
  );

  if (failure) {
    return (
      <Card>
        <EmptyState title={t('cashbook.loadError')} description={failure} />
      </Card>
    );
  }

  const closing = dayFigures(opening, dayEntries).closing;
  const items = [
    {
      value: 'day',
      label: t('cashbook.tab.day'),
      content: (
        <DayView
          companyId={session.companyId}
          distributorId={distributorId}
          date={date}
          opening={opening}
          entries={dayEntries}
          loading={loading}
        />
      ),
    },
    {
      value: 'month',
      label: t('cashbook.tab.month'),
      content: (
        <MonthView
          companyId={session.companyId}
          uid={session.user.uid}
          today={today}
          entries={monthEntries}
          expenses={expenses.status === 'ready' ? expenses.rows : []}
          loading={loading}
          canWrite={canWrite}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-sm text-neutral-600">
          {t('cashbook.date')}
          <Input
            type="date"
            max={today}
            value={date}
            onChange={(event) => event.target.value && setDate(event.target.value)}
            className="w-44"
          />
        </label>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog('expense')}>{t('cashbook.action.expense')}</Button>
            <Button variant="secondary" onClick={() => setDialog('deposit')}>
              {t('cashbook.action.deposit')}
            </Button>
            <Button variant="secondary" onClick={() => setDialog('close')}>
              {t('cashbook.action.close')}
            </Button>
          </div>
        )}
      </div>
      <Tabs aria-label={t('cashbook.tabs.label')} items={items} value={tab} onChange={setTab} />

      {canWrite && (
        <>
          <AddExpenseDrawer
            open={dialog === 'expense'}
            companyId={session.companyId}
            uid={session.user.uid}
            distributorId={distributorId}
            scope={scope}
            date={date}
            onClose={() => setDialog(null)}
          />
          <BankDepositModal
            open={dialog === 'deposit'}
            date={date}
            onClose={() => setDialog(null)}
          />
          <CloseDayModal
            open={dialog === 'close'}
            date={date}
            closing={closing}
            onClose={() => setDialog(null)}
          />
        </>
      )}
    </div>
  );
}
