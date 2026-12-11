import { describe, expect, it } from 'vitest';
import clientCode from './billing.ts?raw';
import clientTests from './billing.test.ts?raw';
import serverCode from '../../functions/src/billing/calc.ts?raw';
import serverTests from '../../functions/src/billing/calc.test.ts?raw';

/**
 * The bill arithmetic lives twice: once for the dashboard and once for the
 * Cloud Functions (which cannot import from the app). The two must stay
 * identical, along with their tests.
 */
describe('billing calculation copies', () => {
  it('keeps the dashboard and functions code identical', () => {
    expect(clientCode).toBe(serverCode);
  });

  it('keeps their tests identical apart from the import path', () => {
    expect(clientTests.replace("from './billing'", "from './calc'")).toBe(serverTests);
  });
});
