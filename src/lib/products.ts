/**
 * Products: types, validation, barcode checks, reading documents, audit
 * diffs, duplicate detection and list filters.
 *
 * Money is integer LKR cents per base unit. Stock quantities and the reorder
 * level are in base units. Error messages in the schema are message keys,
 * translated at display.
 */

import { z } from 'zod';
import { BASE_UNITS, DEFAULT_BASE_UNIT, MAX_PACK_SIZE, MAX_QUANTITY, isBaseUnit } from './units';
import { PRICE_FIELDS, MAX_PRICE_CENTS, type PriceField, type Prices } from './pricing';
import { isRecord, readBool, readDate, readInt, readText } from './readers';
import { diffValues, type Scalar, type ValueChanges } from './settings';

// ---------------------------------------------------------------- barcodes

const EAN13 = /^\d{13}$/;
const FREE_BARCODE = /^[A-Za-z0-9._/-]{1,40}$/;

/** Whether `text` is 13 digits with a correct EAN-13 check digit. */
export function isValidEan13(text: string): boolean {
  if (!EAN13.test(text)) return false;
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    sum += Number(text.charAt(index)) * (index % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10 === Number(text.charAt(12));
}

export type BarcodeCheck = 'ok' | 'ean13' | 'format';

/**
 * Empty is fine. Exactly 13 digits must be a valid EAN-13. Anything else is
 * free text: letters, digits and . _ / - up to 40 characters, no spaces.
 */
export function checkBarcode(text: string): BarcodeCheck {
  if (text === '') return 'ok';
  if (EAN13.test(text)) return isValidEan13(text) ? 'ok' : 'ean13';
  return FREE_BARCODE.test(text) ? 'ok' : 'format';
}

// ------------------------------------------------------------------ schema

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._/-]{0,29}$/;

const requiredText = (max: number) =>
  z
    .string({ error: 'products.error.required' })
    .trim()
    .min(1, { error: 'products.error.required' })
    .max(max, { error: 'products.error.tooLong' });

const optionalText = (max: number) =>
  z
    .string({ error: 'products.error.required' })
    .trim()
    .max(max, { error: 'products.error.tooLong' });

const price = z
  .number({ error: 'products.error.number' })
  .int({ error: 'products.error.number' })
  .min(0, { error: 'products.error.negativePrice' })
  .max(MAX_PRICE_CENTS, { error: 'products.error.priceTooLarge' });

export const productSchema = z
  .object({
    code: z
      .string({ error: 'products.error.required' })
      .trim()
      .toUpperCase()
      .regex(CODE_PATTERN, { error: 'products.error.code' }),
    name: requiredText(120),
    nameSi: optionalText(120),
    categoryId: z
      .string({ error: 'products.error.categoryRequired' })
      .min(1, { error: 'products.error.categoryRequired' }),
    brandId: z.string({ error: 'products.error.required' }),
    baseUnit: z.enum(BASE_UNITS, { error: 'products.error.unit' }),
    packSize: z
      .number({ error: 'products.error.number' })
      .int({ error: 'products.error.integer' })
      .min(1, { error: 'products.error.packSize' })
      .max(MAX_PACK_SIZE, { error: 'products.error.packSize' }),
    barcode: z
      .string({ error: 'products.error.required' })
      .trim()
      .superRefine((value, context) => {
        const check = checkBarcode(value);
        if (check === 'ean13')
          context.addIssue({ code: 'custom', message: 'products.error.ean13' });
        if (check === 'format') {
          context.addIssue({ code: 'custom', message: 'products.error.barcode' });
        }
      }),
    cost: price,
    companyPrice: price,
    distributorPrice: price,
    mrp: price,
    vatApplicable: z.boolean(),
    /** In base units. */
    reorderLevel: z
      .number({ error: 'products.error.number' })
      .int({ error: 'products.error.integer' })
      .min(0, { error: 'products.error.reorder' })
      .max(MAX_QUANTITY, { error: 'products.error.reorder' }),
    active: z.boolean(),
  })
  .superRefine((values, context) => {
    // Only the MRP rule: the amounts themselves are checked field by field above.
    if (values.mrp < values.companyPrice || values.mrp < values.distributorPrice) {
      context.addIssue({
        code: 'custom',
        path: ['mrp'],
        message: 'products.error.mrpBelowPrice',
      });
    }
  });

/** What the product form edits. */
export type ProductFormValues = z.infer<typeof productSchema>;

export function emptyProductValues(): ProductFormValues {
  return {
    code: '',
    name: '',
    nameSi: '',
    categoryId: '',
    brandId: '',
    baseUnit: DEFAULT_BASE_UNIT,
    packSize: 1,
    barcode: '',
    cost: 0,
    companyPrice: 0,
    distributorPrice: 0,
    mrp: 0,
    vatApplicable: true,
    reorderLevel: 0,
    active: true,
  };
}

// ----------------------------------------------------------------- reading

export type Product = ProductFormValues & {
  id: string;
  /** Download URL of the product image, or an empty string. */
  imageUrl: string;
  /** Storage path of the image, so it can be replaced or removed. */
  imagePath: string;
  createdAt: Date | null;
  updatedAt: Date | null;
};

/** Reads a product document tolerantly; missing fields take safe defaults. */
export function parseProduct(id: string, raw: unknown): Product {
  const data = isRecord(raw) ? raw : {};
  const unit = data.baseUnit;
  return {
    id,
    code: readText(data, 'code'),
    name: readText(data, 'name'),
    nameSi: readText(data, 'nameSi'),
    categoryId: readText(data, 'categoryId'),
    brandId: readText(data, 'brandId'),
    baseUnit: isBaseUnit(unit) ? unit : DEFAULT_BASE_UNIT,
    packSize: Math.max(1, readInt(data, 'packSize', 1)),
    barcode: readText(data, 'barcode'),
    cost: readInt(data, 'cost'),
    companyPrice: readInt(data, 'companyPrice'),
    distributorPrice: readInt(data, 'distributorPrice'),
    mrp: readInt(data, 'mrp'),
    vatApplicable: readBool(data, 'vatApplicable', true),
    reorderLevel: readInt(data, 'reorderLevel'),
    imageUrl: readText(data, 'imageUrl'),
    imagePath: readText(data, 'imagePath'),
    active: readBool(data, 'active', true),
    createdAt: readDate(data, 'createdAt'),
    updatedAt: readDate(data, 'updatedAt'),
  };
}

export function toFormValues(product: ProductFormValues): ProductFormValues {
  return {
    code: product.code,
    name: product.name,
    nameSi: product.nameSi,
    categoryId: product.categoryId,
    brandId: product.brandId,
    baseUnit: product.baseUnit,
    packSize: product.packSize,
    barcode: product.barcode,
    cost: product.cost,
    companyPrice: product.companyPrice,
    distributorPrice: product.distributorPrice,
    mrp: product.mrp,
    vatApplicable: product.vatApplicable,
    reorderLevel: product.reorderLevel,
    active: product.active,
  };
}

export function pricesOf(product: Prices): Prices {
  return {
    cost: product.cost,
    companyPrice: product.companyPrice,
    distributorPrice: product.distributorPrice,
    mrp: product.mrp,
  };
}

// ------------------------------------------------------------ stored fields

/** The scalar fields stored on a product document (without the image). */
export type StoredFields = Record<keyof ProductFormValues, Scalar>;

/** Normalises form values the way they are stored (code upper case, text trimmed). */
export function toStoredFields(values: ProductFormValues): StoredFields {
  return {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    nameSi: values.nameSi.trim(),
    categoryId: values.categoryId,
    brandId: values.brandId,
    baseUnit: values.baseUnit,
    packSize: values.packSize,
    barcode: values.barcode.trim(),
    cost: values.cost,
    companyPrice: values.companyPrice,
    distributorPrice: values.distributorPrice,
    mrp: values.mrp,
    vatApplicable: values.vatApplicable,
    reorderLevel: values.reorderLevel,
    active: values.active,
  };
}

export function storedFieldsOf(product: ProductFormValues): StoredFields {
  return toStoredFields(toFormValues(product));
}

/** The fields that differ, with their old and new values. */
export function storedChanges(before: StoredFields, after: StoredFields): ValueChanges {
  return diffValues(before, after);
}

/** All fields as the "new" side of a create. */
export function createdValues(fields: StoredFields): ValueChanges {
  return { old: {}, new: { ...fields } };
}

/** The price fields that differ between two sets of prices. */
export function changedPriceFields(before: Prices, after: Prices): PriceField[] {
  return PRICE_FIELDS.filter((field) => before[field] !== after[field]);
}

/** The audit action for a change: create, deactivate, reactivate or update. */
export function auditAction(before: StoredFields | null, after: StoredFields): string {
  if (!before) return 'product.create';
  if (before.active && !after.active) return 'product.deactivate';
  if (!before.active && after.active) return 'product.reactivate';
  return 'product.update';
}

// --------------------------------------------------------------- duplicates

export type Conflicts = { code: Product | null; barcode: Product | null };

/** Another product already using this code or barcode. `selfId` is the product being edited. */
export function findConflicts(
  fields: Pick<StoredFields, 'code' | 'barcode'>,
  others: readonly Product[],
  selfId: string | null,
): Conflicts {
  const code = String(fields.code).toUpperCase();
  const barcode = String(fields.barcode);
  return {
    code: others.find((item) => item.id !== selfId && item.code.toUpperCase() === code) ?? null,
    barcode:
      barcode === ''
        ? null
        : (others.find((item) => item.id !== selfId && item.barcode === barcode) ?? null),
  };
}

// ------------------------------------------------------------------ filters

export type StatusFilter = 'all' | 'active' | 'inactive';

export type ProductFilters = {
  status: StatusFilter;
  categoryId: string;
  brandId: string;
};

export function filterProducts(products: readonly Product[], filters: ProductFilters): Product[] {
  return products.filter(
    (product) =>
      (filters.status === 'all' || product.active === (filters.status === 'active')) &&
      (filters.categoryId === '' || product.categoryId === filters.categoryId) &&
      (filters.brandId === '' || product.brandId === filters.brandId),
  );
}

export function sortProducts(products: readonly Product[]): Product[] {
  return [...products].sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
}
