/**
 * Buying from suppliers: supplier records, purchase orders and what was received.
 * Goods received go into company stock (raw materials or products) and raise a
 * supplier bill in the company accounts. Money is integer LKR cents; material
 * quantities are base units (g, ml, mm, pieces), product quantities product units.
 */

import { z } from 'zod';
import { expenseRows, type CompanyEntry, type ExpenseRow } from './companyAccounts';
import { addDays } from './dates';
import { materialValue, type MaterialUnit } from './materials';
import { isRecord, readBool, readDate, readInt, readText } from './readers';
import type { BaseUnit } from './units';

/** Most lines on one order. The callables enforce the same limit. */
export const MAX_PURCHASE_LINES = 50;
/** Largest number of days a supplier can give to pay. */
export const MAX_TERMS_DAYS = 365;

export type Supplier = {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  vatNumber: string;
  /** Days to pay a bill; 0 means due on the day the goods arrive. */
  paymentTermsDays: number;
  notes: string;
  active: boolean;
};

export function parseSupplier(id: string, raw: unknown): Supplier {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name: readText(data, 'name'),
    phone: readText(data, 'phone'),
    email: readText(data, 'email'),
    address: readText(data, 'address'),
    vatNumber: readText(data, 'vatNumber'),
    paymentTermsDays: readInt(data, 'paymentTermsDays'),
    notes: readText(data, 'notes'),
    active: readBool(data, 'active', true),
  };
}

const short = (max: number) => z.string().trim().max(max, { error: 'purchasing.error.tooLong' });

export const supplierSchema = z.object({
  name: short(120).min(1, { error: 'purchasing.error.required' }),
  phone: short(30),
  email: z.union([z.literal(''), z.email({ error: 'purchasing.error.email' })]),
  address: short(200),
  vatNumber: short(30),
  paymentTermsDays: z
    .number({ error: 'purchasing.error.days' })
    .int({ error: 'purchasing.error.days' })
    .min(0, { error: 'purchasing.error.days' })
    .max(MAX_TERMS_DAYS, { error: 'purchasing.error.days' }),
  notes: short(300),
  active: z.boolean(),
});

export type SupplierValues = z.infer<typeof supplierSchema>;

export function toSupplierValues(supplier: Supplier | null): SupplierValues {
  if (!supplier) {
    return {
      name: '',
      phone: '',
      email: '',
      address: '',
      vatNumber: '',
      paymentTermsDays: 30,
      notes: '',
      active: true,
    };
  }
  return {
    name: supplier.name,
    phone: supplier.phone,
    email: supplier.email,
    address: supplier.address,
    vatNumber: supplier.vatNumber,
    paymentTermsDays: supplier.paymentTermsDays,
    notes: supplier.notes,
    active: supplier.active,
  };
}

export type ItemKind = 'material' | 'product';
/** A material unit (kg, l, m, pcs) or a product's base unit. */
export type LineUnit = MaterialUnit | BaseUnit;

export type OrderLine = {
  kind: ItemKind;
  itemId: string;
  name: string;
  unit: string;
  /** Material base units, or product units. */
  qty: number;
  receivedQty: number;
  /** Cents per kg, litre, metre or piece for a material; per unit for a product. Without VAT. */
  unitPrice: number;
};

export const ORDER_STATUSES = ['open', 'partial', 'received', 'closed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type PurchaseOrder = {
  id: string;
  poNo: string;
  supplierId: string;
  supplierName: string;
  date: string;
  expectedDate: string;
  addVat: boolean;
  note: string;
  status: OrderStatus;
  lines: OrderLine[];
  /** Goods value of the whole order, without VAT. */
  total: number;
  createdByName: string;
};

export type ReceiptLine = {
  kind: ItemKind;
  itemId: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
};

export type PurchaseReceipt = {
  id: string;
  receiptNo: string;
  orderId: string;
  poNo: string;
  supplierId: string;
  supplierName: string;
  storeId: string;
  date: string;
  dueDate: string;
  /** The supplier's own invoice number. */
  supplierRef: string;
  lines: ReceiptLine[];
  goodsTotal: number;
  vat: number;
  total: number;
  /** The company entry that records what is owed, or '' when nothing is. */
  billId: string;
  cancelled: boolean;
  cancelReason: string;
  createdByName: string;
  createdAt: Date | null;
};

const kindOf = (value: unknown): ItemKind => (value === 'product' ? 'product' : 'material');

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function parsePurchaseOrder(id: string, raw: unknown): PurchaseOrder {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    poNo: readText(data, 'poNo'),
    supplierId: readText(data, 'supplierId'),
    supplierName: readText(data, 'supplierName'),
    date: readText(data, 'date'),
    expectedDate: readText(data, 'expectedDate'),
    addVat: readBool(data, 'addVat', false),
    note: readText(data, 'note'),
    status: ORDER_STATUSES.find((status) => status === data.status) ?? 'open',
    lines: records(data.lines).map((line) => ({
      kind: kindOf(line.kind),
      itemId: readText(line, 'itemId'),
      name: readText(line, 'name'),
      unit: readText(line, 'unit'),
      qty: readInt(line, 'qty'),
      receivedQty: readInt(line, 'receivedQty'),
      unitPrice: readInt(line, 'unitPrice'),
    })),
    total: readInt(data, 'total'),
    createdByName: readText(data, 'createdByName'),
  };
}

export function parsePurchaseReceipt(id: string, raw: unknown): PurchaseReceipt {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    receiptNo: readText(data, 'receiptNo'),
    orderId: readText(data, 'orderId'),
    poNo: readText(data, 'poNo'),
    supplierId: readText(data, 'supplierId'),
    supplierName: readText(data, 'supplierName'),
    storeId: readText(data, 'storeId'),
    date: readText(data, 'date'),
    dueDate: readText(data, 'dueDate'),
    supplierRef: readText(data, 'supplierRef'),
    lines: records(data.lines).map((line) => ({
      kind: kindOf(line.kind),
      itemId: readText(line, 'itemId'),
      name: readText(line, 'name'),
      unit: readText(line, 'unit'),
      qty: readInt(line, 'qty'),
      unitPrice: readInt(line, 'unitPrice'),
      amount: readInt(line, 'amount'),
    })),
    goodsTotal: readInt(data, 'goodsTotal'),
    vat: readInt(data, 'vat'),
    total: readInt(data, 'total'),
    billId: readText(data, 'billId'),
    cancelled: data.status === 'cancelled',
    cancelReason: readText(data, 'cancelReason'),
    createdByName: readText(data, 'createdByName'),
    createdAt: readDate(data, 'createdAt'),
  };
}

const MATERIAL_LINE_UNITS: readonly string[] = ['kg', 'l', 'm', 'pcs'];

/** Cents for a line. Mirrors lineAmount in functions/src/purchasing/model.ts. */
export function lineAmount(kind: ItemKind, qty: number, unitPrice: number, unit: string): number {
  if (kind === 'product') return qty * unitPrice;
  const material = (MATERIAL_LINE_UNITS.includes(unit) ? unit : 'pcs') as MaterialUnit;
  return materialValue(qty, unitPrice, material);
}

export function outstanding(line: OrderLine): number {
  return Math.max(0, line.qty - line.receivedQty);
}

/** Goods can still arrive on the order. */
export function isOpenOrder(order: PurchaseOrder): boolean {
  return order.status === 'open' || order.status === 'partial';
}

/** An order can be changed until something has arrived on it. */
export function isEditableOrder(order: PurchaseOrder): boolean {
  return order.status === 'open' && order.lines.every((line) => line.receivedQty === 0);
}

export function dueDateFor(date: string, termsDays: number): string {
  return addDays(date, termsDays);
}

export type BillStatus = 'unpaid' | 'paid' | 'cancelled' | 'none';

export type SupplierBill = PurchaseReceipt & {
  status: BillStatus;
  /** The unpaid accounts entry, ready to be paid. */
  expense: ExpenseRow | null;
};

/** Every receipt with where its money stands, worked out from the company's book. */
export function supplierBills(
  receipts: readonly PurchaseReceipt[],
  entries: readonly CompanyEntry[],
): SupplierBill[] {
  const byId = new Map(expenseRows(entries).map((row) => [row.id, row]));
  return receipts.map((receipt) => {
    const expense = byId.get(receipt.billId) ?? null;
    const status: BillStatus = receipt.cancelled
      ? 'cancelled'
      : receipt.billId === ''
        ? 'none'
        : expense?.status === 'paid'
          ? 'paid'
          : 'unpaid';
    return { ...receipt, status, expense };
  });
}

export type SupplierTotals = { owed: number; overdue: number; paid: number };

export function supplierTotals(
  bills: readonly SupplierBill[],
  today: string,
): Map<string, SupplierTotals> {
  const totals = new Map<string, SupplierTotals>();
  for (const bill of bills) {
    if (bill.status !== 'paid' && bill.status !== 'unpaid') continue;
    const row = totals.get(bill.supplierId) ?? { owed: 0, overdue: 0, paid: 0 };
    if (bill.status === 'paid') row.paid += bill.total;
    else {
      row.owed += bill.total;
      if (bill.dueDate !== '' && bill.dueDate < today) row.overdue += bill.total;
    }
    totals.set(bill.supplierId, row);
  }
  return totals;
}

/** Accounts entries raised by receiving goods; they are undone from the receipt, not the book. */
export function isPurchaseBill(entryId: string): boolean {
  return entryId.startsWith('pur_');
}
