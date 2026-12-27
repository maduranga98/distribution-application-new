/**
 * The rep field app against the real rules and functions: a rep signs in,
 * checks in, bills a shop for cash, sells on credit with the phone offline,
 * collects, and closes the day. The office's figures are read after each step.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  balanceOf,
  callCallable,
  company,
  createCompanyAsPlatformAdmin,
  eventually,
  signIn,
  stockAt,
  type CreatedCompany,
} from './emulators';

test.use({ baseURL: 'http://127.0.0.1:5175', viewport: { width: 390, height: 844 } });

let co: CreatedCompany;
let password = '';

test.beforeAll(async () => {
  co = await createCompanyAsPlatformAdmin({
    name: 'Rep Traders',
    mode: 'principal',
    invoicePrefix: 'RT',
    ownerEmail: `rep-owner.${Date.now()}@example.com`,
    ownerName: 'Owner',
  });
  const root = company(co.companyId);
  await root.collection('distributors').doc('d1').set({
    code: 'D1',
    name: 'Kandy Agency',
    active: true,
    balance: 0,
  });
  await root.collection('vehicles').doc('v1').set({
    registrationNo: 'WP CAB-1234',
    distributorId: 'd1',
    locationType: 'vehicle',
    locationId: 'v1',
    active: true,
  });
  await root.collection('products').doc('p1').set({
    code: 'TEA100',
    name: 'Tea 100g',
    baseUnit: 'pcs',
    packSize: 1,
    cost: 10000,
    companyPrice: 15000,
    distributorPrice: 20000,
    mrp: 25000,
    active: true,
  });
  await root.collection('customers').doc('c1').set({
    code: 'S1',
    name: 'City Stores',
    nameLower: 'city stores',
    distributorId: 'd1',
    active: true,
    balance: 0,
  });
  await root.collection('stockMovements').doc('open-v1').set({
    type: 'opening',
    productId: 'p1',
    qty: 50,
    fromLocation: null,
    toLocation: 'v1',
    refType: 'import',
    distributorId: 'd1',
    createdBy: 'system',
    createdAt: new Date(),
  });
  const owner = await signIn(co.ownerEmail, co.temporaryPassword);
  const rep = await callCallable<{ temporaryPassword: string }>(
    'createUser',
    {
      role: 'rep',
      repCode: 'ABC',
      displayName: 'Ruwan',
      phone: '0771234567',
      distributorId: 'd1',
      vehicleId: 'v1',
      dailyCashLimit: 0,
    },
    owner,
  );
  password = rep.temporaryPassword;
  await eventually(
    () => stockAt(co.companyId, 'v1', 'p1'),
    (qty) => qty === 50,
    'van stock',
  );
});

async function signInRep(page: Page) {
  await page.goto(`/?c=${co.companyId}`);
  await page.getByLabel('Rep code').fill('ABC');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Ruwan' })).toBeVisible();
  await expect(page.getByText('300 bill numbers ready')).toBeVisible();
}

async function billTwoPackets(page: Page, mode: 'Cash' | 'Credit') {
  await page.getByRole('link', { name: 'Shops' }).click();
  await page.getByRole('link', { name: /City Stores/ }).click();
  await page.getByRole('link', { name: 'New bill' }).click();
  await page.getByRole('button', { name: '+ Add products' }).click();
  await page.getByRole('button', { name: /Tea 100g/ }).click();
  await page.getByLabel('Quantity').fill('2');
  await page.getByRole('button', { name: mode, exact: true }).click();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('button', { name: 'Share or print' })).toBeVisible();
}

test('a rep works a day: check in, sell, sell offline, collect, close', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  await signInRep(page);
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByRole('button', { name: 'Check out' })).toBeVisible();

  await billTwoPackets(page, 'Cash');
  await eventually(
    () => stockAt(co.companyId, 'v1', 'p1'),
    (qty) => qty === 48,
    'stock after the cash sale',
  );
  const invoice = company(co.companyId).collection('invoices').doc('RT-ABC-000001');
  await eventually(
    async () => (await invoice.get()).get('paymentStatus') as unknown,
    (state) => state === 'paid',
    'the cash invoice to be paid',
  );
  expect(await balanceOf(co.companyId, 'customers', 'c1')).toBe(0);

  await context.setOffline(true);
  await expect(page.getByText('Offline. Your work is saved on this phone.')).toBeVisible();
  await billTwoPackets(page, 'Credit');
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText('Waiting')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Waiting')).toHaveCount(0, { timeout: 30_000 });
  await eventually(
    () => balanceOf(co.companyId, 'customers', 'c1'),
    (balance) => balance === 40_000,
    'the shop to owe the credit sale',
  );

  await page.getByRole('link', { name: 'Shops' }).click();
  await expect(page.getByRole('heading', { name: 'Shops' })).toBeVisible();
  await page.getByRole('link', { name: /City Stores/ }).click();
  await page.getByRole('link', { name: 'Collect payment' }).click();
  await page.getByLabel('Amount (Rs.)').fill('150');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await eventually(
    () => balanceOf(co.companyId, 'customers', 'c1'),
    (balance) => balance === 25_000,
    'the collection to lower the balance',
  );

  await page.getByRole('link', { name: 'Day end' }).click();
  await page.getByLabel('Tea 100g').fill('46');
  await page.getByLabel('Cash (Rs.)').fill('550');
  await page.getByLabel('Cheque total (Rs.)').fill('0');
  await page.getByLabel('Number of cheques').fill('0');
  await page.getByRole('button', { name: 'Submit day' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Submitted. Waiting for your distributor.')).toBeVisible();

  const closings = await eventually(
    async () => (await company(co.companyId).collection('dayClosings').get()).docs,
    (docs) => docs[0]?.get('expected') !== undefined,
    'the expected figures',
  );
  // Rs. 400 cash sale plus Rs. 150 collected; nothing short.
  expect(closings[0]?.get('expected')).toMatchObject({ cash: 55_000 });
  expect(closings[0]?.get('differences')).toMatchObject({ cash: 0, stock: [] });
});
