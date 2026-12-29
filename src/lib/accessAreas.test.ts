import { describe, expect, it } from 'vitest';
import { AREAS as FUNCTION_AREAS } from '../../functions/src/auth/areas';
import { visibleGroups } from '../app/navigation';
import { AREAS, areaAllows, readAreas } from './accessAreas';

function menu(off: Parameters<typeof areaAllows>[0]): string[] {
  return visibleGroups('manager', 'principal', { companySeesShopData: true, off }).flatMap(
    (group) => group.items.map((item) => item.to),
  );
}

describe('access areas', () => {
  it('matches the list the functions check', () => {
    expect([...AREAS]).toEqual([...FUNCTION_AREAS]);
  });

  it('reads only known areas from a claim', () => {
    expect(readAreas(['finance', 'nope', 3])).toEqual(['finance']);
    expect(readAreas(undefined)).toEqual([]);
  });

  it('refuses the actions of a switched-off area only', () => {
    expect(areaAllows(['finance'], 'payment.create')).toBe(false);
    expect(areaAllows(['finance'], 'order.create')).toBe(true);
    expect(areaAllows(undefined, 'payment.create')).toBe(true);
  });

  it('hides switched-off pages and the company team from a restricted manager', () => {
    expect(menu([])).toEqual(
      expect.arrayContaining([
        '/distributors',
        '/reps',
        '/company-team',
        '/fleet',
        '/routes',
        '/payments',
      ]),
    );
    const restricted = menu(['finance', 'reps']);
    for (const hidden of [
      '/accounts',
      '/payments',
      '/balances',
      '/cashbook',
      '/reps',
      '/fleet',
      '/routes',
    ]) {
      expect(restricted).not.toContain(hidden);
    }
    expect(restricted).not.toContain('/company-team');
    expect(restricted).toContain('/distributors');
    expect(restricted).not.toContain('/team');
  });
});
