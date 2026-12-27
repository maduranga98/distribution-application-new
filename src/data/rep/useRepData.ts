import { useCallback, useMemo } from 'react';
import { collection, doc, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { parseCustomer, type Customer } from '../../lib/customers';
import { addDays, todayColombo } from '../../lib/dates';
import { parsePayment, type Payment } from '../../lib/payments';
import { parseProduct, type Product } from '../../lib/products';
import { isRecord, readInt, readText } from '../../lib/readers';
import type { OpenInvoice } from '../../lib/repBilling';
import { closingId, type RepIdentity } from '../../lib/repDocs';
import { parseAssignment } from '../../lib/priceLists';
import { parseRoute, routeIdsForRep, type Route } from '../../lib/routes';
import { parseCompanyDoc, type CompanyDoc } from '../../lib/settings';
import { useLiveDoc } from '../useLive';
import { usePriceBooks } from './usePriceBooks';
import { useRows, type Row } from './useRows';

/** How far back sales returns can pick an invoice, and the device keeps its sales. */
const HISTORY_DAYS = 30;

export type Sale = {
  id: string;
  number: string;
  type: 'sale' | 'return';
  date: string;
  customerId: string;
  customerName: string;
  paymentType: string;
  total: number;
  due: number;
  pending: boolean;
  /** For a return: the invoice the goods came back from. */
  refInvoiceId: string;
  lines: {
    productId: string;
    code: string;
    name: string;
    qty: number;
    unitPrice: number;
    lineDiscount: number;
    lineTotal: number;
  }[];
};

export type RepPayment = Payment & { date: string; pending: boolean };

export type ClosingState = { status: string; version: number; note: string } | null;

function parseSale({ id, data, pending }: Row): Sale {
  const lines = Array.isArray(data.lines) ? data.lines : [];
  const total = readInt(data, 'total');
  return {
    id,
    number: readText(data, 'number') || id,
    type: data.type === 'return' ? 'return' : 'sale',
    date: readText(data, 'date'),
    customerId: readText(data, 'customerId'),
    customerName: readText(data, 'customerName'),
    paymentType: readText(data, 'paymentType'),
    total,
    due: data.type === 'return' ? 0 : readInt(data, 'balanceDue', total),
    pending,
    refInvoiceId: readText(data, 'refInvoiceId'),
    lines: lines.filter(isRecord).map((line) => ({
      productId: readText(line, 'productId'),
      code: readText(line, 'code'),
      name: readText(line, 'name'),
      qty: readInt(line, 'qty'),
      unitPrice: readInt(line, 'unitPrice'),
      lineDiscount: readInt(line, 'lineDiscount'),
      lineTotal: readInt(line, 'lineTotal'),
    })),
  };
}

const readCompany = (_id: string, data: unknown): CompanyDoc => parseCompanyDoc(data);

export type RepData = {
  loading: boolean;
  error: string | null;
  today: string;
  company: CompanyDoc;
  /** Shops of the rep's distributor, their balances including work not yet sent. */
  customers: Customer[];
  routes: Route[];
  /** A shop's place in its route. */
  routeOrder: Map<string, number>;
  myRouteIds: string[];
  products: Product[];
  /** Base units on the vehicle, less what was sold but not yet sent. */
  stock: Map<string, number>;
  priceBook: ReturnType<typeof usePriceBooks>;
  distributorPriceListId: string;
  sales: Sale[];
  payments: RepPayment[];
  checkedIn: boolean;
  checkedOut: boolean;
  closing: ClosingState;
  pendingCount: number;
  openInvoices: (customerId: string) => OpenInvoice[];
};

export function useRepData(rep: RepIdentity): RepData {
  const { companyId, distributorId, uid, vehicleId } = rep;
  const today = todayColombo();
  const col = (name: string) => collection(db, 'companies', companyId, name);
  const scoped = (name: string) => query(col(name), where('distributorId', '==', distributorId));
  const own = (name: string) => query(scoped(name), where('repId', '==', uid));
  const base = `${companyId}/${uid}`;

  const companyRef = useCallback(() => doc(db, 'companies', companyId), [companyId]);
  const company = useLiveDoc(`${base}/company`, companyRef, readCompany);
  const distributorRef = useCallback(
    () => doc(db, 'companies', companyId, 'distributors', distributorId),
    [companyId, distributorId],
  );
  const distributor = useLiveDoc(`${base}/distributor`, distributorRef, parseAssignment);
  const customerRows = useRows(`${base}/customers`, () => scoped('customers'));
  const routeRows = useRows(`${base}/routes`, () => scoped('routes'));
  const productRows = useRows(`${base}/products`, () => query(col('products')));
  const stockRows = useRows(vehicleId ? `${base}/stock/${vehicleId}` : null, () =>
    query(scoped('stockBalances'), where('location', '==', vehicleId)),
  );
  const saleRows = useRows(`${base}/sales/${today}`, () =>
    query(own('invoices'), where('date', '>=', addDays(today, -HISTORY_DAYS))),
  );
  const unpaidRows = useRows(`${base}/unpaid`, () =>
    query(own('invoices'), where('paymentStatus', 'in', ['unpaid', 'partial'])),
  );
  const paymentRows = useRows(`${base}/payments/${today}`, () =>
    query(own('payments'), where('date', '==', today)),
  );
  const attendanceRows = useRows(`${base}/attendance/${today}`, () =>
    query(own('attendance'), where('date', '==', today)),
  );
  const closingRows = useRows(`${base}/closing/${today}`, () =>
    query(own('dayClosings'), where('date', '==', today)),
  );

  const rawCustomers = useMemo(
    () => customerRows.rows.map((r) => parseCustomer(r.id, r.data)).filter((c) => c.active),
    [customerRows.rows],
  );
  const routeOrder = useMemo(
    () => new Map(customerRows.rows.map((r) => [r.id, readInt(r.data, 'routeOrder')])),
    [customerRows.rows],
  );
  const distributorPriceListId =
    distributor.status === 'ready' ? distributor.value.priceListId : '';
  const priceBook = usePriceBooks(companyId, [
    distributorPriceListId,
    ...rawCustomers.map((c) => c.priceListId),
  ]);

  const derived = useMemo(() => {
    const sales = saleRows.rows.map(parseSale).sort((a, b) => b.number.localeCompare(a.number));
    const payments = paymentRows.rows
      .map((r) => ({
        ...parsePayment(r.id, r.data),
        date: readText(r.data, 'date'),
        pending: r.pending,
      }))
      .sort((a, b) => (b.createdAt?.getTime() ?? Infinity) - (a.createdAt?.getTime() ?? Infinity));

    const stock = new Map<string, number>();
    for (const row of stockRows.rows) {
      stock.set(readText(row.data, 'productId'), readInt(row.data, 'qty'));
    }
    const owed = new Map<string, number>();
    const add = (map: Map<string, number>, id: string, amount: number) =>
      map.set(id, (map.get(id) ?? 0) + amount);
    for (const sale of sales.filter((s) => s.pending)) {
      const sign = sale.type === 'sale' ? 1 : -1;
      add(owed, sale.customerId, sign * sale.total);
      for (const line of sale.lines) add(stock, line.productId, -sign * line.qty);
    }
    const settled = new Map<string, number>();
    for (const payment of payments.filter((p) => p.pending)) {
      add(owed, payment.partyId, -payment.amount);
      for (const a of payment.allocations) add(settled, a.invoiceId, a.amount);
    }

    const invoices = new Map(unpaidRows.rows.map((r) => [r.id, parseSale(r)]));
    for (const sale of sales) invoices.set(sale.id, sale);
    const openInvoices = (customerId: string): OpenInvoice[] =>
      [...invoices.values()]
        .filter((i) => i.type === 'sale' && i.customerId === customerId)
        .map((i) => ({
          id: i.id,
          number: i.number,
          date: i.date,
          due: i.due - (settled.get(i.id) ?? 0),
        }))
        .filter((i) => i.due > 0);

    const customers = rawCustomers
      .map((c) => ({ ...c, balance: c.balance + (owed.get(c.id) ?? 0) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { sales, payments, stock, customers, openInvoices };
  }, [saleRows.rows, paymentRows.rows, stockRows.rows, unpaidRows.rows, rawCustomers]);

  const routes = useMemo(
    () => routeRows.rows.map((r) => parseRoute(r.id, r.data)).filter((r) => r.active),
    [routeRows.rows],
  );
  const products = useMemo(
    () =>
      productRows.rows
        .map((r) => parseProduct(r.id, r.data))
        .filter((p) => p.active)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [productRows.rows],
  );

  const closingRow = closingRows.rows.find((r) => r.id === closingId(vehicleId, today));
  const all = [
    customerRows,
    routeRows,
    productRows,
    saleRows,
    paymentRows,
    attendanceRows,
    closingRows,
    ...(vehicleId ? [stockRows] : []),
  ];
  const pendingRows = [
    ...saleRows.rows,
    ...paymentRows.rows,
    ...attendanceRows.rows,
    ...closingRows.rows,
  ];

  return {
    ...derived,
    loading:
      all.some((r) => r.loading) ||
      company.status === 'loading' ||
      distributor.status === 'loading',
    error: all.find((r) => r.error)?.error ?? null,
    today,
    company: company.status === 'ready' ? company.value : parseCompanyDoc(null),
    routes,
    routeOrder,
    myRouteIds: routeIdsForRep(routes, uid),
    products,
    priceBook,
    distributorPriceListId,
    checkedIn: attendanceRows.rows.some((r) => r.data.kind !== 'out'),
    checkedOut: attendanceRows.rows.some((r) => r.data.kind === 'out'),
    closing: closingRow
      ? {
          status: readText(closingRow.data, 'status'),
          version: readInt(closingRow.data, 'version', 1),
          note: readText(closingRow.data, 'reviewNote'),
        }
      : null,
    pendingCount: pendingRows.filter((r) => r.pending).length,
  };
}
