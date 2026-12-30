import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '../admin';
import { claimsFor, createAuthAccount, userDocument } from '../auth/provision';
import { companySettings, defaultStore } from '../auth/createCompany';
import { createCompanySchema } from '../auth/schemas';
import { generateTemporaryPassword } from '../auth/password';
import type { Role } from '../auth/roles';
import { computeBill, dueDateFor, type BillLine } from '../billing/calc';
import { summariseDiscrepancy, type GrnItem } from '../grn/model';
import { colomboToday } from '../orders/billing';
import { recalcAll, type Progress } from '../ops/recalcAll';
import { applyMovement } from '../stock/applyMovement';
import {
  buildDemoPlan,
  DEMO_VAT_RATE,
  outstandingOf,
  type DemoDistributor,
  type DemoOrder,
  type DemoPlan,
  type DemoProduct,
} from './plan';

/** The company flag that marks demo data. The reset only ever touches companies that carry it. */
export const DEMO_FLAG = 'isDemo';
export const DEMO_COMPANY_NAME = 'Lanka Foods (Demo)';
const OWNER_EMAIL = 'owner@demo.example';
const OWNER_NAME = 'Olivia Owner';

export type DemoCounts = {
  distributors: number;
  products: number;
  customers: number;
  orders: number;
  bills: number;
  payments: number;
  grns: number;
};

export type DemoResult = {
  companyId: string;
  ownerEmail: string;
  /** Shared by every demo login, shown once. */
  ownerPassword: string;
  logins: { role: Role; email: string }[];
  counts: DemoCounts;
};

type Person = { uid: string; email: string };

/** A time on `date` in Colombo, so a record made on a day lands on that day in every report. */
function at(date: string, hour = 10, minute = 0): Timestamp {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return Timestamp.fromDate(new Date(`${date}T${hh}:${mm}:00+05:30`));
}

function number(prefix: string, value: number): string {
  return `${prefix}-${String(value).padStart(6, '0')}`;
}

/** Deletes every demo company and its Auth users. Nothing else is touched. */
export async function removeDemoCompanies(db: Firestore = adminDb()): Promise<number> {
  const found = await db.collection('companies').where(DEMO_FLAG, '==', true).get();
  for (const company of found.docs) {
    const users = await company.ref.collection('users').get();
    for (const user of users.docs) {
      await adminAuth()
        .deleteUser(user.id)
        .catch((error: unknown) => {
          if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
        });
    }
    await db.recursiveDelete(company.ref);
  }
  return found.size;
}

async function createPerson(
  companyId: string,
  adminUid: string,
  password: string,
  input: {
    role: Role;
    email: string;
    name: string;
    distributorId: string | null;
    phone: string;
  },
): Promise<Person> {
  const uid = await createAuthAccount(input.email, input.name, password);
  const user = {
    companyId,
    role: input.role,
    email: input.email,
    displayName: input.name,
    phone: input.phone,
    distributorId: input.distributorId,
    vehicleId: null,
    createdBy: adminUid,
  };
  await adminDb()
    .doc(`companies/${companyId}/users/${uid}`)
    .set({ ...userDocument(uid, user), mustChangePassword: false });
  await adminAuth().setCustomUserClaims(uid, claimsFor(user));
  return { uid, email: input.email };
}

function itemsOf(order: DemoOrder, products: ReadonlyMap<string, DemoProduct>) {
  return order.lines.map((line) => {
    const product = products.get(line.productKey);
    if (!product) throw new Error(`Unknown product ${line.productKey}`);
    return { line, product };
  });
}

type Ids = {
  store: string;
  products: Map<string, string>;
  distributors: Map<string, string>;
};

async function writeAll(db: Firestore, writes: [string, Record<string, unknown>][]): Promise<void> {
  const writer = db.bulkWriter();
  const pending = writes.map(([path, data]) => writer.set(db.doc(path), data));
  await writer.close();
  await Promise.all(pending);
}

/**
 * Seeds the demo company: master data, a month of orders, bills, GRNs,
 * stock movements and payments, all dated in the past. Derived values
 * (balances, stock, totals) are then rebuilt from those facts, the same way an
 * operator would after a restore.
 */
export async function seedDemoCompany(options: {
  adminUid: string;
  today?: string;
  seed?: number;
  progress?: Progress;
  db?: Firestore;
}): Promise<DemoResult> {
  const db = options.db ?? adminDb();
  const today = options.today ?? colomboToday();
  const log: Progress = options.progress ?? (() => undefined);
  const plan: DemoPlan = buildDemoPlan(today, options.seed);
  const products = new Map(plan.products.map((product) => [product.key, product]));
  const distributorByKey = new Map(plan.distributors.map((d) => [d.key, d]));

  const companyRef = db.collection('companies').doc();
  const companyId = companyRef.id;
  const root = `companies/${companyId}`;
  const password = generateTemporaryPassword();
  const writes: [string, Record<string, unknown>][] = [];
  const put = (path: string, data: Record<string, unknown>) =>
    writes.push([`${root}/${path}`, data]);
  // Stock movements are applied in order, one phase at a time, so none is refused for lack of stock.
  const phases: Record<'opening' | 'out' | 'in', [string, Record<string, unknown>][]> = {
    opening: [],
    out: [],
    in: [],
  };
  const putMovement = (phase: keyof typeof phases, id: string, data: Record<string, unknown>) =>
    phases[phase].push([`${root}/stockMovements/${id}`, data]);

  log('Creating the company');
  await companyRef.set({
    name: DEMO_COMPANY_NAME,
    mode: 'principal',
    invoicePrefix: 'LF',
    timezone: 'Asia/Colombo',
    plan: 'standard',
    active: true,
    [DEMO_FLAG]: true,
    createdBy: options.adminUid,
    createdAt: at(plan.openingStockDate, 9),
    settings: {
      ...companySettings(
        createCompanySchema.parse({
          name: DEMO_COMPANY_NAME,
          mode: 'principal',
          invoicePrefix: 'LF',
          plan: 'standard',
          ownerEmail: OWNER_EMAIL,
          ownerName: OWNER_NAME,
        }),
      ),
      legalName: 'Lanka Foods (Pvt) Ltd',
      address: '12 Galle Road, Colombo 03',
      phone: '+94112345678',
      smsEnabled: false,
    },
  });

  const ids: Ids = {
    store: db.collection('x').doc().id,
    products: new Map(plan.products.map((p) => [p.key, `demo-${p.key}`])),
    distributors: new Map(plan.distributors.map((d) => [d.key, `demo-${d.key}`])),
  };
  const storeLocation = `store_${ids.store}`;
  put(`stores/${ids.store}`, {
    ...defaultStore('principal', options.adminUid),
    createdAt: at(plan.openingStockDate, 9),
  });

  log('Creating logins');
  const logins: DemoResult['logins'] = [];
  const owner = await createPerson(companyId, options.adminUid, password, {
    role: 'owner',
    email: OWNER_EMAIL,
    name: OWNER_NAME,
    distributorId: null,
    phone: '+94112345678',
  });
  logins.push({ role: 'owner', email: owner.email });
  await createPerson(companyId, options.adminUid, password, {
    role: 'manager',
    email: 'manager@demo.example',
    name: 'Mala Manager',
    distributorId: null,
    phone: '+94112345679',
  }).then((p) => logins.push({ role: 'manager', email: p.email }));
  const storeUser = await createPerson(companyId, options.adminUid, password, {
    role: 'store',
    email: 'store@demo.example',
    name: 'Sam Storekeeper',
    distributorId: null,
    phone: '+94112345680',
  });
  logins.push({ role: 'store', email: storeUser.email });

  const distributorUsers = new Map<string, Person>();
  for (const distributor of plan.distributors) {
    const distributorId = ids.distributors.get(distributor.key) ?? '';
    const person = await createPerson(companyId, options.adminUid, password, {
      role: 'distributor',
      email: distributor.email,
      name: distributor.ownerName,
      distributorId,
      phone: distributor.phone,
    });
    distributorUsers.set(distributor.key, person);
    logins.push({ role: 'distributor', email: person.email });
  }

  log('Writing master data');
  for (const category of plan.categories) {
    put(`categories/demo-${category.key}`, {
      name: category.name,
      active: true,
      createdBy: owner.uid,
      createdAt: at(plan.openingStockDate, 9),
    });
  }
  for (const product of plan.products) {
    put(`products/${ids.products.get(product.key)}`, {
      code: product.code,
      name: product.name,
      nameSi: '',
      categoryId: `demo-${product.categoryKey}`,
      brandId: '',
      baseUnit: 'pcs',
      packSize: 1,
      barcode: '',
      cost: product.cost,
      companyPrice: product.companyPrice,
      distributorPrice: product.distributorPrice,
      mrp: product.mrp,
      vatApplicable: product.vatApplicable,
      reorderLevel: 0,
      active: true,
      imageUrl: '',
      imagePath: '',
      createdBy: owner.uid,
      updatedBy: owner.uid,
      createdAt: at(plan.openingStockDate, 9),
      updatedAt: at(plan.openingStockDate, 9),
    });
  }
  for (const distributor of plan.distributors) {
    put(
      `distributors/${ids.distributors.get(distributor.key)}`,
      distributorDocument(distributor, owner.uid, plan),
    );
  }
  for (const customer of plan.customers) {
    const distributorId = ids.distributors.get(customer.distributorKey) ?? '';
    const customerId = `demo-${customer.code.toLowerCase()}`;
    put(`customers/${customerId}`, {
      code: customer.code,
      name: customer.name,
      nameLower: customer.name.toLowerCase(),
      ownerName: customer.ownerName,
      phones: [customer.phone],
      address: customer.address,
      area: customer.area,
      latitude: null,
      longitude: null,
      routeId: '',
      repId: '',
      priceListId: '',
      creditLimit: customer.creditLimit,
      creditDays: customer.creditDays,
      customerType: customer.customerType,
      notes: '',
      active: true,
      distributorId,
      createdBy: distributorUsers.get(customer.distributorKey)?.uid ?? owner.uid,
      updatedBy: distributorUsers.get(customer.distributorKey)?.uid ?? owner.uid,
      createdAt: at(plan.openingStockDate, 11),
      updatedAt: at(plan.openingStockDate, 11),
    });
    if (customer.openingBalance > 0) {
      put(`balanceAdjustments/demo-open-${customer.code.toLowerCase()}`, {
        type: 'opening',
        customerId,
        distributorId,
        amount: customer.openingBalance,
        date: plan.openingStockDate,
        note: 'Opening balance',
        createdBy: distributorUsers.get(customer.distributorKey)?.uid ?? owner.uid,
        createdAt: at(plan.openingStockDate, 12),
      });
    }
  }

  log('Writing opening stock');
  for (const product of plan.products) {
    putMovement('opening', `demo-open-${product.key}`, {
      type: 'opening',
      productId: ids.products.get(product.key),
      qty: plan.openingStock[product.key] ?? 1,
      fromLocation: null,
      toLocation: storeLocation,
      refType: 'import',
      refId: 'demo-opening',
      note: 'Opening stock',
      createdBy: owner.uid,
      createdByName: OWNER_NAME,
      distributorId: null,
      createdAt: at(plan.openingStockDate, 13),
    });
  }

  log('Writing a month of orders, bills, GRNs and payments');
  let receipt = 0;
  let bills = 0;
  let payments = 0;
  let grns = 0;
  for (const order of plan.orders) {
    const distributor = distributorByKey.get(order.distributorKey);
    if (!distributor) throw new Error(`Unknown distributor ${order.distributorKey}`);
    const distributorId = ids.distributors.get(order.distributorKey) ?? '';
    const requester = distributorUsers.get(order.distributorKey);
    const orderId = `demo-order-${order.seq}`;
    const orderNo = number('ORD', order.seq);
    const lines = itemsOf(order, products);
    const subtotal = lines.reduce(
      (sum, { line, product }) => sum + line.qty * product.companyPrice,
      0,
    );
    const received = order.state === 'received';
    const billNo = number('DB', order.seq);
    const grnNo = number('GRN', order.seq);

    put(`orders/${orderId}`, {
      orderNo,
      distributorId,
      distributorName: distributor.name,
      status: received ? 'grn_approved' : 'placed',
      items: lines.map(({ line, product }) => ({
        productId: ids.products.get(product.key),
        code: product.code,
        name: product.name,
        packSize: 1,
        baseUnit: 'pcs',
        vatApplicable: product.vatApplicable,
        qtyOrdered: line.qty,
        qtyAccepted: received ? line.qty : null,
        qtySet: received ? line.qty : null,
        unitPrice: product.companyPrice,
      })),
      notes: '',
      total: subtotal,
      statusHistory: statusHistory(
        order,
        requester?.uid ?? owner.uid,
        owner.uid,
        storeUser.uid,
        billNo,
        grnNo,
      ),
      storeId: received ? ids.store : null,
      billId: received ? billNo : null,
      billNo: received ? billNo : '',
      billTotal: received ? order.billTotal : 0,
      grnId: received ? `demo-grn-${order.seq}` : null,
      setDifferences: [],
      acceptReason: '',
      ...(received
        ? {
            dispatch: {
              vehicleNo: 'WP CAB-1234',
              driverName: 'Kamal Driver',
              driverPhone: '+94771112223',
              expectedDate: order.receivedOn,
              note: '',
            },
            dispatchedAt: at(order.dispatchedOn ?? order.placedOn, 15),
          }
        : {}),
      clientRef: `demo-order-${order.seq}`,
      createdBy: requester?.uid ?? owner.uid,
      createdByRole: 'distributor',
      createdAt: at(order.placedOn, 9, order.seq % 50),
      updatedAt: at(order.receivedOn ?? order.placedOn, 16),
    });

    if (!received || !order.billedOn || !order.dispatchedOn || !order.receivedOn) continue;

    // The bill, priced the same way issueBill prices it.
    const billLines: BillLine[] = lines.map(({ line, product }) => ({
      productId: ids.products.get(product.key) ?? '',
      code: product.code,
      name: product.name,
      qty: line.qty,
      unitPrice: product.companyPrice,
      lineDiscount: 0,
      vatApplicable: product.vatApplicable,
      lineTotal: line.qty * product.companyPrice,
    }));
    const calc = computeBill({
      lines: billLines,
      tradeDiscountPercent: distributor.tradeDiscountPercent,
      vatRate: DEMO_VAT_RATE,
    });
    if (!calc.ok) throw new Error(`Demo bill ${billNo} is invalid: ${calc.error}`);
    if (calc.totals.total !== order.billTotal) throw new Error(`Demo bill ${billNo} total drifted`);
    const paid = order.payments.reduce((sum, payment) => sum + payment.amount, 0);
    const status = paid === 0 ? 'issued' : paid >= order.billTotal ? 'paid' : 'part_paid';
    bills += 1;
    put(`invoices/${billNo}`, {
      type: 'distributor_sale',
      billNo,
      distributorId,
      distributorName: distributor.name,
      orderId,
      orderNo,
      source: 'order',
      items: calc.lines,
      totals: calc.totals,
      vatRate: DEMO_VAT_RATE,
      tradeDiscountPercent: distributor.tradeDiscountPercent,
      paymentTermsDays: distributor.paymentTermsDays,
      issueDate: order.billedOn,
      dueDate: dueDateFor(order.billedOn, distributor.paymentTermsDays),
      note: '',
      noticeCount: 0,
      creditOverride: null,
      history: [{ type: 'issued', by: owner.uid, at: at(order.billedOn, 11), note: orderNo }],
      createdBy: owner.uid,
      createdAt: at(order.billedOn, 11),
      updatedAt: at(order.payments.at(-1)?.date ?? order.billedOn, 12),
      balanceDue: outstandingOf(order),
      paidAmount: paid,
      paymentStatus: status === 'issued' ? 'unpaid' : status === 'paid' ? 'paid' : 'part_paid',
      status,
    });

    // The GRN that carried the goods, and the two stock movements it made.
    const grnId = `demo-grn-${order.seq}`;
    const grnItems: GrnItem[] = lines.map(({ line, product }) => ({
      productId: ids.products.get(product.key) ?? '',
      code: product.code,
      name: product.name,
      packSize: 1,
      baseUnit: 'pcs',
      qtySent: line.qty,
      qtyReceived: line.qty,
      unitPrice: product.companyPrice,
      shortageAction: null,
      reason: '',
    }));
    grns += 1;
    put(`grns/${grnId}`, {
      distributorId,
      fromStoreId: ids.store,
      items: grnItems,
      notes: `Order ${orderNo}`,
      vehicleNo: 'WP CAB-1234',
      driverName: 'Kamal Driver',
      orderId,
      createdBy: owner.uid,
      createdByName: OWNER_NAME,
      createdAt: at(order.dispatchedOn, 14),
      grnNo,
      sentBy: owner.uid,
      sentAt: at(order.dispatchedOn, 15),
      status: 'approved',
      discrepancy: summariseDiscrepancy(grnItems),
      approvedAt: at(order.receivedOn, 10),
      approvedBy: requester?.uid ?? owner.uid,
      statusHistory: [
        { status: 'sent', at: at(order.dispatchedOn, 15), by: owner.uid },
        { status: 'approved', at: at(order.receivedOn, 10), by: requester?.uid ?? owner.uid },
      ],
      updatedAt: at(order.receivedOn, 10),
    });
    for (const [index, item] of grnItems.entries()) {
      const common = {
        productId: item.productId,
        qty: item.qtySent,
        refType: 'grn',
        refId: grnId,
        distributorId,
        createdBy: owner.uid,
        createdByName: OWNER_NAME,
      };
      putMovement('out', `demo-grn-${order.seq}-${index}-out`, {
        ...common,
        type: 'grn_out',
        fromLocation: storeLocation,
        toLocation: `transit_${grnId}`,
        note: grnNo,
        createdAt: at(order.dispatchedOn, 15),
      });
      putMovement('in', `demo-grn-${order.seq}-${index}-in`, {
        ...common,
        type: 'grn_in',
        fromLocation: `transit_${grnId}`,
        toLocation: `dist_${distributorId}`,
        note: grnNo,
        createdAt: at(order.receivedOn, 10),
      });
    }

    for (const [index, payment] of order.payments.entries()) {
      receipt += 1;
      payments += 1;
      const paymentId = `demo-pay-${order.seq}-${index + 1}`;
      put(`payments/${paymentId}`, {
        type: 'distributor',
        partyId: distributorId,
        distributorId,
        amount: payment.amount,
        method: index % 2 === 0 ? 'bank_transfer' : 'cash',
        reference: index % 2 === 0 ? `TRF-${order.seq}${index}` : '',
        chequeNo: '',
        chequeDate: '',
        bank: '',
        postDated: false,
        note: '',
        allocations: [{ invoiceId: billNo, amount: payment.amount }],
        status: 'received',
        receivedBy: owner.uid,
        createdBy: owner.uid,
        createdAt: at(payment.date, 14),
        receiptNo: number('RC', receipt),
        processedAt: at(payment.date, 14),
      });
      put(`paymentAllocations/${paymentId}_${billNo}`, {
        paymentId,
        billId: billNo,
        invoiceId: billNo,
        partyType: 'distributor',
        partyId: distributorId,
        distributorId,
        amount: payment.amount,
        requested: payment.amount,
        status: 'applied',
        method: index % 2 === 0 ? 'bank_transfer' : 'cash',
        reference: '',
        createdAt: at(payment.date, 14),
      });
    }
  }

  put('counters/order', { value: plan.orders.length });
  put('counters/bill', { value: bills });
  put('counters/grn', { value: grns });
  put('counters/receipt', { value: receipt });

  await writeAll(db, writes);
  log(`Wrote ${writes.length} documents`);

  for (const phase of ['opening', 'out', 'in'] as const) {
    await writeAll(db, phases[phase]);
    await applyPhase(db, companyId, phases[phase]);
    log(`Applied ${phases[phase].length} ${phase} stock movements`);
  }

  // Bills and payments are applied by their triggers; this makes every derived value agree with the facts.
  await recalcAll(companyId, ['stock', 'balances', 'totals'], log, db);

  return {
    companyId,
    ownerEmail: OWNER_EMAIL,
    ownerPassword: password,
    logins,
    counts: {
      distributors: plan.distributors.length,
      products: plan.products.length,
      customers: plan.customers.length,
      orders: plan.orders.length,
      bills,
      payments,
      grns,
    },
  };
}

/**
 * Applies movements with a small pool, one product at a time per worker: two movements of the same
 * product change the same balance, and enough of them at once exhaust the transaction retries.
 * The trigger may get there first; the marker makes that harmless.
 */
async function applyPhase(
  db: Firestore,
  companyId: string,
  writes: [string, Record<string, unknown>][],
): Promise<void> {
  const byProduct = new Map<unknown, string[]>();
  for (const [path, data] of writes) {
    const ids = byProduct.get(data.productId) ?? [];
    ids.push(path.slice(path.lastIndexOf('/') + 1));
    byProduct.set(data.productId, ids);
  }
  const queue = [...byProduct.values()];
  const worker = async (): Promise<void> => {
    for (let ids = queue.shift(); ids !== undefined; ids = queue.shift()) {
      for (const id of ids) {
        const result = await applyMovement(companyId, id, db);
        if (result.status === 'rejected') throw new Error(`Demo stock movement ${id} was refused.`);
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, worker));
}

function distributorDocument(distributor: DemoDistributor, uid: string, plan: DemoPlan) {
  return {
    code: distributor.code,
    name: distributor.name,
    ownerName: distributor.ownerName,
    phone: distributor.phone,
    smsNumber: distributor.phone,
    email: distributor.email,
    address: `${distributor.area}, Sri Lanka`,
    area: distributor.area,
    vatNumber: '',
    creditLimit: distributor.creditLimit,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    paymentTermsDays: distributor.paymentTermsDays,
    notes: '',
    active: true,
    createdBy: uid,
    updatedBy: uid,
    createdAt: at(plan.openingStockDate, 10),
    updatedAt: at(plan.openingStockDate, 10),
  };
}

function statusHistory(
  order: DemoOrder,
  requester: string,
  owner: string,
  store: string,
  billNo: string,
  grnNo: string,
) {
  const placed = {
    status: 'placed',
    by: requester,
    at: at(order.placedOn, 9, order.seq % 50),
    note: '',
  };
  if (order.state === 'placed') return [placed];
  return [
    placed,
    { status: 'accepted', by: owner, at: at(order.placedOn, 15), note: '' },
    { status: 'sent_to_store', by: owner, at: at(order.placedOn, 15, 5), note: '' },
    { status: 'set', by: store, at: at(order.billedOn ?? order.placedOn, 9), note: '' },
    { status: 'billed', by: owner, at: at(order.billedOn ?? order.placedOn, 11), note: billNo },
    {
      status: 'dispatched',
      by: owner,
      at: at(order.dispatchedOn ?? order.placedOn, 15),
      note: grnNo,
    },
    {
      status: 'grn_approved',
      by: 'system',
      at: at(order.receivedOn ?? order.placedOn, 10),
      note: grnNo,
    },
  ];
}
