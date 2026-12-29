import { describe, expect, it } from 'vitest';
import {
  buildMaterialRows,
  formatMaterialQty,
  materialValue,
  parseMaterial,
  parseMaterialQty,
} from './materials';

describe('raw material quantities', () => {
  it('reads a typed quantity as whole base units', () => {
    expect(parseMaterialQty('2.5', 'kg')).toBe(2500);
    expect(parseMaterialQty('.001', 'l')).toBe(1);
    expect(parseMaterialQty('40', 'pcs')).toBe(40);
  });

  it('refuses what the unit cannot hold', () => {
    expect(parseMaterialQty('', 'kg')).toBeNull();
    expect(parseMaterialQty('1.0005', 'kg')).toBeNull();
    expect(parseMaterialQty('1.5', 'pcs')).toBeNull();
    expect(parseMaterialQty('-1', 'kg')).toBeNull();
  });

  it('prints base units in the display unit', () => {
    expect(formatMaterialQty(2500, 'kg')).toBe('2.5 kg');
    expect(formatMaterialQty(1, 'l')).toBe('0.001 L');
    expect(formatMaterialQty(7, 'pcs')).toBe('7 pcs');
  });

  it('values stock at the cost per display unit, rounding half up', () => {
    expect(materialValue(2500, 10_000, 'kg')).toBe(25_000);
    expect(materialValue(1, 500, 'kg')).toBe(1);
    expect(materialValue(3, 250, 'pcs')).toBe(750);
  });
});

describe('raw material rows', () => {
  const sugar = parseMaterial('m1', {
    name: 'Sugar',
    unit: 'kg',
    cost: 30_000,
    reorderLevel: 5000,
  });
  const old = parseMaterial('m2', { name: 'Old', unit: 'pcs', active: false });
  const balances = [
    { id: 'a', materialId: 'm1', storeId: 's1', qty: 2000 },
    { id: 'b', materialId: 'm1', storeId: 's2', qty: 1000 },
  ];

  it('adds the stores together and flags low stock for the company', () => {
    const [row, inactive] = buildMaterialRows([sugar, old], balances, '');
    expect(row).toMatchObject({ qty: 3000, value: 90_000, low: true });
    expect(inactive).toMatchObject({ active: false, qty: 0, low: false });
  });

  it('shows one store without a low flag', () => {
    expect(buildMaterialRows([sugar], balances, 's2')[0]).toMatchObject({ qty: 1000, low: false });
  });
});
