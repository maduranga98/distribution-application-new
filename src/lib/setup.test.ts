import { describe, expect, it } from 'vitest';
import { buildChecklist, isProfileComplete, type SetupStep } from './setup';
import { parseCompanyDoc } from './settings';

const none: Record<SetupStep, boolean> = {
  profile: false,
  distributor: false,
  product: false,
  store: false,
  rep: false,
};

describe('isProfileComplete', () => {
  it('needs name, address and phone', () => {
    expect(isProfileComplete(parseCompanyDoc({ name: 'Acme' }))).toBe(false);
    expect(
      isProfileComplete(
        parseCompanyDoc({ name: 'Acme', settings: { address: 'Colombo', phone: '0112345678' } }),
      ),
    ).toBe(true);
    expect(
      isProfileComplete(
        parseCompanyDoc({ name: ' ', settings: { address: 'Colombo', phone: '0112345678' } }),
      ),
    ).toBe(false);
  });
});

describe('buildChecklist', () => {
  it('lists all five steps in principal mode', () => {
    const items = buildChecklist('principal', { ...none, store: true });
    expect(items.map((item) => item.step)).toEqual([
      'profile',
      'distributor',
      'product',
      'store',
      'rep',
    ]);
    expect(items.filter((item) => item.done).map((item) => item.step)).toEqual(['store']);
  });

  it('drops the distributor step in direct mode', () => {
    const items = buildChecklist('direct', none);
    expect(items.map((item) => item.step)).not.toContain('distributor');
    expect(items).toHaveLength(4);
  });
});
