import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './errorReport';

describe('reportError', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs an Error with its message and context', () => {
    vi.stubGlobal('window', { location: { pathname: '/orders' } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    reportError(new Error('boom'), { componentStack: 'in Foo' });
    expect(spy).toHaveBeenCalledWith(
      'ui-error',
      expect.objectContaining({ message: 'boom', componentStack: 'in Foo', path: '/orders' }),
    );
  });

  it('handles a thrown string and never throws itself', () => {
    vi.stubGlobal('window', { location: { pathname: '/' } });
    vi.spyOn(console, 'error').mockImplementation(() => {
      throw new Error('console is broken');
    });
    expect(() => reportError('plain text')).not.toThrow();
  });
});
