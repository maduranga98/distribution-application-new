import { computeBill, dueDateFor, type BillLine } from '../billing/calc';

/**
 * The demo company as plain data. Nothing here touches Firestore: the same seed
 * always yields the same company, so a reset gives the same demo every time and
 * the tests can check the numbers.
 *
 * Money is integer LKR cents. Dates are YYYY-MM-DD in Colombo time.
 */

export const DEMO_DISTRIBUTOR_COUNT = 3;
export const DEMO_PRODUCT_COUNT = 60;
export const DEMO_CUSTOMER_COUNT = 300;
export const DEMO_HISTORY_DAYS = 30;
export const DEMO_VAT_RATE = 18;

export type DemoCategory = { key: string; name: string };

export type DemoProduct = {
  key: string;
  code: string;
  name: string;
  categoryKey: string;
  cost: number;
  companyPrice: number;
  distributorPrice: number;
  mrp: number;
  vatApplicable: boolean;
};

export type DemoDistributor = {
  key: string;
  code: string;
  name: string;
  ownerName: string;
  area: string;
  phone: string;
  email: string;
  creditLimit: number;
  tradeDiscountPercent: number;
  paymentTermsDays: number;
};

export type DemoCustomer = {
  code: string;
  name: string;
  ownerName: string;
  phone: string;
  area: string;
  address: string;
  distributorKey: string;
  creditLimit: number;
  creditDays: number;
  customerType: 'retail' | 'wholesale';
  /** Opening balance in cents, 0 for none. */
  openingBalance: number;
};

export type DemoOrderLine = { productKey: string; qty: number };

export type DemoPayment = { date: string; amount: number };

export type DemoOrder = {
  seq: number;
  distributorKey: string;
  placedOn: string;
  /** 'received' orders have a bill, a GRN and a payment history; 'placed' orders are new today. */
  state: 'received' | 'placed';
  lines: DemoOrderLine[];
  billedOn: string | null;
  dispatchedOn: string | null;
  receivedOn: string | null;
  billTotal: number;
  payments: DemoPayment[];
};

export type DemoPlan = {
  today: string;
  categories: DemoCategory[];
  products: DemoProduct[];
  distributors: DemoDistributor[];
  customers: DemoCustomer[];
  orders: DemoOrder[];
  /** Opening quantity per product key in the main store, enough for the whole month. */
  openingStock: Record<string, number>;
  openingStockDate: string;
};

/** A small deterministic random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

const CATEGORY_NAMES = ['Beverages', 'Snacks', 'Dairy', 'Household', 'Personal care', 'Staples'];

const PRODUCT_NAMES: readonly (readonly string[])[] = [
  [
    'Ceylon tea 100g',
    'Ceylon tea 400g',
    'Green tea 50g',
    'Instant coffee 50g',
    'Milk tea mix',
    'Ginger beer 1L',
    'Orange cordial 750ml',
    'Lime juice 1L',
    'King coconut water',
    'Soda water 500ml',
  ],
  [
    'Cream crackers 200g',
    'Chocolate biscuit 90g',
    'Chilli chips 60g',
    'Cassava chips 100g',
    'Mixture 150g',
    'Peanut packet 100g',
    'Wafer roll 75g',
    'Marie biscuit 250g',
    'Fruit toffee 200g',
    'Cashew nuts 100g',
  ],
  [
    'Full cream milk powder 400g',
    'Full cream milk powder 1kg',
    'Fresh milk 1L',
    'Curd 400ml',
    'Yoghurt cup 80g',
    'Butter 200g',
    'Cheese slices 150g',
    'Condensed milk 395g',
    'Ghee 250g',
    'Ice cream tub 1L',
  ],
  [
    'Dish wash liquid 500ml',
    'Laundry powder 1kg',
    'Floor cleaner 1L',
    'Toilet cleaner 500ml',
    'Mosquito coil 10s',
    'Bin bags 20s',
    'Scouring pad 3s',
    'Matches 10s',
    'Candles 6s',
    'Insect spray 300ml',
  ],
  [
    'Bath soap 100g',
    'Shampoo 180ml',
    'Toothpaste 120g',
    'Toothbrush',
    'Hair oil 200ml',
    'Face cream 50g',
    'Baby powder 200g',
    'Sanitary pads 8s',
    'Hand wash 250ml',
    'Talcum powder 100g',
  ],
  [
    'Samba rice 5kg',
    'Nadu rice 5kg',
    'Red dhal 1kg',
    'Sugar 1kg',
    'Salt 400g',
    'Coconut oil 1L',
    'Wheat flour 1kg',
    'Curry powder 100g',
    'Chilli powder 100g',
    'Turmeric 50g',
  ],
];

const SHOP_WORDS = [
  'Stores',
  'Traders',
  'Mart',
  'Supermarket',
  'Cash & Carry',
  'Provision Stores',
  'Enterprises',
  'Bakery',
  'Trading',
];
const SHOP_NAMES = [
  'Lanka',
  'Sri Devi',
  'Perera',
  'Silva',
  'Fernando',
  'Jayasinghe',
  'Rajapaksa',
  'Wickrama',
  'Gamage',
  'Samarasinghe',
  'Nilu',
  'Ruwan',
  'Kumari',
  'Saman',
  'Lakshmi',
  'Murugan',
  'Ranjan',
  'Anura',
  'Dilshan',
  'Priya',
];
const OWNER_FIRST = [
  'Nimal',
  'Kamal',
  'Sunil',
  'Ruwan',
  'Saman',
  'Nadeesha',
  'Chamari',
  'Kasun',
  'Lakmal',
  'Dinesh',
  'Mala',
  'Ranjith',
  'Suresh',
  'Kumar',
  'Anusha',
];
const OWNER_LAST = [
  'Perera',
  'Silva',
  'Fernando',
  'Jayawardena',
  'Bandara',
  'Dissanayake',
  'Herath',
  'Gunawardena',
  'Senanayake',
  'Wijesinghe',
];

const DISTRIBUTORS: readonly Omit<DemoDistributor, 'key'>[] = [
  {
    code: 'KDY',
    name: 'Kandy Foods',
    ownerName: 'Nimal Perera',
    area: 'Kandy',
    phone: '+94812200100',
    email: 'kandy@demo.example',
    creditLimit: 150_000_000,
    tradeDiscountPercent: 10,
    paymentTermsDays: 30,
  },
  {
    code: 'GLE',
    name: 'Galle Traders',
    ownerName: 'Sunil Silva',
    area: 'Galle',
    phone: '+94912200200',
    email: 'galle@demo.example',
    creditLimit: 100_000_000,
    tradeDiscountPercent: 8,
    paymentTermsDays: 21,
  },
  {
    code: 'JAF',
    name: 'Jaffna Wholesale',
    ownerName: 'Kumar Selvam',
    area: 'Jaffna',
    phone: '+94212200300',
    email: 'jaffna@demo.example',
    creditLimit: 80_000_000,
    tradeDiscountPercent: 5,
    paymentTermsDays: 14,
  },
];

const AREAS: Record<string, readonly string[]> = {
  KDY: ['Peradeniya', 'Katugastota', 'Gampola', 'Kundasale', 'Digana', 'Pilimathalawa'],
  GLE: ['Karapitiya', 'Unawatuna', 'Hikkaduwa', 'Ambalangoda', 'Baddegama', 'Elpitiya'],
  JAF: ['Nallur', 'Chavakachcheri', 'Point Pedro', 'Kopay', 'Karainagar', 'Tellippalai'],
};

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length)] as T;
}

function between(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function buildProducts(random: () => number): {
  categories: DemoCategory[];
  products: DemoProduct[];
} {
  const categories = CATEGORY_NAMES.map((name, index) => ({ key: `cat${index + 1}`, name }));
  const products: DemoProduct[] = [];
  PRODUCT_NAMES.forEach((names, categoryIndex) => {
    names.forEach((name, index) => {
      const companyPrice = between(random, 40, 900) * 500; // Rs. 20 to Rs. 450 in cents, in 5-rupee steps
      const sequence = categoryIndex * 10 + index + 1;
      products.push({
        key: `p${sequence}`,
        code: `${(CATEGORY_NAMES[categoryIndex] ?? 'GEN').slice(0, 3).toUpperCase()}${String(sequence).padStart(3, '0')}`,
        name,
        categoryKey: `cat${categoryIndex + 1}`,
        cost: Math.round((companyPrice * 0.78) / 100) * 100,
        companyPrice,
        distributorPrice: Math.round((companyPrice * 1.12) / 100) * 100,
        mrp: Math.round((companyPrice * 1.3) / 500) * 500,
        vatApplicable: categoryIndex !== 5,
      });
    });
  });
  return { categories, products };
}

function buildCustomers(random: () => number, distributors: DemoDistributor[]): DemoCustomer[] {
  const customers: DemoCustomer[] = [];
  const perDistributor = DEMO_CUSTOMER_COUNT / distributors.length;
  distributors.forEach((distributor, distIndex) => {
    for (let i = 0; i < perDistributor; i += 1) {
      const number = distIndex * perDistributor + i + 1;
      const area = pick(AREAS[distributor.code] ?? [distributor.area], random);
      const owner = `${pick(OWNER_FIRST, random)} ${pick(OWNER_LAST, random)}`;
      const owes = random() < 0.3;
      customers.push({
        code: `C${String(number).padStart(4, '0')}`,
        name: `${pick(SHOP_NAMES, random)} ${pick(SHOP_WORDS, random)}`,
        ownerName: owner,
        phone: `+9477${String(1_000_000 + number * 3_137).slice(-7)}`,
        area,
        address: `${between(random, 1, 220)} Main Street, ${area}`,
        distributorKey: distributor.key,
        creditLimit: between(random, 5, 20) * 500_000,
        creditDays: pick([7, 14, 30], random),
        customerType: random() < 0.2 ? 'wholesale' : 'retail',
        openingBalance: owes ? between(random, 4, 120) * 50_000 : 0,
      });
    }
  });
  return customers;
}

function priceLines(
  lines: DemoOrderLine[],
  products: ReadonlyMap<string, DemoProduct>,
  distributor: DemoDistributor,
): number {
  const billLines: BillLine[] = [];
  for (const line of lines) {
    const product = products.get(line.productKey);
    if (!product) throw new Error(`Unknown product ${line.productKey}`);
    billLines.push({
      productId: product.key,
      code: product.code,
      name: product.name,
      qty: line.qty,
      unitPrice: product.companyPrice,
      lineDiscount: 0,
      vatApplicable: product.vatApplicable,
      lineTotal: line.qty * product.companyPrice,
    });
  }
  const bill = computeBill({
    lines: billLines,
    tradeDiscountPercent: distributor.tradeDiscountPercent,
    vatRate: DEMO_VAT_RATE,
  });
  if (!bill.ok) throw new Error(`Demo bill is invalid: ${bill.error}`);
  return bill.totals.total;
}

function buildOrders(
  random: () => number,
  today: string,
  products: DemoProduct[],
  distributors: DemoDistributor[],
): DemoOrder[] {
  const byKey = new Map(products.map((product) => [product.key, product]));
  const orders: DemoOrder[] = [];
  let seq = 0;

  for (const distributor of distributors) {
    // Each distributor orders every one to three days; the last bill lands two days before today
    // so that its goods have been received.
    let offset = DEMO_HISTORY_DAYS;
    while (offset > 3) {
      const placedOn = addDays(today, -offset);
      const lineCount = between(random, 4, 10);
      const chosen = new Set<string>();
      while (chosen.size < lineCount) chosen.add(pick(products, random).key);
      const lines = [...chosen].map((productKey) => ({
        productKey,
        qty: between(random, 2, 20) * 6,
      }));
      const billTotal = priceLines(lines, byKey, distributor);
      const billedOn = addDays(placedOn, 1);
      const dispatchedOn = addDays(placedOn, 2);
      const receivedOn = addDays(placedOn, 3);
      const due = dueDateFor(billedOn, distributor.paymentTermsDays);
      const payments: DemoPayment[] = [];
      const roll = random();
      if (due <= today && roll < 0.75) {
        // Paid in full around the due date, a few days either side.
        const paidOn = addDays(due, between(random, -3, 3));
        payments.push({ date: paidOn > today ? today : paidOn, amount: billTotal });
      } else if (roll < 0.9) {
        // Part paid soon after delivery.
        const amount = Math.round((billTotal * between(random, 3, 6)) / 10 / 100) * 100;
        const paidOn = addDays(receivedOn, between(random, 1, 6));
        if (paidOn <= today && amount > 0 && amount < billTotal)
          payments.push({ date: paidOn, amount });
      }
      seq += 1;
      orders.push({
        seq,
        distributorKey: distributor.key,
        placedOn,
        state: 'received',
        lines,
        billedOn,
        dispatchedOn,
        receivedOn,
        billTotal,
        payments,
      });
      offset -= between(random, 1, 3);
    }
  }

  // Three orders placed today wait for the company to accept them.
  for (const distributor of distributors) {
    const lines = [
      ...new Set([
        pick(products, random).key,
        pick(products, random).key,
        pick(products, random).key,
      ]),
    ].map((productKey) => ({ productKey, qty: between(random, 2, 10) * 6 }));
    seq += 1;
    orders.push({
      seq,
      distributorKey: distributor.key,
      placedOn: today,
      state: 'placed',
      lines,
      billedOn: null,
      dispatchedOn: null,
      receivedOn: null,
      billTotal: 0,
      payments: [],
    });
  }

  // Document numbers run in date order, as they would have in real life.
  orders.sort((a, b) =>
    a.placedOn === b.placedOn ? a.seq - b.seq : a.placedOn < b.placedOn ? -1 : 1,
  );
  return orders.map((order, index) => ({ ...order, seq: index + 1 }));
}

export function buildDemoPlan(today: string, seed = 20260101): DemoPlan {
  const random = rng(seed);
  const { categories, products } = buildProducts(random);
  const distributors: DemoDistributor[] = DISTRIBUTORS.map((distributor, index) => ({
    ...distributor,
    key: `d${index + 1}`,
  }));
  const customers = buildCustomers(random, distributors);
  const orders = buildOrders(random, today, products, distributors);

  // The store starts with what the month needs, plus a comfortable buffer.
  const demand = new Map<string, number>();
  for (const order of orders) {
    for (const line of order.lines)
      demand.set(line.productKey, (demand.get(line.productKey) ?? 0) + line.qty);
  }
  const openingStock: Record<string, number> = {};
  for (const product of products) {
    openingStock[product.key] = (demand.get(product.key) ?? 0) + between(random, 5, 40) * 12;
  }
  return {
    today,
    categories,
    products,
    distributors,
    customers,
    orders,
    openingStock,
    openingStockDate: addDays(today, -(DEMO_HISTORY_DAYS + 2)),
  };
}

/** What the bill of a plan order owes after its payments, in cents. */
export function outstandingOf(order: DemoOrder): number {
  const paid = order.payments.reduce((sum, payment) => sum + payment.amount, 0);
  return order.state === 'received' ? order.billTotal - paid : 0;
}
