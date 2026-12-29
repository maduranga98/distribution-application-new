import { FieldValue } from 'firebase-admin/firestore';
import { expect, test } from '@playwright/test';
import { toColomboDate } from '../src/lib/dates';
import { company, createCompanyAsPlatformAdmin } from './emulators';
import { login } from './ui';

test('an owner keeps the company accounts', async ({ page }) => {
  const co = await createCompanyAsPlatformAdmin({
    name: 'Ledger Traders',
    mode: 'principal',
    invoicePrefix: 'AC',
    ownerEmail: `accounts.${Date.now()}@example.com`,
    ownerName: 'Olivia Owner',
  });
  const root = company(co.companyId);
  const today = toColomboDate(new Date());
  await root.collection('distributors').doc('d1').set({
    code: 'D001',
    name: 'Kandy Traders',
    balance: 11_800_000,
    creditLimit: 10_000_000,
    active: true,
  });
  await root.collection('products').doc('p1').set({ code: 'P1', name: 'Soap', cost: 70_000 });
  await root
    .collection('invoices')
    .doc('DB-000001')
    .set({
      type: 'distributor_sale',
      billNo: 'DB-000001',
      distributorId: 'd1',
      status: 'issued',
      issueDate: today,
      dueDate: today,
      totals: { subtotal: 10_000_000, vat: 1_800_000, total: 11_800_000 },
      items: [{ productId: 'p1', qty: 100 }],
      createdAt: FieldValue.serverTimestamp(),
    });

  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/accounts?tab=cash');
  await page.getByRole('button', { name: 'Add account' }).click();
  const account = page.getByRole('dialog', { name: 'Add account' });
  await account.getByLabel('Account name').fill('BOC current');
  await account.getByLabel('Money in it now').fill('500000');
  await account.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Rs. 500,000.00')).toBeVisible();

  await page.getByRole('button', { name: 'Record money' }).click();
  const drawer = page.getByRole('dialog', { name: 'Record money' });
  await drawer.getByLabel('Category').selectOption({ label: 'Rent' });
  await drawer.getByLabel('Amount', { exact: false }).first().fill('45000');
  await drawer.getByLabel('Paid to').fill('Landlord');
  await drawer.getByLabel('Not paid yet (pay later)').check();
  await drawer.getByLabel('Due date').fill(today);
  await drawer.getByRole('button', { name: 'Save' }).click();

  await page.getByRole('tab', { name: 'Expenses' }).click();
  await expect(page.getByText('To pay', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = page.getByRole('dialog');
  await pay.getByLabel('From account').selectOption({ label: 'BOC current' });
  await pay.getByRole('button', { name: 'Mark as paid' }).click();
  await expect(page.getByText('Paid', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Summary' }).click();
  // Rs. 500,000 less the rent, and Rs. 100,000 sales less Rs. 70,000 cost and Rs. 45,000 rent.
  await expect(page.getByText('Rs. 455,000.00').first()).toBeVisible();
  await expect(page.getByText('-Rs. 15,000.00').first()).toBeVisible();
  await page.screenshot({ path: 'e2e/.results/accounts-summary.png', fullPage: true });

  await page.getByRole('tab', { name: 'Expenses' }).click();
  await page.getByRole('button', { name: 'Reverse' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reverse' }).click();
  await expect(page.getByText('Reversed', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Cash and bank' }).click();
  await expect(page.getByText('Rs. 500,000.00')).toBeVisible();
});
