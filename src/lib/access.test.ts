import { describe, expect, it } from 'vitest';
import { canAccess, isCompanyMode, isRole } from './access';

describe('canAccess', () => {
  const access = { roles: ['owner', 'manager'], modes: ['principal'] } as const;

  it('allows a listed role in a listed mode', () => {
    expect(canAccess(access, 'owner', 'principal')).toBe(true);
  });

  it('hides by role', () => {
    expect(canAccess(access, 'rep', 'principal')).toBe(false);
  });

  it('hides by company mode', () => {
    expect(canAccess(access, 'owner', 'direct')).toBe(false);
  });
});

describe('type guards', () => {
  it('recognise valid values only', () => {
    expect(isRole('owner')).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
    expect(isCompanyMode('direct')).toBe(true);
    expect(isCompanyMode('self')).toBe(false);
  });
});
