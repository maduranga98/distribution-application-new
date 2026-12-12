import { describe, expect, it } from 'vitest';
import { usersToChange } from './setCompanyStatus';
import { countedChanged } from './stats';

describe('usersToChange', () => {
  const users = [
    { uid: 'owner', active: true },
    { uid: 'rep1', active: true },
    { uid: 'gone', active: false },
  ];

  it('disables everybody when suspending', () => {
    expect(usersToChange('suspended', users)).toEqual(['owner', 'rep1', 'gone']);
  });

  it('re-enables only those the company had not switched off', () => {
    expect(usersToChange('active', users)).toEqual(['owner', 'rep1']);
  });

  it('does nothing for a company with no users', () => {
    expect(usersToChange('suspended', [])).toEqual([]);
    expect(usersToChange('active', [])).toEqual([]);
  });
});

describe('countedChanged', () => {
  it('counts a document that is created, removed or switched on or off', () => {
    expect(countedChanged(undefined, { active: true })).toBe(true);
    expect(countedChanged({ active: true }, undefined)).toBe(true);
    expect(countedChanged({ active: true }, { active: false })).toBe(true);
    expect(countedChanged({ active: false }, { active: true })).toBe(true);
  });

  it('ignores edits that do not change whether it counts', () => {
    expect(countedChanged({ active: true, name: 'a' }, { active: true, name: 'b' })).toBe(false);
    expect(countedChanged({ active: false }, { active: false })).toBe(false);
    expect(countedChanged(undefined, { active: false })).toBe(false);
  });

  it('can narrow to one kind of document, such as reps', () => {
    const isRep = (data: Record<string, unknown>) => data.role === 'rep';
    expect(countedChanged(undefined, { active: true, role: 'manager' }, isRep)).toBe(false);
    expect(countedChanged(undefined, { active: true, role: 'rep' }, isRep)).toBe(true);
    expect(
      countedChanged({ active: true, role: 'rep' }, { active: true, role: 'manager' }, isRep),
    ).toBe(true);
  });
});
