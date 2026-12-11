/** CSV export of customers: one row per shop, money as plain decimals. */

import type { CsvCell } from './csv';
import { toLocalPhone, type Customer } from './customers';
import { formatDate } from './dates';
import { t } from './i18n';
import { centsToDecimal } from './money';

export type ExportNames = {
  routes: ReadonlyMap<string, string>;
  reps: ReadonlyMap<string, string>;
  distributors: ReadonlyMap<string, string>;
};

/** The header row and a row per customer, ready for toCsv. */
export function customersCsvRows(customers: readonly Customer[], names: ExportNames): CsvCell[][] {
  const header: CsvCell[] = [
    t('customers.col.code'),
    t('customers.col.name'),
    t('customers.col.owner'),
    t('customers.col.phone'),
    t('customers.col.area'),
    t('customers.col.route'),
    t('customers.col.rep'),
    t('customers.col.distributor'),
    t('customers.col.creditLimit'),
    t('customers.col.balance'),
    t('customers.col.lastBill'),
    t('customers.col.status'),
  ];
  const rows = customers.map((customer): CsvCell[] => [
    customer.code,
    customer.name,
    customer.ownerName,
    customer.phones.map(toLocalPhone).join(' / '),
    customer.area,
    names.routes.get(customer.routeId) ?? '',
    names.reps.get(customer.repId) ?? '',
    names.distributors.get(customer.distributorId) ?? customer.distributorId,
    centsToDecimal(customer.creditLimit),
    centsToDecimal(customer.balance),
    customer.lastBillAt ? formatDate(customer.lastBillAt) : '',
    customer.active ? t('customers.status.active') : t('customers.status.inactive'),
  ]);
  return [header, ...rows];
}
