import { describe, expect, it } from 'vitest';
import { parseMaterial } from './materials';
import { materialsCost, parseRecipe, requirements } from './recipes';

const recipe = parseRecipe('p1', {
  outputQty: 24,
  lines: [
    { materialId: 'sugar', qty: 1000 },
    { materialId: 'cap', qty: 24 },
  ],
});

describe('requirements', () => {
  it('scales the batch and rounds a part unit up', () => {
    const need = requirements(recipe, 36, new Map([['sugar', 5000]]));
    expect(need).toEqual([
      { materialId: 'sugar', qty: 1500, onHand: 5000, short: false },
      { materialId: 'cap', qty: 36, onHand: 0, short: true },
    ]);
    expect(requirements(recipe, 1, new Map())[0]?.qty).toBe(42);
  });

  it('asks for nothing until a quantity is made', () => {
    expect(requirements(recipe, 0, new Map())).toEqual([]);
  });

  it('costs the materials at their cost per unit', () => {
    const materials = new Map([
      ['sugar', parseMaterial('sugar', { unit: 'kg', cost: 30_000 })],
      ['cap', parseMaterial('cap', { unit: 'pcs', cost: 200 })],
    ]);
    expect(materialsCost(requirements(recipe, 24, new Map()), materials)).toBe(34_800);
  });
});
