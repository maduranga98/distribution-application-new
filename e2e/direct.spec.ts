import { expect, test } from '@playwright/test';
import {
  company,
  createCompanyAsPlatformAdmin,
  eventually,
  idWhere,
  stockAt,
  type CreatedCompany,
} from './emulators';
import { PROD_HEAD, chooseOption, login, workbook } from './ui';

test.describe.configure({ mode: 'serial' });

let co: CreatedCompany;

test('1. a direct-mode company hides orders, bills and dispatch', async ({ page }) => {
  co = await createCompanyAsPlatformAdmin({
    name: 'Solo Traders',
    mode: 'direct',
    invoicePrefix: 'ST',
    ownerEmail: `solo.${Date.now()}@example.com`,
    ownerName: 'Sunil Solo',
  });
  const doc = await company(co.companyId).get();
  expect(doc.get('mode')).toBe('direct');
  const self = await company(co.companyId).collection('distributors').doc('self').get();
  expect(self.exists).toBe(true);

  await login(page, co.ownerEmail, co.temporaryPassword);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Stock' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'GRN' })).toBeVisible();
  for (const hidden of ['Orders', 'Bills', 'Distributors']) {
    await expect(nav.getByRole('link', { name: hidden, exact: true }), hidden).toHaveCount(0);
  }

  // The pages themselves refuse to open, whatever the URL.
  for (const path of ['/orders', '/orders/new', '/bills', '/distributors']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Not available' }), path).toBeVisible();
  }
});

test('2. a self GRN is approved on the spot and lands in stock', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);

  await page.goto('/products/import');
  await page
    .locator('input[type="file"]')
    .setInputFiles(
      workbook([PROD_HEAD, ['COF50', 'Coffee 50g', 'Beverages', 'pcs', 150, 200, 200, 250, 'yes']]),
    );
  await page.getByRole('button', { name: /Import 1 products?/ }).click();
  await expect(page.getByText(/Imported: 1 created/).first()).toBeVisible();

  await page.goto('/stock/opening-import');
  await page.locator('input[type="file"]').setInputFiles(
    workbook([
      ['Store code', 'Product code', 'Qty'],
      ['MAIN', 'COF50', 100],
    ]),
  );
  await page.getByRole('button', { name: 'Post 1 opening movement' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Post 1 opening movement' })
    .click();
  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const coffeeId = await idWhere(co.companyId, 'products', 'code', 'COF50');
  await eventually(
    () => stockAt(co.companyId, `store_${storeId}`, coffeeId),
    (qty) => qty === 100,
    'opening stock of coffee',
  );

  await page.goto('/grn/new');
  await chooseOption(page.getByRole('combobox', { name: 'From store' }), 'Main store');
  await chooseOption(page.getByRole('combobox').last(), 'Coffee 50g');
  await page.getByRole('textbox', { name: 'Quantity' }).fill('40');
  await page.getByRole('button', { name: 'Save and send' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Send' }).click();
  await expect(page).not.toHaveURL(/\/grn\/new$/);

  const grns = await eventually(
    () => company(co.companyId).collection('grns').get(),
    (snap) => snap.size === 1,
    'the self GRN',
  );
  const grn = grns.docs[0];
  expect(grn?.get('distributorId')).toBe('self');
  expect(grn?.get('status')).toBe('approved');
  expect(grn?.get('autoApproved')).toBe(true);

  await eventually(
    () => stockAt(co.companyId, 'dist_self', coffeeId),
    (qty) => qty === 40,
    'own stock after the self GRN',
  );
  expect(await stockAt(co.companyId, `store_${storeId}`, coffeeId)).toBe(60);
  // No order, bill or SMS was created along the way.
  for (const name of ['orders', 'invoices', 'smsLog']) {
    expect((await company(co.companyId).collection(name).get()).size, name).toBe(0);
  }
});

test('3. stock that arrives is added from the product page', async ({ page }) => {
  await login(page, co.ownerEmail, co.temporaryPassword);
  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  const coffeeId = await idWhere(co.companyId, 'products', 'code', 'COF50');

  await page.goto(`/products/${coffeeId}`);
  await page.getByRole('link', { name: 'Add stock' }).click();
  // The product is already on the list, and direct mode receives into own stock.
  await page.getByRole('textbox', { name: 'Quantity' }).fill('25');
  await page.getByRole('button', { name: 'Add stock' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Add stock' }).click();

  await eventually(
    () => stockAt(co.companyId, 'dist_self', coffeeId),
    (qty) => qty === 65,
    'own stock after adding',
  );
  expect(await stockAt(co.companyId, `store_${storeId}`, coffeeId)).toBe(60);
});
