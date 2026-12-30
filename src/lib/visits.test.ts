import { describe, expect, it } from 'vitest';
import type { Route } from './routes';
import {
  checkGps,
  parseVisitRecord,
  planDay,
  routesOn,
  weekdayOf,
  type PlanCustomer,
  type ShopContact,
} from './visits';

const route = (id: string, extra: Partial<Route> = {}): Route => ({
  id,
  name: id,
  code: id,
  distributorId: 'd1',
  area: '',
  repIds: ['rep1'],
  visitDays: ['tue'],
  active: true,
  ...extra,
});

const shop = (id: string, extra: Partial<PlanCustomer> = {}): PlanCustomer => ({
  id,
  name: id,
  address: '',
  routeId: 'r1',
  routeOrder: 0,
  latitude: null,
  longitude: null,
  active: true,
  createdAt: null,
  ...extra,
});

const TUESDAY = '2026-12-29';

describe('weekdayOf', () => {
  it('reads the weekday of a date', () => {
    expect(weekdayOf(TUESDAY)).toBe('tue');
    expect(weekdayOf('2027-01-03')).toBe('sun');
  });
});

describe('routesOn', () => {
  it('keeps active routes with a rep on that weekday', () => {
    const routes = [
      route('r1'),
      route('r2', { visitDays: ['mon'] }),
      route('r3', { active: false }),
      route('r4', { repIds: [] }),
    ];
    expect(routesOn(routes, TUESDAY).map((r) => r.id)).toEqual(['r1']);
  });
});

describe('planDay', () => {
  it('orders the shops and counts the strongest contact of the rep', () => {
    const contacts: ShopContact[] = [
      { repId: 'rep1', customerId: 'b', kind: 'noSale' },
      { repId: 'rep1', customerId: 'b', kind: 'billed' },
      { repId: 'other', customerId: 'a', kind: 'billed' },
    ];
    const [day] = planDay(
      TUESDAY,
      [route('r1')],
      [shop('c'), shop('b', { routeOrder: 2 }), shop('a', { routeOrder: 1 })],
      contacts,
    );
    expect(day?.stops.map((s) => [s.customerId, s.visit])).toEqual([
      ['a', null],
      ['b', 'billed'],
      ['c', null],
    ]);
    expect(day?.visited).toBe(1);
  });

  it('leaves out inactive shops and shops added after the day', () => {
    const [day] = planDay(
      TUESDAY,
      [route('r1')],
      [
        shop('gone', { active: false }),
        shop('later', { createdAt: new Date('2026-12-30T05:00:00Z') }),
        shop('same', { createdAt: new Date('2026-12-29T05:00:00Z') }),
      ],
      [],
    );
    expect(day?.stops.map((s) => s.customerId)).toEqual(['same']);
  });

  it('joins the routes a rep walks on one day', () => {
    const days = planDay(
      TUESDAY,
      [route('r1'), route('r2', { repIds: ['rep1', 'rep2'] })],
      [shop('a'), shop('b', { routeId: 'r2' })],
      [],
    );
    expect(days.map((d) => [d.repId, d.stops.length])).toEqual([
      ['rep1', 2],
      ['rep2', 1],
    ]);
  });
});

describe('GPS proof', () => {
  const here = { latitude: 6.9271, longitude: 79.8612 };

  it('tells at the shop from away, allowing for the reading error', () => {
    const at = (lat: number, accuracy: number) => ({ location: { lat, lng: 79.8612, accuracy } });
    expect(checkGps(here, at(6.9272, 10))).toEqual({ status: 'at' });
    expect(checkGps(here, at(6.9316, 10))).toMatchObject({ status: 'away' });
    expect(checkGps(here, at(6.9316, 400))).toEqual({ status: 'at' });
    expect(checkGps(here, { location: null })).toEqual({ status: 'noLocation' });
    expect(checkGps({ latitude: null, longitude: null }, at(6.9, 1))).toEqual({
      status: 'noShopLocation',
    });
  });

  it('reads a sale record as proof only and puts the reason on a no sale', () => {
    const record = (customerId: string, extra: Record<string, unknown>) =>
      parseVisitRecord('v', { repId: 'rep1', customerId, location: null, ...extra });
    const [day] = planDay(
      TUESDAY,
      [route('r1')],
      [shop('a'), shop('b'), shop('c')],
      [
        record('a', { outcome: 'noSale', reason: 'closed' }),
        record('b', { outcome: 'sale' }),
        { repId: 'rep1', customerId: 'b', kind: 'billed' },
        record('c', { outcome: 'sale' }),
      ],
    );
    expect(day?.stops.map((s) => [s.visit, s.reason, s.gps?.status ?? null])).toEqual([
      ['noSale', 'closed', 'noLocation'],
      ['billed', null, 'noLocation'],
      [null, null, null],
    ]);
    expect(day?.unproven).toBe(2);
  });
});
