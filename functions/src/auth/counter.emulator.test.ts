import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { nextCounter } from './counter';

describe('nextCounter (Firestore emulator)', () => {
  it('hands out consecutive numbers per counter name', async () => {
    const companyId = `co-${randomUUID()}`;
    expect(await nextCounter(companyId, 'order')).toBe(1);
    expect(await nextCounter(companyId, 'order')).toBe(2);
    expect(await nextCounter(companyId, 'grn')).toBe(1);
  });

  it('never repeats a number under concurrent calls', async () => {
    const companyId = `co-${randomUUID()}`;
    const values = await Promise.all(
      Array.from({ length: 12 }, () => nextCounter(companyId, 'bill')),
    );
    expect(new Set(values).size).toBe(12);
    expect([...values].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('keeps companies separate and rejects bad names', async () => {
    expect(await nextCounter(`co-${randomUUID()}`, 'order')).toBe(1);
    await expect(nextCounter('co-x', '../bad')).rejects.toThrow(/Invalid counter name/);
  });
});
