import { describe, expect, it } from 'vitest';
import { nextRouteCode } from './routes';

describe('nextRouteCode', () => {
  it('starts at R001 and goes above the highest number in use', () => {
    expect(nextRouteCode([])).toBe('R001');
    expect(nextRouteCode([{ code: 'TOWN' }, { code: 'R007' }, { code: 'r2' }])).toBe('R008');
    expect(nextRouteCode([{ code: 'R999' }])).toBe('R1000');
  });
});
