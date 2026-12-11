import { describe, expect, it } from 'vitest';
import {
  BLOCK_SIZE,
  blockUsage,
  canVoid,
  parseInvoiceBlock,
  repUsage,
  sortBlocks,
  type InvoiceBlock,
} from './invoiceBlocks';
import {
  moveItem,
  parseRoute,
  parseRouteCustomer,
  routeFormSchema,
  routeIdsForRep,
  routeOrderUpdates,
  sortRouteCustomers,
  findRouteCodeConflict,
  type RouteCustomer,
} from './routes';
import {
  emptyVehicleValues,
  findRegistrationConflict,
  normalizeRegistration,
  parseVehicle,
  toVehicleWrite,
  vehicleFormSchema,
} from './vehicles';

function block(overrides: Partial<InvoiceBlock> = {}): InvoiceBlock {
  return {
    id: 'b1',
    repId: 'r1',
    distributorId: 'd1',
    start: 1,
    end: 300,
    size: BLOCK_SIZE,
    deviceId: 'dev-1',
    status: 'active',
    reservedAt: null,
    voidedAt: null,
    usedAtVoid: null,
    voidedCount: null,
    ...overrides,
  };
}

describe('vehicles', () => {
  it('uses the document id as the stock location id', () => {
    const vehicle = parseVehicle('veh-9', { registrationNo: 'WP CAB-1234', type: 'van' });
    expect(vehicle).toMatchObject({
      id: 'veh-9',
      locationType: 'vehicle',
      locationId: 'veh-9',
      type: 'van',
      repId: null,
      active: true,
    });
  });

  it('falls back to a safe type', () => {
    expect(parseVehicle('v', { type: 'rocket' }).type).toBe('other');
  });

  it('normalises registrations and finds duplicates ignoring spaces and dashes', () => {
    expect(normalizeRegistration('  wp  cab-1234 ')).toBe('WP CAB-1234');
    const existing = [{ id: 'v1', registrationNo: 'WP CAB-1234' }];
    expect(findRegistrationConflict('wpcab1234', existing, null)).toBe(true);
    expect(findRegistrationConflict('WP CAB-1234', existing, 'v1')).toBe(false);
    expect(findRegistrationConflict('WP CAB-9999', existing, null)).toBe(false);
  });

  it('validates the form and leaves the assigned rep out of the write', () => {
    const values = { ...emptyVehicleValues('d1'), registrationNo: 'wp cab-1234', capacityKg: 1500 };
    expect(vehicleFormSchema.safeParse(values).success).toBe(true);
    expect(vehicleFormSchema.safeParse({ ...values, capacityKg: 0 }).success).toBe(false);
    expect(vehicleFormSchema.safeParse({ ...values, capacityKg: 1.5 }).success).toBe(false);
    expect(vehicleFormSchema.safeParse({ ...values, distributorId: '' }).success).toBe(false);
    const write = toVehicleWrite({ ...values, capacityKg: 1500 });
    expect(write).toEqual({
      registrationNo: 'WP CAB-1234',
      type: 'lorry',
      capacityKg: 1500,
      distributorId: 'd1',
      active: true,
    });
    expect('repId' in write).toBe(false);
  });
});

describe('routes', () => {
  it('reads visit days in week order and drops unknown ones', () => {
    const route = parseRoute('r1', {
      name: 'North',
      visitDays: ['fri', 'xyz', 'mon'],
      repIds: ['a'],
    });
    expect(route.visitDays).toEqual(['mon', 'fri']);
    expect(route.repIds).toEqual(['a']);
  });

  it('validates the form: code shape and at least one visit day', () => {
    const base = {
      name: 'North',
      code: 'n1',
      distributorId: 'd1',
      area: '',
      repIds: [],
      visitDays: ['mon'],
      active: true,
    };
    expect(routeFormSchema.parse(base).code).toBe('N1');
    expect(routeFormSchema.safeParse({ ...base, visitDays: [] }).success).toBe(false);
    expect(routeFormSchema.safeParse({ ...base, code: '!' }).success).toBe(false);
    expect(routeFormSchema.safeParse({ ...base, name: ' ' }).success).toBe(false);
  });

  it('finds duplicate route codes and a rep’s routes', () => {
    const routes = [
      parseRoute('r1', { code: 'N1', repIds: ['a'] }),
      parseRoute('r2', { code: 'S1', repIds: ['a', 'b'] }),
    ];
    expect(findRouteCodeConflict('n1', routes, null)).toBe(true);
    expect(findRouteCodeConflict('n1', routes, 'r1')).toBe(false);
    expect(routeIdsForRep(routes, 'a')).toEqual(['r1', 'r2']);
    expect(routeIdsForRep(routes, 'b')).toEqual(['r2']);
  });
});

describe('reordering customers on a route', () => {
  const customers: RouteCustomer[] = [
    { id: 'c', name: 'Cee', address: '', routeOrder: 3 },
    { id: 'a', name: 'Aye', address: '', routeOrder: 1 },
    { id: 'n', name: 'New', address: '', routeOrder: null },
    { id: 'b', name: 'Bee', address: '', routeOrder: 2 },
  ];

  it('sorts by order, with unordered customers last', () => {
    expect(sortRouteCustomers(customers).map((c) => c.id)).toEqual(['a', 'b', 'c', 'n']);
  });

  it('reads routeOrder as null unless it is a positive integer', () => {
    expect(parseRouteCustomer('x', { routeOrder: 0 }).routeOrder).toBeNull();
    expect(parseRouteCustomer('x', { routeOrder: 2.5 }).routeOrder).toBeNull();
    expect(parseRouteCustomer('x', { routeOrder: 4 }).routeOrder).toBe(4);
  });

  it('moves an item without changing the original', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(list, 1, 1)).toEqual(list);
    expect(moveItem(list, 1, 9)).toEqual(list);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });

  it('writes 1..n and only for customers whose order changed', () => {
    const sorted = sortRouteCustomers(customers);
    expect(routeOrderUpdates(sorted, customers)).toEqual([{ id: 'n', routeOrder: 4 }]);
    const swapped = moveItem(sorted, 0, 1);
    expect(routeOrderUpdates(swapped, customers)).toEqual([
      { id: 'b', routeOrder: 1 },
      { id: 'a', routeOrder: 2 },
      { id: 'n', routeOrder: 4 },
    ]);
  });

  it('writes nothing when nothing moved', () => {
    const ordered = sortRouteCustomers(customers).map((c, i) => ({ ...c, routeOrder: i + 1 }));
    expect(routeOrderUpdates(ordered, ordered)).toEqual([]);
  });
});

describe('invoice block usage', () => {
  it('counts used and remaining numbers in an active block', () => {
    expect(blockUsage(block(), 120)).toEqual({
      allocated: 300,
      used: 120,
      voided: 0,
      remaining: 180,
    });
  });

  it('gives up the unused numbers of a voided block', () => {
    const voided = block({ status: 'void', usedAtVoid: 100, voidedCount: 200 });
    expect(blockUsage(voided, 100)).toEqual({
      allocated: 300,
      used: 100,
      voided: 200,
      remaining: 0,
    });
    expect(canVoid(voided)).toBe(false);
    expect(canVoid(block())).toBe(true);
  });

  it('never goes below zero or above the block', () => {
    expect(blockUsage(block(), 999).used).toBe(300);
    expect(blockUsage(block(), 999).remaining).toBe(0);
    expect(blockUsage(block(), -5).used).toBe(0);
  });

  it('totals a rep across blocks', () => {
    const blocks = [
      block({ id: 'b1' }),
      block({ id: 'b2', start: 301, end: 600, status: 'void', usedAtVoid: 50, voidedCount: 250 }),
      block({ id: 'b3', start: 601, end: 900 }),
    ];
    expect(repUsage(blocks, 350)).toEqual({
      allocated: 900,
      used: 350,
      voided: 250,
      remaining: 300,
    });
    expect(repUsage([], 0)).toEqual({ allocated: 0, used: 0, voided: 0, remaining: 0 });
  });

  it('reads a block document and sorts newest first', () => {
    const parsed = parseInvoiceBlock('b9', {
      repId: 'r1',
      start: 301,
      end: 600,
      deviceId: 'd',
      status: 'void',
      usedAtVoid: 10,
      voidedCount: 290,
    });
    expect(parsed).toMatchObject({ size: 300, status: 'void', usedAtVoid: 10, voidedCount: 290 });
    expect(sortBlocks([block({ start: 1 }), parsed]).map((b) => b.start)).toEqual([301, 1]);
  });
});
