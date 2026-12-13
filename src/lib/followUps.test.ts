import { describe, expect, it } from 'vitest';
import {
  brokenPromises,
  customersWithOpenPromise,
  dueToday,
  parseFollowUp,
  toStoredFollowUp,
  validateDraft,
  type FollowUp,
  type FollowUpDraft,
} from './followUps';

const row = (over: Partial<FollowUp> = {}): FollowUp => ({
  id: 'f1',
  distributorId: 'd1',
  customerId: 'c1',
  type: 'call',
  dueDate: '2026-12-13',
  promisedAmount: null,
  promisedDate: '',
  balanceAtPromise: null,
  status: 'open',
  note: '',
  createdBy: 'u1',
  createdAt: null,
  ...over,
});

describe('parseFollowUp', () => {
  it('reads a document tolerantly', () => {
    expect(
      parseFollowUp('x', {
        type: 'promise',
        status: 'broken',
        promisedAmount: 5000,
        balanceAtPromise: 9000,
        dueDate: '2026-12-01',
      }),
    ).toMatchObject({
      id: 'x',
      type: 'promise',
      status: 'broken',
      promisedAmount: 5000,
      balanceAtPromise: 9000,
    });
    expect(parseFollowUp('y', { type: 'x', status: 'y', promisedAmount: 1.5 })).toMatchObject({
      type: 'call',
      status: 'open',
      promisedAmount: null,
    });
    expect(parseFollowUp('z', null).dueDate).toBe('');
  });
});

describe('lists', () => {
  it('dueToday keeps open follow-ups due today or earlier, oldest first', () => {
    const rows = [
      row({ id: 'late', dueDate: '2026-12-10' }),
      row({ id: 'today' }),
      row({ id: 'tomorrow', dueDate: '2026-12-14' }),
      row({ id: 'done', status: 'done', dueDate: '2026-12-01' }),
      row({ id: 'broken', status: 'broken', dueDate: '2026-12-01' }),
    ];
    expect(dueToday(rows, '2026-12-13').map((r) => r.id)).toEqual(['late', 'today']);
  });

  it('finds open and broken promises', () => {
    const rows = [
      row({ id: 'a', type: 'promise', customerId: 'c1' }),
      row({ id: 'b', type: 'promise', status: 'broken', customerId: 'c2' }),
      row({ id: 'c', type: 'call', customerId: 'c3' }),
      row({ id: 'd', type: 'promise', status: 'done', customerId: 'c4' }),
    ];
    expect([...customersWithOpenPromise(rows)]).toEqual(['c1']);
    expect(brokenPromises(rows).map((r) => r.id)).toEqual(['b']);
  });
});

describe('drafts', () => {
  const call: FollowUpDraft = {
    type: 'call',
    dueDate: '2026-12-14',
    note: ' ring ',
    promisedAmount: null,
    promisedDate: '',
  };

  it('validates the date, the note and, for a promise, its date and amount', () => {
    expect(validateDraft(call)).toEqual([]);
    expect(validateDraft({ ...call, dueDate: '' })).toEqual(['dueDate']);
    expect(validateDraft({ ...call, note: 'x'.repeat(501) })).toEqual(['note']);
    const promise: FollowUpDraft = {
      ...call,
      type: 'promise',
      promisedDate: '2026-12-20',
      promisedAmount: 5000,
    };
    expect(validateDraft(promise)).toEqual([]);
    expect(validateDraft({ ...promise, promisedDate: '' })).toEqual(['promisedDate']);
    expect(validateDraft({ ...promise, promisedAmount: 0 })).toEqual(['promisedAmount']);
    expect(validateDraft({ ...promise, promisedAmount: null })).toEqual([]);
  });

  it('stores a promise with the shop balance it started from, and a call without', () => {
    const context = { distributorId: 'd1', customerId: 'c1', balance: 90000 };
    expect(toStoredFollowUp(call, context)).toEqual({
      distributorId: 'd1',
      customerId: 'c1',
      type: 'call',
      dueDate: '2026-12-14',
      status: 'open',
      note: 'ring',
    });
    expect(
      toStoredFollowUp(
        { ...call, type: 'promise', promisedDate: '2026-12-20', promisedAmount: 5000 },
        context,
      ),
    ).toMatchObject({
      type: 'promise',
      promisedDate: '2026-12-20',
      promisedAmount: 5000,
      balanceAtPromise: 90000,
    });
    expect(
      toStoredFollowUp({ ...call, type: 'promise', promisedDate: '2026-12-20' }, context),
    ).not.toHaveProperty('promisedAmount');
  });
});
