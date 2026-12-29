import { describe, expect, it } from 'vitest';
import { isBrokenFirestore, savedCopyOff, turnSavedCopyOff } from './savedCopy';

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('turnSavedCopyOff', () => {
  it('turns it off once, so a reload cannot loop', () => {
    const store = memoryStore();
    expect(savedCopyOff(store)).toBe(false);
    expect(turnSavedCopyOff(true, store)).toBe(true);
    expect(savedCopyOff(store)).toBe(true);
    expect(turnSavedCopyOff(true, store)).toBe(false);
  });

  it('does nothing offline', () => {
    const store = memoryStore();
    expect(turnSavedCopyOff(false, store)).toBe(false);
    expect(savedCopyOff(store)).toBe(false);
  });

  it('does nothing when the flag cannot be kept', () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(turnSavedCopyOff(true, full)).toBe(false);
    expect(turnSavedCopyOff(true, null)).toBe(false);
  });
});

describe('isBrokenFirestore', () => {
  it('matches only the SDK crash', () => {
    expect(
      isBrokenFirestore(
        new Error('FIRESTORE (10.14.1) INTERNAL ASSERTION FAILED: Unexpected state'),
      ),
    ).toBe(true);
    expect(isBrokenFirestore(new Error('Missing or insufficient permissions.'))).toBe(false);
  });
});
