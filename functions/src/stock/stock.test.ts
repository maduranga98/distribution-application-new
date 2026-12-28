import { describe, expect, it } from 'vitest';
import { planInvoiceMovements } from './invoices';
import { balanceDistributorId, balanceId, isTracked, parseLocation } from './locations';
import { checkMovement, legsOf, vehiclesToVerify } from './movement';

describe('parseLocation', () => {
  it('reads stores, distributors, customers and vehicles', () => {
    expect(parseLocation('store_abc')).toEqual({ location: 'store_abc', kind: 'store', id: 'abc' });
    expect(parseLocation('dist_self')).toEqual({
      location: 'dist_self',
      kind: 'distributor',
      id: 'self',
    });
    expect(parseLocation('cust_9')).toEqual({ location: 'cust_9', kind: 'customer', id: '9' });
    expect(parseLocation('V1abc')).toEqual({ location: 'V1abc', kind: 'vehicle', id: 'V1abc' });
  });

  it('reads the in-transit location of a GRN as a tracked place that belongs to the movement distributor', () => {
    const transit = parseLocation('transit_g1');
    expect(transit).toEqual({ location: 'transit_g1', kind: 'transit', id: 'g1' });
    expect(isTracked(transit!)).toBe(true);
    expect(balanceDistributorId(transit!, 'd1')).toBe('d1');
    expect(parseLocation('transit_')).toBeNull();
  });

  it('reads a market returns area as a tracked place that belongs to its distributor', () => {
    const returns = parseLocation('ret_d1');
    expect(returns).toEqual({ location: 'ret_d1', kind: 'returns', id: 'd1' });
    expect(isTracked(returns!)).toBe(true);
    expect(balanceDistributorId(returns!, null)).toBe('d1');
    expect(balanceDistributorId(returns!, 'd2')).toBe('d1');
    expect(parseLocation('ret_')).toBeNull();
  });

  it('rejects empty ids, unsafe characters and non-strings', () => {
    for (const bad of [
      '',
      'store_',
      'dist_',
      'ret_',
      'a/b',
      'a b',
      'x'.repeat(101),
      5,
      null,
      undefined,
    ]) {
      expect(parseLocation(bad)).toBeNull();
    }
  });

  it('keeps balances only for stores, distributors and vehicles', () => {
    expect(isTracked(parseLocation('store_a')!)).toBe(true);
    expect(isTracked(parseLocation('v1')!)).toBe(true);
    expect(isTracked(parseLocation('cust_a')!)).toBe(false);
    expect(balanceId('store_a', 'p1')).toBe('store_a_p1');
  });

  it('scopes balances to a distributor except for stores', () => {
    expect(balanceDistributorId(parseLocation('store_a')!, 'd1')).toBeNull();
    expect(balanceDistributorId(parseLocation('dist_d2')!, 'd1')).toBe('d2');
    expect(balanceDistributorId(parseLocation('v1')!, 'd1')).toBe('d1');
    expect(balanceDistributorId(parseLocation('v1')!, null)).toBeNull();
  });
});

describe('checkMovement', () => {
  const base = { type: 'load', productId: 'p1', qty: 5, fromLocation: 'store_a', toLocation: 'v1' };

  it('accepts a valid movement and splits it into signed legs', () => {
    const checked = checkMovement({ ...base, distributorId: 'd1' });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(legsOf(checked.movement).map((l) => [l.location.location, l.delta])).toEqual([
      ['store_a', -5],
      ['v1', 5],
    ]);
    expect(checked.movement.distributorId).toBe('d1');
  });

  it('ignores the customer side when building legs', () => {
    const checked = checkMovement({
      ...base,
      type: 'sale',
      fromLocation: 'v1',
      toLocation: 'cust_1',
    });
    if (!checked.ok) throw new Error('expected ok');
    expect(legsOf(checked.movement)).toHaveLength(1);
  });

  it.each([
    ['unknown type', { type: 'gift' }],
    ['no product', { productId: '' }],
    ['zero quantity', { qty: 0 }],
    ['fractional quantity', { qty: 1.5 }],
    ['negative quantity', { qty: -2 }],
    ['huge quantity', { qty: 2_000_000_000 }],
    ['no locations', { fromLocation: null, toLocation: null }],
    ['same location', { toLocation: 'store_a' }],
    ['unsafe location', { toLocation: 'a/b' }],
    ['opening with a from', { type: 'opening' }],
    ['damage with a to', { type: 'damage' }],
    ['adjustment with both sides', { type: 'adjustment' }],
  ])('rejects %s', (_name, patch) => {
    expect(checkMovement({ ...base, ...patch }).ok).toBe(false);
  });

  it('accepts a write-off only as stock leaving a tracked location', () => {
    expect(checkMovement({ ...base, type: 'writeoff', toLocation: null }).ok).toBe(true);
    expect(
      checkMovement({ ...base, type: 'writeoff', fromLocation: 'ret_d1', toLocation: null }).ok,
    ).toBe(true);
    expect(checkMovement({ ...base, type: 'writeoff' }).ok).toBe(false);
    expect(
      checkMovement({ ...base, type: 'writeoff', fromLocation: null, toLocation: 'v1' }).ok,
    ).toBe(false);
    const checked = checkMovement({ ...base, type: 'writeoff', toLocation: null });
    if (!checked.ok) throw new Error('expected ok');
    expect(legsOf(checked.movement).map((l) => [l.location.location, l.delta])).toEqual([
      ['store_a', -5],
    ]);
  });

  it('tracks a returns area and never sells from it', () => {
    const into = checkMovement({
      ...base,
      type: 'return',
      fromLocation: 'cust_c1',
      toLocation: 'ret_d1',
    });
    if (!into.ok) throw new Error('expected ok');
    expect(legsOf(into.movement).map((l) => [l.location.location, l.delta])).toEqual([
      ['ret_d1', 5],
    ]);
    expect(
      checkMovement({ ...base, type: 'sale', fromLocation: 'ret_d1', toLocation: 'cust_c1' }).ok,
    ).toBe(false);
  });

  it('accepts opening, damage and one-sided adjustments', () => {
    expect(checkMovement({ ...base, type: 'opening', fromLocation: null }).ok).toBe(true);
    expect(checkMovement({ ...base, type: 'damage', toLocation: null }).ok).toBe(true);
    expect(checkMovement({ ...base, type: 'adjustment', toLocation: null }).ok).toBe(true);
    expect(checkMovement({ ...base, type: 'adjustment', fromLocation: null }).ok).toBe(true);
  });
});

describe('planInvoiceMovements', () => {
  it('brings the goods returned on a bill back to the vehicle', () => {
    const plan = planInvoiceMovements('b1', {
      type: 'sale',
      distributorId: 'd1',
      vehicleId: 'v1',
      customerId: 'c1',
      lines: [{ productId: 'p1', qty: 3 }],
      returnLines: [{ productId: 'p2', qty: 1 }],
    });
    expect(plan.kind === 'planned' && plan.movements.map((m) => [m.id, m.data.type])).toEqual([
      ['inv_b1_0', 'sale'],
      ['inv_b1_r0', 'return'],
    ]);
    expect(plan.kind === 'planned' && plan.movements[1]?.data).toMatchObject({
      fromLocation: 'cust_c1',
      toLocation: 'v1',
    });
  });

  const sale = {
    type: 'sale',
    distributorId: 'd1',
    vehicleId: 'v1',
    customerId: 'c1',
    createdBy: 'rep1',
    lines: [
      { productId: 'p1', qty: 3 },
      { productId: 'p2', qty: 1 },
    ],
  };

  it('moves stock from the vehicle to the customer, one movement per line', () => {
    const plan = planInvoiceMovements('i1', sale);
    if (plan.kind !== 'planned') throw new Error('expected a plan');
    expect(plan.errors).toEqual([]);
    expect(plan.movements.map((m) => m.id)).toEqual(['inv_i1_0', 'inv_i1_1']);
    expect(plan.movements[0]?.data).toMatchObject({
      type: 'sale',
      productId: 'p1',
      qty: 3,
      fromLocation: 'v1',
      toLocation: 'cust_c1',
      refType: 'invoice',
      refId: 'i1',
      createdBy: 'rep1',
      distributorId: 'd1',
    });
  });

  it('moves returned stock from the customer back to the vehicle', () => {
    const plan = planInvoiceMovements('i2', { ...sale, type: 'return' });
    if (plan.kind !== 'planned') throw new Error('expected a plan');
    expect(plan.movements[0]?.data).toMatchObject({ fromLocation: 'cust_c1', toLocation: 'v1' });
  });

  it('uses the distributor warehouse when there is no vehicle', () => {
    const plan = planInvoiceMovements('i3', { ...sale, vehicleId: undefined });
    if (plan.kind !== 'planned') throw new Error('expected a plan');
    expect(plan.movements[0]?.data.fromLocation).toBe('dist_d1');
  });

  it('records bad lines as errors and keeps the good ones', () => {
    const plan = planInvoiceMovements('i4', {
      ...sale,
      lines: [
        { productId: 'p1', qty: 2 },
        { productId: '', qty: 1 },
        { productId: 'p3', qty: 0 },
        'x',
      ],
    });
    if (plan.kind !== 'planned') throw new Error('expected a plan');
    expect(plan.movements).toHaveLength(1);
    expect(plan.errors.map((e) => e.lineIndex)).toEqual([1, 2, 3]);
  });

  it('ignores other invoice types and junk', () => {
    expect(planInvoiceMovements('i5', { ...sale, type: 'quote' })).toEqual({ kind: 'ignored' });
    expect(planInvoiceMovements('i6', null)).toEqual({ kind: 'ignored' });
  });
});

describe('vehiclesToVerify', () => {
  const moved = (patch: Record<string, unknown>) => {
    const checked = checkMovement({
      type: 'adjustment',
      productId: 'p1',
      qty: 2,
      fromLocation: null,
      toLocation: 'veh1',
      distributorId: 'd1',
      ...patch,
    });
    if (!checked.ok) throw new Error('expected ok');
    return checked.movement;
  };

  it('names the vehicle of a manual adjustment that carries a distributor', () => {
    expect(vehiclesToVerify(moved({}), 'manual')).toEqual(['veh1']);
    expect(
      vehiclesToVerify(
        moved({ type: 'writeoff', fromLocation: 'veh1', toLocation: null }),
        'manual',
      ),
    ).toEqual(['veh1']);
  });

  it('skips warehouses, stores, function-made movements and movements without a distributor', () => {
    expect(vehiclesToVerify(moved({ toLocation: 'dist_d1' }), 'manual')).toEqual([]);
    expect(vehiclesToVerify(moved({ toLocation: 'store_s1' }), 'manual')).toEqual([]);
    expect(vehiclesToVerify(moved({}), 'invoice')).toEqual([]);
    expect(vehiclesToVerify(moved({ distributorId: null }), 'manual')).toEqual([]);
    expect(vehiclesToVerify(moved({ type: 'load', fromLocation: 'store_a' }), 'manual')).toEqual(
      [],
    );
  });
});
