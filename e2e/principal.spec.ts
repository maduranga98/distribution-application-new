import { FieldValue } from 'firebase-admin/firestore';
import { expect, test } from '@playwright/test';
import {
  PLATFORM_ADMIN,
  balanceOf,
  callCallable,
  clientCreate,
  clientUpdate,
  company,
  createCompanyAsPlatformAdmin,
  eventually,
  idWhere,
  signIn,
  stockAt,
  type CreatedCompany,
} from './emulators';
import {
  DIST_HEAD,
  PROD_HEAD,
  chooseOption,
  createUserOnTeamPage,
  importWorkbook,
  login,
  logout,
  workbook,
} from './ui';

test.describe.configure({ mode: 'serial' });

let co: CreatedCompany;

test('1. platform admin creates a principal-mode company', async ({ page }) => {
  co = await createCompanyAsPlatformAdmin({
    name: 'Lanka Foods',
    mode: 'principal',
    invoicePrefix: 'LF',
    ownerEmail: `owner.${Date.now()}@example.com`,
    ownerName: 'Olivia Owner',
  });
  const doc = await company(co.companyId).get();
  expect(doc.get('mode')).toBe('principal');
  expect(doc.get('settings.vatRate')).toBe(18);

  // The platform admin signs in and lands on the platform console, not a company.
  await login(page, PLATFORM_ADMIN.email, PLATFORM_ADMIN.password);
  await expect(page).toHaveURL(/\/platform$/);
  await page.goto('/platform/demo');
  await expect(page.getByRole('button', { name: 'Reset demo data' })).toBeVisible();
  await logout(page);
});

test('2. owner signs in and finishes the setup checklist', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await expect(page.getByText('1 of 5 done')).toBeVisible();

  await page.goto('/settings');
  await page.getByLabel('Legal name').fill('Lanka Foods (Pvt) Ltd');
  await page.getByLabel('Address').first().fill('12 Galle Road, Colombo 03');
  await page.getByLabel('Phone').first().fill('0112345678');
  await page.getByRole('button', { name: /save/i }).first().click();
  const saved = await eventually(
    () => company(co.companyId).get(),
    (snap) => JSON.stringify(snap.data() ?? {}).includes('Lanka Foods (Pvt) Ltd'),
    'the company profile to be saved',
  );
  expect(JSON.stringify(saved.data())).toContain('12 Galle Road, Colombo 03');
});

test('3. imports distributors, products, opening stock and customers', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);

  await page.goto('/distributors/import');
  await importWorkbook(
    page,
    [
      DIST_HEAD,
      ['KDY', 'Kandy Foods', 'Nimal Perera', '0771234567', '0771234567', 1000000, 10, 30],
      ['GLE', 'Galle Traders', 'Sunil Silva', '0712345678', '', 500000, 5, 14],
    ],
    /Import 2 rows/,
    /Import finished: 2 created/,
  );

  await page.goto('/products/import');
  await importWorkbook(
    page,
    [
      PROD_HEAD,
      ['TEA100', 'Tea 100g', 'Beverages', 'pcs', 80, 100, 120, 150, 'yes'],
      ['BIS200', 'Biscuit 200g', 'Snacks', 'pcs', 40, 50, 60, 75, 'yes'],
    ],
    /Import 2 products/,
    /Imported: 2 created/,
  );

  await page.goto('/stock/opening-import');
  await page.locator('input[type="file"]').setInputFiles(
    workbook([
      ['Store code', 'Product code', 'Qty'],
      ['MAIN', 'TEA100', 500],
      ['MAIN', 'BIS200', 300],
    ]),
  );
  await page.getByRole('button', { name: 'Post 2 opening movements' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Post 2 opening movements' })
    .click();

  // What the UI wrote, read straight from Firestore.
  const distributors = await company(co.companyId).collection('distributors').get();
  expect(distributors.docs.map((d) => d.get('code')).sort()).toEqual(['GLE', 'KDY']);
  const kandy = distributors.docs.find((d) => d.get('code') === 'KDY');
  expect(kandy?.get('creditLimit')).toBe(100000000); // Rs. 1,000,000.00 in cents
  expect(kandy?.get('tradeDiscountPercent')).toBe(10);
  const tea = await company(co.companyId)
    .collection('products')
    .where('code', '==', 'TEA100')
    .get();
  expect(tea.docs[0]?.get('companyPrice')).toBe(10000);

  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const teaId = tea.docs[0]?.id ?? '';
  await eventually(
    () => stockAt(co.companyId, `store_${storeId}`, teaId),
    (qty) => qty === 500,
    'opening stock of tea in the main store',
  );
});

let distributorLogin: { email: string; password: string; id: string };
let repPassword: string;
let storeLogin: { email: string; password: string };

test('4. owner creates a distributor login, a rep and a store user', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  const email = `kandy.${Date.now()}@example.com`;
  const password = await createUserOnTeamPage(page, {
    role: 'Distributor',
    name: 'Nimal Perera',
    login: email,
    distributor: 'Kandy Foods',
    phone: '0771234567',
  });
  repPassword = await createUserOnTeamPage(page, {
    role: 'Rep',
    name: 'Ravi Rep',
    login: 'RVK',
    distributor: 'Kandy Foods',
    phone: '0779876543',
  });
  const storeEmail = `store.${Date.now()}@example.com`;
  const storePassword = await createUserOnTeamPage(page, {
    role: 'Store',
    name: 'Sam Store',
    login: storeEmail,
    phone: '0712223334',
  });
  storeLogin = { email: storeEmail, password: storePassword };

  const kdyId = await idWhere(co.companyId, 'distributors', 'code', 'KDY');
  distributorLogin = { email, password, id: kdyId };
  const users = await company(co.companyId).collection('users').get();
  const roles = users.docs.map((d) => d.get('role')).sort();
  expect(roles).toEqual(['distributor', 'owner', 'rep', 'store']);
  expect(repPassword.length).toBeGreaterThan(5);
  await logout(page);
});

test('4b. a store user with a username signs in with it', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  const username = `stores.${Date.now()}`;
  const password = await createUserOnTeamPage(page, {
    role: 'Store',
    name: 'Uma Username',
    login: username,
  });
  expect(password).toHaveLength(8);
  await logout(page);
  await login(page, username, password);
  await logout(page);
});

test('5. the distributor imports customers', async ({ page }) => {
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/customers/import');
  const rows: (string | number)[][] = [
    ['Code', 'Shop name', 'Phone', 'Address', 'Credit limit (LKR)', 'Credit days'],
  ];
  for (let i = 1; i <= 5; i += 1) {
    rows.push([
      `C${String(i).padStart(3, '0')}`,
      `Shop ${i}`,
      `07712345${String(i).padStart(2, '0')}`,
      `${i} Main Street, Kandy`,
      50000,
      14,
    ]);
  }
  await importWorkbook(page, rows, /Import 5 rows/, /Imported: 5 created/);

  const customers = await company(co.companyId).collection('customers').get();
  expect(customers.size).toBe(5);
  for (const doc of customers.docs) {
    expect(doc.get('distributorId')).toBe(distributorLogin.id);
    expect(doc.get('balance') ?? 0).toBe(0);
  }
  await logout(page);
});

test('5b. the distributor opens My business, edits the phone and sees the terms read-only', async ({
  page,
}) => {
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.getByRole('link', { name: 'My business' }).click();
  await expect(page).toHaveURL(/\/my-business$/);
  await expect(page.getByRole('heading', { name: 'Kandy Foods', level: 1 })).toBeVisible();
  await expect(page.getByText('KDY', { exact: true })).toBeVisible();

  // The company's terms, as imported (10% discount, 30 days), with no way to edit them.
  const terms = page.getByRole('region', { name: 'Your terms' });
  await expect(terms.getByText('10%')).toBeVisible();
  await expect(terms.getByText('30 days')).toBeVisible();
  await expect(terms.getByText(/set by the company/i)).toBeVisible();
  await expect(terms.getByRole('button')).toHaveCount(0);
  await expect(terms.getByRole('textbox')).toHaveCount(0);

  // None of the staff actions are offered.
  for (const name of ['Edit', 'Deactivate', 'Reactivate', 'Create login']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }

  // The limited form shows contact fields only.
  await page.getByRole('button', { name: 'Edit contact details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit contact details' });
  await expect(dialog.getByRole('textbox', { name: /^Phone/ })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: /^SMS number/ })).toBeVisible();
  for (const hidden of [/^Credit limit/, /^Trade discount/, /^Payment terms/, /^Business name/]) {
    await expect(dialog.getByLabel(hidden)).toHaveCount(0);
  }

  // The SMS number keeps its 07XXXXXXXX rule.
  await dialog.getByRole('textbox', { name: /^SMS number/ }).fill('12345');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('Use the format 07XXXXXXXX.')).toBeVisible();
  await dialog.getByRole('textbox', { name: /^SMS number/ }).fill('0771234567');

  await dialog.getByRole('textbox', { name: /^Phone/ }).fill('0779998887');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Contact details saved')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  const stored = await eventually(
    () => company(co.companyId).collection('distributors').doc(distributorLogin.id).get(),
    (snap) => snap.get('phone') === '+94779998887',
    'the distributor phone after its own edit',
  );
  // Only contact fields moved; the company's terms and the balance did not.
  expect(stored.get('creditLimit')).toBe(100000000);
  expect(stored.get('tradeDiscountPercent')).toBe(10);
  expect(stored.get('paymentTermsDays')).toBe(30);
  expect(stored.get('balance') ?? 0).toBe(0);
  const audit = await company(co.companyId)
    .collection('auditLog')
    .where('distributorId', '==', distributorLogin.id)
    .where('what', '==', 'distributor.update')
    .get();
  expect(audit.docs.some((d) => d.get('new')?.phone === '+94779998887')).toBe(true);

  // A direct write of a term or the balance is refused by the rules, whatever the page offers;
  // a contact field is accepted.
  const token = await signIn(distributorLogin.email, distributorLogin.password);
  const path = `companies/${co.companyId}/distributors/${distributorLogin.id}`;
  expect(await clientUpdate(token, path, { creditLimit: 1 })).toBe(403);
  expect(await clientUpdate(token, path, { tradeDiscountPercent: 99 })).toBe(403);
  expect(await clientUpdate(token, path, { balance: 0 })).toBe(403);
  expect(await clientUpdate(token, path, { notes: 'Deliveries before 10am' })).toBe(200);
  const after = await company(co.companyId)
    .collection('distributors')
    .doc(distributorLogin.id)
    .get();
  expect(after.get('creditLimit')).toBe(100000000);
  expect(after.get('tradeDiscountPercent')).toBe(10);
  await logout(page);
});

let grnId = '';

test('6. owner raises and sends a GRN for 100 teas', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/grn/new');
  await chooseOption(page.getByRole('combobox', { name: 'Distributor' }), 'Kandy Foods');
  await chooseOption(page.getByRole('combobox', { name: 'From store' }), 'Main store');
  await chooseOption(page.getByRole('combobox').last(), 'Tea 100g');
  await page.getByRole('textbox', { name: 'Quantity' }).fill('100');
  await page.getByRole('button', { name: 'Save and send' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send this GRN?' })
    .getByRole('button', { name: 'Send' })
    .click();
  await expect(page).not.toHaveURL(/\/grn\/new$/);

  const grns = await eventually(
    () => company(co.companyId).collection('grns').get(),
    (snap) => snap.size === 1,
    'the GRN document',
  );
  grnId = grns.docs[0]?.id ?? '';
  await eventually(
    async () => (await company(co.companyId).collection('grns').doc(grnId).get()).get('status'),
    (status) => status === 'sent',
    'GRN status sent',
  );

  // Sending moves stock out of the store into transit.
  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  await eventually(
    () => stockAt(co.companyId, `store_${storeId}`, teaId),
    (qty) => qty === 400,
    'store stock after sending the GRN',
  );
  await logout(page);
});

test('7. the distributor receives the GRN with a shortage of 5', async ({ page }) => {
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto(`/grn/${grnId}/receive`);
  await page.getByRole('textbox', { name: 'Received' }).fill('95');
  await page
    .getByRole('textbox', { name: 'Reason for the difference' })
    .fill('5 packs damaged on the road');
  await chooseOption(page.getByRole('combobox', { name: 'Missing goods' }), 'Return to store');
  await page.getByRole('button', { name: 'Confirm receipt' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm receipt' }).click();

  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  await eventually(
    async () => (await company(co.companyId).collection('grns').doc(grnId).get()).get('status'),
    (status) => status === 'approved',
    'GRN approved',
  );
  // 500 opened, 100 sent, 95 received, 5 back to the store.
  await eventually(
    () => stockAt(co.companyId, `dist_${distributorLogin.id}`, teaId),
    (qty) => qty === 95,
    'distributor stock after receipt',
  );
  expect(await stockAt(co.companyId, `store_${storeId}`, teaId)).toBe(405);
  expect(await stockAt(co.companyId, `transit_${grnId}`, teaId)).toBe(0);
  await logout(page);
});

let orderId = '';

test('8. the owner turns on SMS; support has assigned the sender ID', async ({ page }) => {
  // The sender ID is registered by support and is not editable by the owner.
  await company(co.companyId).update({ 'settings.smsSenderId': 'LANKAFOODS' });
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/settings?tab=messaging');
  await page.getByRole('switch', { name: 'Send SMS notifications' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await eventually(
    async () => (await company(co.companyId).get()).get('settings.smsEnabled'),
    (enabled) => enabled === true,
    'settings.smsEnabled',
  );
  await logout(page);
});

test('9. the distributor places an order for 20 teas', async ({ page }) => {
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/orders/new');
  await chooseOption(page.getByRole('combobox').last(), 'Tea 100g');
  await page.getByRole('listitem').getByRole('textbox').fill('20');
  await page.getByRole('button', { name: 'Place order' }).click();
  const orders = await eventually(
    () => company(co.companyId).collection('orders').get(),
    (snap) => snap.size === 1,
    'the order document',
  );
  const order = orders.docs[0];
  orderId = order?.id ?? '';
  expect(order?.get('status')).toBe('placed');
  expect(order?.get('distributorId')).toBe(distributorLogin.id);
  expect(order?.get('orderNo')).toMatch(/^ORD-\d{6}$/);
  await logout(page);
});

const TEA_PRICE = 10000; // Rs. 100.00 in cents

test('10. the company accepts the order and sends it to the store', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto(`/orders/${orderId}`);
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  const accept = page.getByRole('dialog');
  await chooseOption(accept.getByRole('combobox').first(), 'Main store');
  await accept.getByRole('button', { name: 'Accept order' }).click();
  await eventually(
    async () => (await company(co.companyId).collection('orders').doc(orderId).get()).get('status'),
    (status) => status === 'accepted',
    'order accepted',
  );

  await page.getByRole('button', { name: 'Send to store' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Send to store' }).click();
  await eventually(
    async () => (await company(co.companyId).collection('orders').doc(orderId).get()).get('status'),
    (status) => status === 'sent_to_store',
    'order sent to the store',
  );

  // The order stays on the list the owner lands on, however far it has moved.
  await page.goto('/orders');
  await expect(page.getByRole('button', { name: /In progress/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('cell', { name: 'With store' })).toBeVisible();

  // Stock is reserved, not moved: the store still holds 405 on hand.
  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  expect(await stockAt(co.companyId, `store_${storeId}`, teaId)).toBe(405);
  await logout(page);
});

test('11. the store user picks and confirms the order as set', async ({ page }) => {
  await login(page, storeLogin.email, storeLogin.password);
  await page.goto(`/orders/${orderId}/pick`);
  await expect(page.getByRole('checkbox').first()).toBeVisible();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await page.getByRole('button', { name: 'Confirm set' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm set' }).click();
  await eventually(
    async () => (await company(co.companyId).collection('orders').doc(orderId).get()).get('status'),
    (status) => status === 'set',
    'order set',
  );
  await logout(page);
});

let billId = '';

test('12. the company bills the order: 10% trade discount, 18% VAT, due in 30 days', async ({
  page,
}) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto(`/orders/${orderId}`);
  await page.getByRole('button', { name: 'Create bill' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Create bill' }).click();

  const order = await eventually(
    () => company(co.companyId).collection('orders').doc(orderId).get(),
    (snap) => snap.get('status') === 'billed',
    'order billed',
  );
  billId = String(order.get('billId'));
  const bill = await company(co.companyId).collection('invoices').doc(billId).get();
  const subtotal = 20 * TEA_PRICE;
  const discount = Math.round(subtotal * 0.1);
  const vat = Math.round((subtotal - discount) * 0.18);
  expect(bill.get('type')).toBe('distributor_sale');
  expect(bill.get('vatRate')).toBe(18);
  expect(bill.get('tradeDiscountPercent')).toBe(10);
  expect(bill.get('paymentTermsDays')).toBe(30);
  expect(bill.get('totals.subtotal')).toBe(subtotal);
  expect(bill.get('totals.tradeDiscount')).toBe(discount);
  expect(bill.get('totals.vat')).toBe(vat);
  expect(bill.get('totals.total')).toBe(subtotal - discount + vat);
  expect(bill.get('totals.total')).toBe(212400);
  expect(String(bill.get('dueDate'))).toBe(colomboDatePlus(30));

  // The distributor now owes the bill.
  await eventually(
    () => balanceOf(co.companyId, 'distributors', distributorLogin.id),
    (balance) => balance === 212400,
    'distributor balance after billing',
  );
  await logout(page);
});

function colomboDatePlus(days: number): string {
  const now = new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000);
  return now.toISOString().slice(0, 10);
}

test('13. the company dispatches; exactly one SMS reaches the fake provider', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto(`/orders/${orderId}`);
  await page.getByRole('button', { name: 'Dispatch', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /Vehicle number/ }).fill('WP CAB-1234');
  await dialog.getByLabel(/Expected delivery date/).fill(colomboDatePlus(1));
  await dialog.getByRole('textbox', { name: /Driver name/ }).fill('Kamal Driver');
  await dialog.getByRole('textbox', { name: /Driver phone/ }).fill('0771112223');
  await dialog.getByRole('button', { name: 'Dispatch', exact: true }).click();

  const order = await eventually(
    () => company(co.companyId).collection('orders').doc(orderId).get(),
    (snap) => snap.get('status') === 'dispatched',
    'order dispatched',
  );
  const dispatchGrnId = String(order.get('grnId'));
  expect(dispatchGrnId).not.toBe('');

  // Dispatch sends a GRN: 20 teas leave the store (405 -> 385) and wait in transit.
  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  await eventually(
    () => stockAt(co.companyId, `store_${storeId}`, teaId),
    (qty) => qty === 385,
    'store stock after dispatch',
  );
  expect(await stockAt(co.companyId, `transit_${dispatchGrnId}`, teaId)).toBe(20);

  // One SMS, through the fake provider, to the distributor's SMS number.
  const log = await eventually(
    () => company(co.companyId).collection('smsLog').get(),
    (snap) => snap.docs.some((d) => d.get('status') === 'sent'),
    'the dispatch SMS to be sent',
  );
  const dispatchSms = log.docs.filter((d) => d.id === `dispatch_${orderId}`);
  expect(dispatchSms).toHaveLength(1);
  expect(dispatchSms[0]?.get('provider')).toBe('fake');
  expect(dispatchSms[0]?.get('to')).toMatch(/771234567$/);
  expect(dispatchSms[0]?.get('text')).toContain('Rs. 2,124.00'); // the bill total, VAT included
  expect(log.docs.filter((d) => d.get('status') === 'sent')).toHaveLength(1);
  await logout(page);
});

test('14. a distributor payment is recorded and the bill becomes paid', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/payments/new');
  await chooseOption(page.getByRole('combobox', { name: 'Distributor' }), 'Kandy Foods');
  await page.getByRole('textbox', { name: 'Amount received' }).fill('2124');
  // The unpaid bills load a moment after the distributor is chosen; save only once the whole amount is allocated.
  await expect(page.getByText('DB-000001').first()).toBeVisible();
  await expect(
    page.getByText('Allocated to bills').locator('xpath=following-sibling::*[1]'),
  ).toHaveText('Rs. 2,124.00');
  await page.getByRole('button', { name: 'Save payment' }).click();

  const bill = await eventually(
    () => company(co.companyId).collection('invoices').doc(billId).get(),
    (snap) => snap.get('status') === 'paid',
    'the bill to be paid',
  );
  expect(bill.get('paidAmount')).toBe(212400);
  const payments = await company(co.companyId).collection('payments').get();
  expect(payments.size).toBe(1);
  expect(payments.docs[0]?.get('amount')).toBe(212400);
  await eventually(
    () => balanceOf(co.companyId, 'distributors', distributorLogin.id),
    (balance) => balance === 0,
    'distributor balance after payment',
  );
  await logout(page);
});

test('15. the distributor loads a vehicle; the warehouse and the vehicle stock move', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  const warehouse = `dist_${distributorLogin.id}`;
  // Vehicles are set up by the company; the fixture stands in for that step.
  const vehicle = await company(co.companyId).collection('vehicles').add({
    registrationNo: 'WP CAB-1234',
    type: 'van',
    capacityKg: 1000,
    distributorId: distributorLogin.id,
    repId: null,
    locationType: 'vehicle',
    active: true,
  });
  await company(co.companyId)
    .collection('vehicles')
    .doc(vehicle.id)
    .update({ locationId: vehicle.id });

  const before = await stockAt(co.companyId, warehouse, teaId);
  expect(before).toBeGreaterThanOrEqual(40);

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/loading/new');
  await chooseOption(page.getByRole('combobox', { name: 'Vehicle' }), 'WP CAB-1234');
  await chooseOption(page.getByRole('combobox', { name: 'Rep' }), 'Ravi Rep');
  await chooseOption(page.getByRole('combobox').last(), 'Tea 100g');
  await page.getByRole('textbox', { name: 'Quantity' }).fill('40');
  await page.getByRole('button', { name: 'Save and post' }).click();
  await page
    .getByRole('alertdialog', { name: 'Post this loading?' })
    .getByRole('button', { name: 'Post loading' })
    .click();
  await expect(page.getByText('LD-000001').first()).toBeVisible();

  const loadings = await eventually(
    () => company(co.companyId).collection('loadings').get(),
    (snap) => snap.size === 1 && snap.docs[0]?.get('status') === 'posted',
    'the posted loading',
  );
  const posted = loadings.docs[0];
  expect(posted?.get('loadingNo')).toBe('LD-000001');
  expect(posted?.get('vehicleId')).toBe(vehicle.id);
  expect(posted?.get('totalValue')).toBeGreaterThan(0);
  // Posting handed the vehicle to the rep named on the loading.
  await eventually(
    async () =>
      (await company(co.companyId).collection('vehicles').doc(vehicle.id).get()).get('repId'),
    (repId) => repId === posted?.get('repId'),
    'the vehicle assigned to the rep',
  );

  await eventually(
    () => stockAt(co.companyId, vehicle.id, teaId),
    (qty) => qty === 40,
    'vehicle stock after loading',
  );
  expect(await stockAt(co.companyId, warehouse, teaId)).toBe(before - 40);

  const moves = await company(co.companyId)
    .collection('stockMovements')
    .where('refId', '==', posted?.id ?? '')
    .get();
  expect(moves.size).toBe(1);
  expect(moves.docs[0]?.get('type')).toBe('load');
  expect(moves.docs[0]?.get('fromLocation')).toBe(warehouse);
  expect(moves.docs[0]?.get('toLocation')).toBe(vehicle.id);
  await logout(page);
});

// ---------------------------------------------------------------- day closing
//
// The load is posted as the 'load' stock movement the loading function writes
// (the loading UI itself is covered by test 15). The rep app is not built yet either,
// so the rep's invoice, payment and closing are written as the rep app will write
// them (the rules for those writes are covered in tests/rules). Everything after
// that is real: the stock triggers, onDayClosingCreated and the dashboard.

const VEHICLE_ID = 'veh-closing-1';
let repUid = '';
let warehouseBefore = 0;
let customerId = '';

function today(): string {
  return colomboDatePlus(0);
}

test('16. the distributor loads 40 teas onto the vehicle and sees it is not yet closed', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  repUid = await idWhere(co.companyId, 'users', 'role', 'rep');
  customerId = await idWhere(co.companyId, 'customers', 'code', 'C001');
  const dist = `dist_${distributorLogin.id}`;
  warehouseBefore = await stockAt(co.companyId, dist, teaId);

  await company(co.companyId).collection('vehicles').doc(VEHICLE_ID).set({
    registrationNo: 'WP CAB-9999',
    type: 'van',
    capacityKg: 1000,
    distributorId: distributorLogin.id,
    repId: repUid,
    locationType: 'vehicle',
    locationId: VEHICLE_ID,
    active: true,
  });
  await company(co.companyId).collection('loadings').doc('load-e2e-1').set({
    distributorId: distributorLogin.id,
    vehicleId: VEHICLE_ID,
    date: today(),
    status: 'posted',
  });
  await company(co.companyId).collection('stockMovements').doc('load-e2e-1').set({
    type: 'load',
    productId: teaId,
    qty: 40,
    fromLocation: dist,
    toLocation: VEHICLE_ID,
    refType: 'loading',
    refId: 'load-e2e-1',
    note: 'Morning load',
    createdBy: distributorLogin.id,
    createdAt: FieldValue.serverTimestamp(),
    distributorId: distributorLogin.id,
  });
  await eventually(
    () => stockAt(co.companyId, VEHICLE_ID, teaId),
    (qty) => qty === 40,
    'stock on the vehicle after loading',
  );
  expect(await stockAt(co.companyId, dist, teaId)).toBe(warehouseBefore - 40);

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/closings');
  const strip = page.getByRole('region', { name: 'Not yet closed today' });
  await expect(strip).toBeVisible();
  await expect(strip.getByText('WP CAB-9999')).toBeVisible();
  await logout(page);
});

test('17. the rep sells 25 teas through the invoice path and takes Rs. 1,500.00 in cash', async () => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  await company(co.companyId)
    .collection('invoices')
    .doc('inv-closing-1')
    .set({
      type: 'sale',
      number: 'INV-RVK-000001',
      customerId,
      distributorId: distributorLogin.id,
      vehicleId: VEHICLE_ID,
      repId: repUid,
      lines: [{ productId: teaId, qty: 25 }],
      total: 250000,
      date: today(),
      createdBy: repUid,
      createdAt: FieldValue.serverTimestamp(),
    });
  await eventually(
    () => stockAt(co.companyId, VEHICLE_ID, teaId),
    (qty) => qty === 15,
    'stock on the vehicle after the sale',
  );

  await company(co.companyId).collection('payments').doc('pay-closing-1').set({
    type: 'customer',
    partyId: customerId,
    distributorId: distributorLogin.id,
    repId: repUid,
    receivedBy: repUid,
    createdBy: repUid,
    amount: 150000,
    method: 'cash',
    status: 'received',
    allocations: [],
    note: '',
    createdAt: FieldValue.serverTimestamp(),
  });
});

test('18. the rep closes the day one tea and Rs. 10.00 short; the figures are worked out', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  const id = `${VEHICLE_ID}_${today()}`;
  await company(co.companyId)
    .collection('dayClosings')
    .doc(id)
    .set({
      distributorId: distributorLogin.id,
      vehicleId: VEHICLE_ID,
      repId: repUid,
      date: today(),
      status: 'submitted',
      version: 1,
      declared: {
        stock: [{ productId: teaId, qty: 14 }],
        cash: 140000,
        cheques: 0,
        chequeCount: 0,
      },
      submittedBy: repUid,
      submittedAt: FieldValue.serverTimestamp(),
    });

  // onDayClosingCreated writes what the books expect, and the differences.
  const closing = await eventually(
    () => company(co.companyId).collection('dayClosings').doc(id).get(),
    (snap) => snap.get('expectedVersion') === 1,
    'the expected figures',
  );
  expect(closing.get('expected')).toEqual({
    stock: [{ productId: teaId, qty: 15 }],
    cash: 150000,
    cheques: 0,
    chequeCount: 0,
  });
  expect(closing.get('differences')).toEqual({
    stock: [{ productId: teaId, qty: -1 }],
    cash: -10000,
    cheques: 0,
  });

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/closings');
  await expect(
    page.getByRole('region', { name: 'Not yet closed today' }).getByText('WP CAB-9999'),
  ).toHaveCount(0);
  await page.getByRole('row', { name: /WP CAB-9999/ }).click();
  await expect(page).toHaveURL(new RegExp(`/closings/${id}$`));
  const stock = page.getByRole('region', { name: 'Unloading (remaining stock)' });
  await expect(stock.getByRole('row', { name: /Tea 100g/ })).toContainText('15 pcs');
  await expect(stock.getByRole('row', { name: /Tea 100g/ })).toContainText('14 pcs');
  await expect(stock.getByRole('row', { name: /Tea 100g/ })).toContainText('-1 pcs');
  await expect(page.getByRole('region', { name: 'Cash' })).toContainText('-Rs. 100.00');
  await logout(page);
});

test('19. the distributor approves: the counted teas return to the warehouse, one stays on the vehicle', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  const id = `${VEHICLE_ID}_${today()}`;
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto(`/closings/${id}`);
  await page.getByRole('button', { name: 'Confirm unloading', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm unloading' }).click();

  await eventually(
    async () => (await company(co.companyId).collection('dayClosings').doc(id).get()).get('status'),
    (status) => status === 'approved',
    'closing approved',
  );

  // Warehouse: 55 + the 14 counted. Vehicle: 15 expected - 14 unloaded = 1 left, not written off.
  await eventually(
    () => stockAt(co.companyId, `dist_${distributorLogin.id}`, teaId),
    (qty) => qty === warehouseBefore - 40 + 14,
    'warehouse stock after the unload',
  );
  expect(await stockAt(co.companyId, VEHICLE_ID, teaId)).toBe(1);

  const unload = await company(co.companyId)
    .collection('stockMovements')
    .doc(`clo_${id}_ul_${teaId}`)
    .get();
  expect(unload.data()).toMatchObject({ type: 'unload', qty: 14, refType: 'closing', refId: id });

  const shortage = await company(co.companyId)
    .collection('repShortages')
    .doc(`sh_${id}_${teaId}`)
    .get();
  expect(shortage.data()).toMatchObject({
    kind: 'stock',
    qty: 1,
    valueAtCost: 8000,
    status: 'open',
    repId: repUid,
  });
  const handover = await company(co.companyId).collection('cashHandovers').doc(id).get();
  expect(handover.data()).toMatchObject({
    expectedCash: 150000,
    receivedCash: 140000,
    difference: -10000,
  });
  const cash = await company(co.companyId).collection('repShortages').doc(`sh_${id}_cash`).get();
  expect(cash.data()).toMatchObject({ kind: 'cash', valueAtCost: 10000, status: 'open' });

  // Approving again writes nothing: the second call reports it was already done.
  const before = (await company(co.companyId).collection('stockMovements').get()).size;
  const token = await signIn(distributorLogin.email, distributorLogin.password);
  const second = await callCallable<{ alreadyDone: boolean }>(
    'approveClosing',
    { closingId: id },
    token,
  );
  expect(second.alreadyDone).toBe(true);
  expect((await company(co.companyId).collection('stockMovements').get()).size).toBe(before);
  expect(await stockAt(co.companyId, `dist_${distributorLogin.id}`, teaId)).toBe(
    warehouseBefore - 40 + 14,
  );
  await logout(page);
});

test('20. the distributor writes off the missing tea and the vehicle is clear', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/closings');
  await page.getByRole('button', { name: 'View shortages' }).click();
  await page
    .getByRole('row', { name: /Tea 100g/ })
    .getByRole('button', { name: 'Resolve' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Resolve this shortage' });
  await chooseOption(dialog.getByRole('combobox', { name: 'How is it resolved?' }), 'Written off');
  await dialog.getByRole('button', { name: 'Resolve' }).click();
  await expect(dialog.getByText('A note is required to write off or waive.')).toBeVisible();
  await dialog.getByRole('textbox', { name: /Note/ }).fill('Damaged on the road');
  await dialog.getByRole('button', { name: 'Resolve' }).click();

  await eventually(
    () => stockAt(co.companyId, VEHICLE_ID, teaId),
    (qty) => qty === 0,
    'vehicle stock after the write-off',
  );
  const open = await company(co.companyId)
    .collection('repShortages')
    .where('status', '==', 'open')
    .get();
  expect(open.docs.map((d) => d.get('kind'))).toEqual(['cash']);
  expect(await stockAt(co.companyId, `dist_${distributorLogin.id}`, teaId)).toBe(
    warehouseBefore - 40 + 14,
  );
  await logout(page);
});

test('21. a shop on credit hold cannot be billed on credit, but a cash bill goes through', async ({
  page,
}) => {
  const heldShop = await idWhere(co.companyId, 'customers', 'code', 'C003');
  const distributorUid = await idWhere(co.companyId, 'users', 'role', 'distributor');
  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto(`/customers/${heldShop}`);
  await page.getByRole('button', { name: 'Put on credit hold' }).click();
  const dialog = page.getByRole('dialog', { name: /Put Shop 3 on credit hold/ });
  await dialog.getByRole('button', { name: 'Put on hold' }).click();
  await expect(dialog.getByText('Give a reason (up to 200 characters).')).toBeVisible();
  await dialog.getByRole('textbox', { name: /Reason/ }).fill('Cheque bounced twice');
  await dialog.getByRole('button', { name: 'Put on hold' }).click();
  await expect(page.getByText('On credit hold.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Release hold' })).toBeVisible();

  const held = await company(co.companyId).collection('customers').doc(heldShop).get();
  expect(held.get('creditHold')).toBe(true);
  expect(held.get('creditHoldReason')).toBe('Cheque bounced twice');
  expect(held.get('creditHoldBy')).toBe(distributorUid);

  const token = await signIn(distributorLogin.email, distributorLogin.password);
  const sale = (extra: Record<string, string | number>) => ({
    type: 'sale',
    customerId: heldShop,
    distributorId: distributorLogin.id,
    total: 50000,
    date: today(),
    createdBy: distributorUid,
    createdAt: new Date(),
    ...extra,
  });
  const base = `companies/${co.companyId}/invoices`;
  expect(
    await clientCreate(
      token,
      `${base}/inv-hold-credit`,
      sale({ paymentType: 'credit', paidAmount: 0 }),
    ),
  ).toBe(403);
  expect(
    await clientCreate(
      token,
      `${base}/inv-hold-cash`,
      sale({ paymentType: 'cash', paidAmount: 50000 }),
    ),
  ).toBe(200);

  const credit = await company(co.companyId).collection('invoices').doc('inv-hold-credit').get();
  const cash = await company(co.companyId).collection('invoices').doc('inv-hold-cash').get();
  expect(credit.exists).toBe(false);
  expect(cash.exists).toBe(true);

  // Releasing the hold lets the credit bill through.
  await page.getByRole('button', { name: 'Release hold' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Release' }).click();
  await expect(page.getByText('On credit hold.', { exact: true })).toHaveCount(0);
  expect(
    await clientCreate(
      token,
      `${base}/inv-released-credit`,
      sale({ paymentType: 'credit', paidAmount: 0 }),
    ),
  ).toBe(200);
  await logout(page);
});

test('22. a post-dated cheque is deposited once its date comes, then one bounces with a bank charge', async ({
  page,
}) => {
  const shop = await idWhere(co.companyId, 'customers', 'code', 'C004');
  const distributorUid = await idWhere(co.companyId, 'users', 'role', 'distributor');
  const token = await signIn(distributorLogin.email, distributorLogin.password);
  const before = await balanceOf(co.companyId, 'customers', shop);

  const tomorrow = colomboDatePlus(1);
  const yesterday = colomboDatePlus(-1);
  const cheque = (chequeNo: string, chequeDate: string, postDated: boolean) => ({
    type: 'customer',
    partyId: shop,
    distributorId: distributorLogin.id,
    amount: 100000,
    method: 'cheque',
    status: 'received',
    chequeNo,
    chequeDate,
    bank: 'Sampath',
    postDated,
    allocations: [],
    receivedBy: distributorUid,
    createdBy: distributorUid,
    createdAt: FieldValue.serverTimestamp(),
  });
  // Written as the rep app writes it: a create-only fact, which the payment function then applies.
  const payments = company(co.companyId).collection('payments');
  await payments.doc('chq-post').set(cheque('900001', tomorrow, true));
  await payments.doc('chq-ready').set(cheque('900002', yesterday, false));

  // A cheque dated tomorrow cannot go on a slip yet; the function refuses it.
  await expect(
    callCallable(
      'createChequeDeposit',
      {
        paymentIds: ['chq-post'],
        bankName: 'Sampath Bank',
        date: today(),
        requestId: 'e2e-early-0001',
      },
      token,
    ),
  ).rejects.toThrow();

  // The date passes (moved on the document, as the clock cannot be): now it is ready too.
  await company(co.companyId)
    .collection('payments')
    .doc('chq-post')
    .update({ chequeDate: yesterday });

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/payments/cheques');
  await expect(page.getByText('900001').first()).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('button', { name: /Deposit selected \(2\)/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Deposit these cheques?' });
  await expect(dialog.getByText('Rs. 2,000.00')).toBeVisible();
  await dialog.getByRole('textbox', { name: /Bank/ }).fill('Sampath Bank');
  await dialog.getByRole('button', { name: 'Deposit 2' }).click();

  await expect(page).toHaveURL(/\/payments\/cheques\/deposits\/[^/]+$/);
  await expect(page.getByRole('heading', { name: 'DEP-000001' })).toBeVisible();
  await expect(page.getByText('900002')).toBeVisible();
  const deposits = await company(co.companyId).collection('chequeDeposits').get();
  expect(deposits.size).toBe(1);
  expect(deposits.docs[0]?.get('totalAmount')).toBe(200000);
  for (const id of ['chq-post', 'chq-ready']) {
    const doc = await company(co.companyId).collection('payments').doc(id).get();
    expect(doc.get('status')).toBe('banked');
    expect(doc.get('chequeDepositId')).toBe(deposits.docs[0]?.id);
  }
  const afterPayments = await eventually(
    () => balanceOf(co.companyId, 'customers', shop),
    (balance) => balance === before - 200000,
    'shop balance after two cheques',
  );

  // The bank returns one cheque and charges Rs. 150.00.
  await page.goto('/payments/chq-ready');
  await page.getByRole('button', { name: 'Mark bounced' }).click();
  const bounce = page.getByRole('dialog', { name: /as bounced/ });
  await bounce.getByRole('textbox', { name: /Reason/ }).fill('Refer to drawer');
  await bounce.getByRole('textbox', { name: /Bank charge/ }).fill('150');
  await bounce.getByRole('button', { name: 'Mark bounced' }).click();
  await expect(bounce).toHaveCount(0);

  const adjustment = await eventually(
    () => company(co.companyId).collection('balanceAdjustments').doc('bounce_chq-ready').get(),
    (snap) => snap.exists,
    'the bounce charge adjustment',
  );
  expect(adjustment.get('amount')).toBe(15000);
  expect(adjustment.get('type')).toBe('correction');
  expect(adjustment.get('reason')).toBe('Bounce charge');
  // The cheque comes off the balance again and the bank's fee goes on: +1000.00 +150.00.
  await eventually(
    () => balanceOf(co.companyId, 'customers', shop),
    (balance) => balance === afterPayments + 100000 + 15000,
    'shop balance after the bounce and its charge',
  );

  await page.goto(`/customers/${shop}`);
  await page.getByRole('tab', { name: 'Bounced cheques' }).click();
  await expect(page.getByText('900002')).toBeVisible();
  await expect(page.getByText(/1 bounced cheques, Rs\. 150\.00 in bank charges/)).toBeVisible();
  await logout(page);
});

test('23. a market return is received and inspected: one item resold, one claimed, the shop credited once', async ({
  page,
}) => {
  const teaId = await idWhere(co.companyId, 'products', 'code', 'TEA100');
  const biscuitId = await idWhere(co.companyId, 'products', 'code', 'BIS200');
  const shop = await idWhere(co.companyId, 'customers', 'code', 'C004');
  const repId = await idWhere(co.companyId, 'users', 'role', 'rep');
  const kdy = distributorLogin.id;
  const returns = `ret_${kdy}`;
  const returnNo = 'MR-REP1-000001';

  // The rep app collects 6 teas (expired) and 4 biscuits (damaged); the functions move
  // them from the shop into the returns area.
  await company(co.companyId)
    .collection('marketReturns')
    .doc(returnNo)
    .set({
      returnNo,
      distributorId: kdy,
      repId,
      customerId: shop,
      date: today(),
      vehicleId: VEHICLE_ID,
      lines: [
        {
          productId: teaId,
          name: 'Tea 100g',
          qty: 6,
          reason: 'expired',
          unitCost: 8000,
          unitPrice: 10000,
        },
        {
          productId: biscuitId,
          name: 'Biscuit 200g',
          qty: 4,
          reason: 'damaged',
          unitCost: 4000,
          unitPrice: 5000,
        },
      ],
      totalAtCost: 64000,
      totalAtPrice: 80000,
      status: 'collected',
      note: '',
      photoPaths: [],
      createdAt: FieldValue.serverTimestamp(),
    });
  await eventually(
    async () => [
      await stockAt(co.companyId, returns, teaId),
      await stockAt(co.companyId, returns, biscuitId),
    ],
    ([tea, biscuit]) => tea === 6 && biscuit === 4,
    'the collected goods to reach the returns area',
  );

  const warehouseTea = await stockAt(co.companyId, `dist_${kdy}`, teaId);
  const warehouseBiscuit = await stockAt(co.companyId, `dist_${kdy}`, biscuitId);
  const balanceBefore = await balanceOf(co.companyId, 'customers', shop);

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.getByRole('link', { name: 'Market returns' }).click();
  await expect(page.getByRole('link', { name: returnNo })).toBeVisible();
  await page.getByRole('link', { name: returnNo }).click();

  // Receive: the biscuits arrive 1 short, and the shortfall is flagged.
  await page.getByRole('button', { name: 'Receive', exact: true }).click();
  const receive = page.getByRole('dialog', { name: `Receive ${returnNo}` });
  await receive.getByRole('textbox', { name: 'Received quantity' }).nth(1).fill('3');
  await receive.getByRole('button', { name: 'Confirm receipt' }).click();
  await expect(page.getByText('Short by 1').first()).toBeVisible();

  // Inspect: teas are claimed (credit Rs. 600.00 = 6 x Rs. 100.00), biscuits resold with no credit.
  await page.getByRole('button', { name: 'Inspect', exact: true }).click();
  const inspect = page.getByRole('dialog', { name: `Inspect ${returnNo}` });
  const outcomes = inspect.getByRole('combobox', { name: /Outcome/ });
  await chooseOption(outcomes.nth(0), 'Claim from company');
  await chooseOption(outcomes.nth(1), 'Resell');
  await inspect
    .getByRole('textbox', { name: /Shop credit/ })
    .nth(1)
    .fill('0');
  await inspect.getByRole('button', { name: 'Confirm inspection' }).click();

  await eventually(
    async () =>
      (await company(co.companyId).collection('marketReturns').doc(returnNo).get()).get('status'),
    (status) => status === 'inspected',
    'the return to be inspected',
  );

  // The 3 biscuits that were received go back on the warehouse shelf; the teas stay in the
  // returns area for the claim. The 1 missing biscuit stays in the returns area, unresold.
  await eventually(
    () => stockAt(co.companyId, `dist_${kdy}`, biscuitId),
    (qty) => qty === warehouseBiscuit + 3,
    'warehouse biscuits after the inspection',
  );
  expect(await stockAt(co.companyId, `dist_${kdy}`, teaId)).toBe(warehouseTea);
  expect(await stockAt(co.companyId, returns, teaId)).toBe(6);
  expect(await stockAt(co.companyId, returns, biscuitId)).toBe(1);

  // The shop is credited once, and the credit note is on its balance.
  await eventually(
    () => balanceOf(co.companyId, 'customers', shop),
    (balance) => balance === balanceBefore - 60000,
    'shop balance after the credit note',
  );
  const note = await company(co.companyId)
    .collection('balanceAdjustments')
    .doc(`mr_${returnNo}`)
    .get();
  expect(note.data()).toMatchObject({
    type: 'credit_note',
    amount: -60000,
    refType: 'marketReturn',
  });

  // Inspecting again changes nothing: not the stock, not the shop's balance.
  const token = await signIn(distributorLogin.email, distributorLogin.password);
  const again = await callCallable<{ alreadyDone: boolean }>(
    'inspectMarketReturn',
    {
      returnId: returnNo,
      lines: [
        { index: 0, outcome: 'claim', creditAmount: 60000 },
        { index: 1, outcome: 'resell', creditAmount: 0 },
      ],
    },
    token,
  );
  expect(again.alreadyDone).toBe(true);
  expect(await stockAt(co.companyId, `dist_${kdy}`, biscuitId)).toBe(warehouseBiscuit + 3);
  expect(await balanceOf(co.companyId, 'customers', shop)).toBe(balanceBefore - 60000);

  // Claim the teas: nothing moves, the return becomes claimed and the claim shows in the list.
  await page.getByRole('button', { name: 'Submit claim' }).click();
  await eventually(
    async () =>
      (await company(co.companyId).collection('marketReturns').doc(returnNo).get()).get('status'),
    (status) => status === 'claimed',
    'the return to be claimed',
  );
  expect(await stockAt(co.companyId, returns, teaId)).toBe(6);
  await page.goto('/market-returns');
  await page.getByRole('tab', { name: /Claims/ }).click();
  await expect(page.getByRole('link', { name: 'CL-000001' })).toBeVisible();
  await logout(page);
});

test('24. the cash book: a cash payment, an expense and a bank deposit set the closing cash; a cancelled payment comes back out', async ({
  page,
}) => {
  const kdy = distributorLogin.id;
  const distributorUid = await idWhere(co.companyId, 'users', 'role', 'distributor');
  const book = company(co.companyId).collection('cashbook');
  const sum = async () =>
    (await book.where('distributorId', '==', kdy).get()).docs.reduce(
      (total, d) => total + Number(d.get('amount')),
      0,
    );

  // The rep's cash reached the book when the closing was approved (step 19): 140,000 cents counted.
  // The rep's own payment (step 17) is not a second entry for the same cash.
  expect((await book.doc(`handover_in_${VEHICLE_ID}_${today()}`).get()).get('amount')).toBe(140000);
  expect((await book.doc('collection_pay-closing-1').get()).exists).toBe(false);
  const before = await sum();

  // The distributor's office takes Rs. 500.00 in cash, and a cheque, which is never cash.
  const payment = (extra: Record<string, unknown>) => ({
    type: 'customer',
    partyId: customerId,
    distributorId: kdy,
    receivedBy: distributorUid,
    createdBy: distributorUid,
    status: 'received',
    allocations: [],
    note: '',
    createdAt: FieldValue.serverTimestamp(),
    ...extra,
  });
  await company(co.companyId)
    .collection('payments')
    .doc('pay-office-cash')
    .set(payment({ amount: 50000, method: 'cash' }));
  await company(co.companyId)
    .collection('payments')
    .doc('pay-office-cheque')
    .set(
      payment({
        amount: 70000,
        method: 'cheque',
        chequeNo: '777001',
        chequeDate: today(),
        bank: 'BOC',
        postDated: false,
      }),
    );
  await eventually(
    () => book.doc('collection_pay-office-cash').get(),
    (snap) => snap.exists,
    'the cash collection entry',
  );
  expect((await book.doc('collection_pay-office-cheque').get()).exists).toBe(false);

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.getByRole('link', { name: 'Cash book' }).click();
  await expect(page.getByRole('heading', { name: 'Cash book' })).toBeVisible();

  // An expense of Rs. 200.00 through the drawer.
  await page.getByRole('button', { name: 'Add expense' }).click();
  const drawer = page.getByRole('dialog', { name: 'Add expense' });
  await drawer.getByRole('textbox', { name: /Amount/ }).fill('200');
  await drawer.getByRole('textbox', { name: /Note/ }).fill('Fuel for the van');
  await drawer.getByRole('button', { name: 'Save expense' }).click();
  await expect(drawer).toHaveCount(0);

  // Rs. 1,000.00 taken to the bank.
  await page.getByRole('button', { name: 'Bank deposit' }).click();
  const deposit = page.getByRole('dialog', { name: 'Bank deposit' });
  await deposit.getByRole('textbox', { name: /Amount/ }).fill('1000');
  await deposit.getByRole('textbox', { name: /^Bank/ }).fill('Sampath');
  await deposit.getByRole('button', { name: 'Record deposit' }).click();
  await expect(deposit).toHaveCount(0);

  await eventually(
    sum,
    (total) => total === before + 50000 - 20000 - 100000,
    'the book after the expense and the deposit',
  );
  expect((await book.doc('collection_pay-office-cash').get()).get('amount')).toBe(50000);
  const expenseEntry = await eventually(
    async () => (await book.where('kind', '==', 'expense').get()).docs[0],
    (doc) => doc !== undefined,
    'the expense entry',
  );
  expect(expenseEntry?.get('amount')).toBe(-20000);

  // Closing cash on screen: opening (earlier days) + 1,400.00 + 500.00 - 200.00 - 1,000.00.
  const closing = (await sum()) / 100;
  await expect(
    page.getByText(`Rs. ${closing.toLocaleString('en-US', { minimumFractionDigits: 2 })}`).first(),
  ).toBeVisible();

  // Counting the cash 10.00 short records the difference without blocking.
  await page.getByRole('button', { name: 'Close the day' }).click();
  const close = page.getByRole('dialog', { name: /^Close / });
  await close.getByRole('textbox', { name: /Cash counted/ }).fill(String(closing - 10));
  await close.getByRole('button', { name: 'Save count' }).click();
  const closeDoc = await eventually(
    () => company(co.companyId).collection('dayCashCloses').doc(`${kdy}_${today()}`).get(),
    (snap) => snap.exists,
    'the day count',
  );
  expect(closeDoc.get('difference')).toBe(-1000);
  expect(closeDoc.get('closing')).toBe(await sum());

  // Cancelling the cash payment puts its collection back out, once.
  const token = await signIn(distributorLogin.email, distributorLogin.password);
  await callCallable(
    'setPaymentStatus',
    { paymentId: 'pay-office-cash', status: 'cancelled', reason: 'Entered by mistake' },
    token,
  );
  await eventually(
    () => book.doc('adjustment_pay-office-cash').get(),
    (snap) => snap.exists,
    'the reversing entry',
  );
  expect((await book.doc('adjustment_pay-office-cash').get()).get('amount')).toBe(-50000);
  expect(await sum()).toBe(before - 20000 - 100000);
  await logout(page);
});

test('25. the distributor home shows every card, and the month figures and target progress match a hand sum', async ({
  page,
}) => {
  const month = today().slice(0, 7);
  const invoices = await company(co.companyId)
    .collection('invoices')
    .where('distributorId', '==', distributorLogin.id)
    .get();
  // The hand sum: every sale invoice of the distributor this month, in cents.
  const sales = invoices.docs.filter(
    (doc) => doc.get('type') === 'sale' && String(doc.get('date')).startsWith(month),
  );
  const totalOf = (docs: typeof sales) =>
    docs.reduce((sum, doc) => sum + Number(doc.get('total')), 0);
  const sold = totalOf(sales);
  // The rep's own bills: the distributor also has bills no rep made.
  const repSold = totalOf(sales.filter((doc) => doc.get('repId') === repUid));
  expect(repSold).toBeGreaterThan(0);

  // Half of the target is reached: the bar must show 50 percent.
  await company(co.companyId)
    .collection('targets')
    .doc(`${repUid}_${month}`)
    .set({
      distributorId: distributorLogin.id,
      repId: repUid,
      month,
      salesTarget: repSold * 2,
      collectionTarget: 0,
      note: '',
      createdBy: distributorLogin.id,
      createdAt: FieldValue.serverTimestamp(),
    });

  await login(page, distributorLogin.email, distributorLogin.password);
  const cards: [string, string][] = [
    ['Today', '/reports/monthly-sales'],
    ['Month to date against target', '/team?tab=targets'],
    ['Stock value', '/stock'],
    ['Loading board', '/loading'],
    ['Closings to approve', '/closings'],
    ['Cheques due', '/payments/cheques'],
    ['Broken promises', '/balances'],
    ['Returns and claims', '/market-returns'],
    ['Cash today', '/cashbook'],
  ];
  for (const [title] of cards) {
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  }
  for (const [, href] of cards) {
    await expect(page.locator(`main a[href="${href}"]`).first()).toBeVisible();
  }

  // The monthly report shows the hand-summed total.
  await page.goto('/reports/monthly-sales');
  const rupees = (sold / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  await expect(page.getByText(`Rs. ${rupees}`).first()).toBeVisible();

  // The rep's progress bar is sales divided by target: 50 percent.
  await page.goto('/reports/rep-performance');
  await expect(page.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', '50');
  await logout(page);
});

test('26. the company assigns a distributor target and the distributor reads it', async ({
  page,
}) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/targets');
  await page.getByRole('textbox', { name: 'Kandy Foods: Sales target' }).fill('250000');
  await page.getByRole('button', { name: 'Save targets' }).click();
  await expect(page.getByText('targets saved')).toBeVisible();
  await logout(page);

  await login(page, distributorLogin.email, distributorLogin.password);
  await page.goto('/team?tab=targets');
  await expect(page.getByText('The company sets these targets.')).toBeVisible();
  await expect(page.getByText('Rs. 250,000.00')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save targets' })).toHaveCount(0);
  await logout(page);
});
