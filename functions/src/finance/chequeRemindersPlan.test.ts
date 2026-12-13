import { describe, expect, it } from 'vitest';
import { planChequeReminders, type PendingCheque } from './chequeRemindersPlan';

const TODAY = '2026-12-13';
const cheque = (id: string, chequeDate: string, distributorId = 'd1'): PendingCheque => ({
  id,
  distributorId,
  chequeDate,
});

describe('planChequeReminders', () => {
  it('lists cheques due today and tomorrow in one notification per distributor', () => {
    const plan = planChequeReminders({
      today: TODAY,
      cheques: [
        cheque('a', TODAY),
        cheque('b', '2026-12-14'),
        cheque('c', '2026-12-15'),
        cheque('x', TODAY, 'd2'),
      ],
    });
    expect(plan).toEqual([
      {
        id: 'cheques_due_d1_2026-12-13',
        type: 'due',
        distributorId: 'd1',
        dueToday: 1,
        dueTomorrow: 1,
        stale: 0,
        count: 2,
        chequeIds: ['a', 'b'],
      },
      {
        id: 'cheques_due_d2_2026-12-13',
        type: 'due',
        distributorId: 'd2',
        dueToday: 1,
        dueTomorrow: 0,
        stale: 0,
        count: 1,
        chequeIds: ['x'],
      },
    ]);
  });

  it('writes a separate stale notification for cheques more than 7 days past their date', () => {
    const plan = planChequeReminders({
      today: TODAY,
      cheques: [
        cheque('old', '2026-12-05'),
        cheque('edge', '2026-12-06'),
        cheque('recent', '2026-12-08'),
      ],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      id: 'cheques_stale_d1_2026-12-13',
      type: 'stale',
      count: 1,
      chequeIds: ['old'],
    });
  });

  it('writes both kinds when a distributor has both', () => {
    const plan = planChequeReminders({
      today: TODAY,
      cheques: [cheque('a', TODAY), cheque('old', '2026-11-01')],
    });
    expect(plan.map((item) => item.type)).toEqual(['due', 'stale']);
    expect(plan[0]?.stale).toBe(1);
  });

  it('writes nothing when no cheque is due or stale, and skips cheques with no date', () => {
    expect(
      planChequeReminders({
        today: TODAY,
        cheques: [cheque('a', '2026-12-20'), cheque('b', '2026-12-10'), cheque('n', '')],
      }),
    ).toEqual([]);
    expect(planChequeReminders({ today: TODAY, cheques: [] })).toEqual([]);
  });

  it('rolls over a month end', () => {
    const plan = planChequeReminders({ today: '2026-12-31', cheques: [cheque('a', '2027-01-01')] });
    expect(plan[0]).toMatchObject({ dueTomorrow: 1, dueToday: 0 });
  });
});
