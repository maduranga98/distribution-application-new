import type { Product } from './products';

/**
 * The products a stock form may offer: every active one, plus the one already
 * chosen even if it has since been deactivated. Sorted by code.
 */
export function selectableProducts(products: readonly Product[], keepId = ''): Product[] {
  return products
    .filter((product) => product.active || product.id === keepId)
    .sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
}
