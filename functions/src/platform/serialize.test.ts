import { DocumentReference, GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { initializeApp, getApps } from 'firebase-admin/app';
import { describe, expect, it } from 'vitest';
import { toJson } from './serialize';

describe('toJson', () => {
  it('passes plain values through', () => {
    expect(toJson({ a: 1, b: 'x', c: true, d: null, e: [1, 'y'] })).toEqual({
      a: 1,
      b: 'x',
      c: true,
      d: null,
      e: [1, 'y'],
    });
  });

  it('turns timestamps and dates into ISO strings', () => {
    expect(toJson(Timestamp.fromDate(new Date('2026-12-02T10:00:00Z')))).toBe(
      '2026-12-02T10:00:00.000Z',
    );
    expect(toJson({ at: new Date('2026-12-02T10:00:00Z') })).toEqual({
      at: '2026-12-02T10:00:00.000Z',
    });
  });

  it('turns geo points, bytes and references into plain data', () => {
    expect(toJson(new GeoPoint(6.9, 79.8))).toEqual({ latitude: 6.9, longitude: 79.8 });
    expect(toJson(Buffer.from('hi'))).toBe('aGk=');
    if (getApps().length === 0) initializeApp({ projectId: 'demo-serialize' });
    const reference = getFirestore().doc('companies/c1/users/u1');
    expect(reference).toBeInstanceOf(DocumentReference);
    expect(toJson(reference)).toBe('companies/c1/users/u1');
  });

  it('keeps numbers finite and turns undefined into null', () => {
    expect(toJson(Number.NaN)).toBeNull();
    expect(toJson(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toJson(undefined)).toBeNull();
    expect(toJson({ a: undefined })).toEqual({ a: null });
  });

  it('survives JSON.stringify', () => {
    const value = toJson({ nested: { at: new Date(0), list: [new GeoPoint(1, 2)] } });
    expect(JSON.parse(JSON.stringify(value))).toEqual({
      nested: { at: '1970-01-01T00:00:00.000Z', list: [{ latitude: 1, longitude: 2 }] },
    });
  });
});
