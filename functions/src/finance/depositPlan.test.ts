import { describe, expect, it } from 'vitest';
import { isReadyToBank, planDeposit, type DepositCandidate } from './depositPlan';

const TODAY = '2026-12-13';

const cheque = (over: Partial<DepositCandidate> = {}): DepositCandidate => ({
  type: 'customer',
  method: 'cheque',
  status: 'received',
  chequeDate: '2026-12-10',
  distributorId: 'd1',
  chequeDepositId: '',
  amount: 100_000,
  chequeNo: '000123',
  ...over,
});

function plan(
  payments: Record<string, DepositCandidate | null>,
  callerDistributorId: string | null = 'd1',
  ids: string[] = Object.keys(payments),
) {
  return planDeposit({
    paymentIds: ids,
    payments: new Map(Object.entries(payments)),
    callerDistributorId,
    today: TODAY,
  });
}

describe('isReadyToBank', () => {
  it('is ready on or after the cheque date, and with no date', () => {
    expect(isReadyToBank('2026-12-13', TODAY)).toBe(true);
    expect(isReadyToBank('2026-12-01', TODAY)).toBe(true);
    expect(isReadyToBank('', TODAY)).toBe(true);
    expect(isReadyToBank('2026-12-14', TODAY)).toBe(false);
  });
});

describe('planDeposit', () => {
  it('totals the cheques and puts them in cheque-date order', () => {
    const result = plan({
      b: cheque({ chequeDate: '2026-12-12', amount: 250_000, chequeNo: '2' }),
      a: cheque({ chequeDate: '2026-12-10', amount: 100_000, chequeNo: '1' }),
      c: cheque({ chequeDate: '2026-12-12', amount: 50_000, chequeNo: '1' }),
    });
    expect(result).toEqual({
      ok: true,
      distributorId: 'd1',
      paymentIds: ['a', 'c', 'b'],
      totalAmount: 400_000,
      chequeCount: 3,
    });
  });

  it('counts a repeated id once', () => {
    const result = plan({ a: cheque() }, 'd1', ['a', 'a']);
    expect(result).toMatchObject({ ok: true, chequeCount: 1, totalAmount: 100_000 });
  });

  it('rejects the whole list, naming every offender, when any cheque cannot be banked', () => {
    const result = plan({
      ok: cheque(),
      banked: cheque({ status: 'banked' }),
      bounced: cheque({ status: 'bounced' }),
      cancelled: cheque({ status: 'cancelled' }),
      future: cheque({ chequeDate: '2026-12-20' }),
      cash: cheque({ method: 'cash' }),
      slip: cheque({ chequeDepositId: 'dep1' }),
      missing: null,
    });
    expect(result).toEqual({
      ok: false,
      offenders: [
        { paymentId: 'banked', reason: 'banked' },
        { paymentId: 'bounced', reason: 'bounced' },
        { paymentId: 'cancelled', reason: 'cancelled' },
        { paymentId: 'future', reason: 'post_dated' },
        { paymentId: 'cash', reason: 'not_a_cheque' },
        { paymentId: 'slip', reason: 'on_a_slip' },
        { paymentId: 'missing', reason: 'not_found' },
      ],
    });
  });

  it('keeps a distributor to its own shops cheques', () => {
    expect(plan({ a: cheque({ distributorId: 'd2' }) })).toEqual({
      ok: false,
      offenders: [{ paymentId: 'a', reason: 'not_yours' }],
    });
    expect(plan({ a: cheque({ type: 'distributor' }) })).toEqual({
      ok: false,
      offenders: [{ paymentId: 'a', reason: 'not_yours' }],
    });
  });

  it('lets staff deposit one distributor at a time', () => {
    expect(plan({ a: cheque(), b: cheque({ distributorId: 'd2' }) }, null)).toEqual({
      ok: false,
      offenders: [{ paymentId: 'b', reason: 'other_distributor' }],
    });
    expect(
      plan({ a: cheque({ distributorId: 'd2' }), b: cheque({ distributorId: 'd2' }) }, null),
    ).toMatchObject({
      ok: true,
      distributorId: 'd2',
    });
  });
});
