import { describe, expect, it } from 'vitest';
import { generateRepPassword } from './password';
import { canEditUser, profileAllowsUser, type Caller } from './policy';
import { readOff } from './areas';

const manager: Caller = { uid: 'm', companyId: 'c', role: 'manager', distributorId: null };

describe('access profiles', () => {
  it('reads only known areas from a claim', () => {
    expect(readOff(['reps', 'nope'])).toEqual(['reps']);
    expect(readOff('reps')).toEqual([]);
  });

  it('keeps a restricted manager from creating or changing staff', () => {
    const restricted: Caller = { ...manager, off: ['finance'] };
    expect(profileAllowsUser(restricted, 'store')).toBe(false);
    expect(profileAllowsUser(restricted, 'rep')).toBe(true);
    expect(canEditUser(restricted, { uid: 's', role: 'store', distributorId: null })).toBe(false);
    expect(canEditUser(manager, { uid: 's', role: 'store', distributorId: null })).toBe(true);
  });

  it('refuses reps and distributor logins when their area is off', () => {
    expect(profileAllowsUser({ ...manager, off: ['reps'] }, 'rep')).toBe(false);
    expect(profileAllowsUser({ ...manager, off: ['distributors'] }, 'distributor')).toBe(false);
  });
});

describe('rep passwords', () => {
  it('are six digits that are not a run or a repeat', () => {
    for (let i = 0; i < 500; i += 1) {
      const pin = generateRepPassword();
      expect(pin).toMatch(/^\d{6}$/);
      expect(['123456', '654321', '111111', '000000']).not.toContain(pin);
    }
  });
});
