import { expect, test } from '@playwright/test';
import { company, createCompanyAsPlatformAdmin } from './emulators';
import { login } from './ui';

test('an owner buys from a supplier, receives the goods and pays the bill', async ({ page }) => {
  const co = await createCompanyAsPlatformAdmin({
    name: 'Buying Traders',
    mode: 'principal',
    invoicePrefix: 'BT',
    ownerEmail: `buying.${Date.now()}@example.com`,
    ownerName: 'Olivia Owner',
  });
  const root = company(co.companyId);
  await root.collection('stores').doc('s1').set({ name: 'Main store', code: 'S1', active: true });
  await root
    .collection('rawMaterials')
    .doc('m1')
    .set({ code: 'SUG', name: 'Sugar', unit: 'kg', cost: 20_000, reorderLevel: 0, active: true });
  await root.collection('companyAccounts').doc('boc').set({
    name: 'BOC current',
    type: 'bank',
    openingBalance: 50_000_000,
    openingDate: '2026-01-01',
    active: true,
  });

  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/purchasing?tab=suppliers');
  await page.getByRole('button', { name: 'New supplier' }).click();
  const supplier = page.getByRole('dialog', { name: 'New supplier' });
  await supplier.getByLabel('Name').fill('Lanka Sugar');
  await supplier.getByRole('button', { name: 'Save supplier' }).click();
  await expect(page.getByRole('cell', { name: 'Lanka Sugar' })).toBeVisible();

  await page.getByRole('link', { name: 'New purchase order' }).click();
  await page.getByRole('combobox', { name: 'Supplier' }).selectOption({ label: 'Lanka Sugar' });
  await page.getByLabel('Add a raw material').selectOption({ label: 'SUG · Sugar' });
  await page.getByLabel('Quantity (kg)').fill('100');
  await page.screenshot({ path: 'e2e/.results/purchase-order-form.png', fullPage: true });
  await page.getByRole('button', { name: 'Save order' }).click();

  await expect(page.getByRole('heading', { name: 'PO-000001' })).toBeVisible();
  await page.getByRole('button', { name: 'Receive goods' }).click();
  const receive = page.getByRole('dialog', { name: 'Receive goods' });
  await receive.getByLabel('Quantity (kg)').fill('60');
  await receive.getByLabel('Supplier invoice number').fill('INV-77');
  await receive.getByRole('button', { name: 'Receive into stock' }).click();
  await expect(page.getByText('Partly received')).toBeVisible();
  await expect(page.getByText('PR-000001')).toBeVisible();
  await page.screenshot({ path: 'e2e/.results/purchase-order.png', fullPage: true });

  await page.goto('/materials');
  await expect(page.getByRole('cell', { name: '60 kg' })).toBeVisible();

  // The bill shows in Accounts, once, and is paid from there or from Purchasing.
  await page.goto('/accounts?tab=expenses');
  await expect(page.getByRole('cell', { name: 'Rs. 12,000.00' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Purchasing' }).last()).toBeVisible();

  await page.goto('/purchasing?tab=bills');
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = page.getByRole('dialog');
  await pay.getByLabel('From account').selectOption({ label: 'BOC current' });
  await pay.getByRole('button', { name: 'Mark as paid' }).click();
  await expect(page.getByRole('cell', { name: 'Paid', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.screenshot({ path: 'e2e/.results/purchasing-received.png' });
  await page.setViewportSize({ width: 900, height: 700 });
  await page.screenshot({ path: 'e2e/.results/purchasing-narrow.png' });
});
