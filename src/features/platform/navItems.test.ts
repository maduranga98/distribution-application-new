import { describe, expect, it } from 'vitest';
import { PLATFORM_NAV } from './navItems';

function current(pathname: string): string[] {
  return PLATFORM_NAV.filter((item) => item.match(pathname)).map((item) => item.to);
}

describe('the platform sidebar', () => {
  it('has Companies, Create company, Demo data and Platform users, and nothing else', () => {
    expect(PLATFORM_NAV.map((item) => item.titleKey)).toEqual([
      'platform.nav.companies',
      'platform.nav.create',
      'platform.nav.demo',
      'platform.nav.users',
    ]);
  });

  it('marks exactly one place as current', () => {
    expect(current('/platform')).toEqual(['/platform']);
    expect(current('/platform/companies/new')).toEqual(['/platform/companies/new']);
    expect(current('/platform/users')).toEqual(['/platform/users']);
  });

  it('keeps Companies current on a company’s page and in support mode', () => {
    expect(current('/platform/companies/abc123')).toEqual(['/platform']);
    expect(current('/platform/support/abc123')).toEqual(['/platform']);
  });

  it('marks nothing for an unknown page', () => {
    expect(current('/platform/whatever')).toEqual([]);
  });
});
