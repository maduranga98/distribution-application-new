import { describe, expect, it, vi } from 'vitest';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { callable, documentIds } from './log';

const request = {
  auth: { uid: 'u1', token: { companyId: 'c1', role: 'owner' } },
  data: {},
} as unknown as CallableRequest<unknown>;

describe('documentIds', () => {
  it('keeps only id-like string fields', () => {
    expect(documentIds({ orderId: 'o1', billNo: 'DB-1', total: 5, name: 'x' })).toEqual({
      orderId: 'o1',
      billNo: 'DB-1',
    });
  });
  it('tolerates non-objects', () => {
    expect(documentIds(null)).toEqual({});
    expect(documentIds('x')).toEqual({});
  });
});

describe('callable', () => {
  it('returns the result', async () => {
    const run = callable('t', async () => ({ orderId: 'o1' }));
    await expect(run(request)).resolves.toEqual({ orderId: 'o1' });
  });

  it('passes HttpsError through unchanged', async () => {
    const run = callable('t', async () => {
      throw new HttpsError('permission-denied', 'no');
    });
    await expect(run(request)).rejects.toMatchObject({ code: 'permission-denied', message: 'no' });
  });

  it('hides unexpected errors behind a plain internal error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = callable('t', async () => {
      throw new Error('secret stack detail');
    });
    const error = await run(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpsError);
    expect((error as HttpsError).code).toBe('internal');
    expect((error as HttpsError).message).not.toContain('secret');
  });
});
