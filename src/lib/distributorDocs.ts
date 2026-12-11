/**
 * Read-only rows shown on a distributor's detail page: orders, bills,
 * payments and the distributor's customers (shops). Documents are read
 * tolerantly because these records are written by other modules and
 * Cloud Functions. Money fields are integer cents.
 */

import { isRecord, readBool, readDate, readInt, readText } from './readers';

export type OrderRow = {
  id: string;
  number: string;
  status: string;
  total: number;
  createdAt: Date | null;
};

export type BillRow = {
  id: string;
  number: string;
  status: string;
  total: number;
  /** YYYY-MM-DD, or an empty string when the bill has no due date. */
  dueDate: string;
  createdAt: Date | null;
};

export type PaymentRow = {
  id: string;
  amount: number;
  method: string;
  reference: string;
  createdAt: Date | null;
};

export type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  address: string;
  balance: number;
  active: boolean;
};

export function parseOrder(id: string, raw: unknown): OrderRow {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    number: readText(data, 'orderNo') || readText(data, 'number') || id,
    status: readText(data, 'status'),
    total: readInt(data, 'total'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parseBill(id: string, raw: unknown): BillRow {
  const data = isRecord(raw) ? raw : {};
  const totals = isRecord(data.totals) ? data.totals : {};
  return {
    id,
    number: readText(data, 'billNo') || readText(data, 'number') || id,
    status: readText(data, 'status'),
    total: readInt(totals, 'total'),
    dueDate: readText(data, 'dueDate'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parsePayment(id: string, raw: unknown): PaymentRow {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    amount: readInt(data, 'amount'),
    method: readText(data, 'method'),
    reference: readText(data, 'reference'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function parseCustomer(id: string, raw: unknown): CustomerRow {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name: readText(data, 'name'),
    phone: readText(data, 'phone'),
    address: readText(data, 'address'),
    balance: readInt(data, 'balance'),
    active: readBool(data, 'active', true),
  };
}

/** "pending_approval" -> "Pending approval". Status vocabularies belong to other modules. */
export function humanizeStatus(status: string): string {
  if (status === '') return '';
  const spaced = status.replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}
