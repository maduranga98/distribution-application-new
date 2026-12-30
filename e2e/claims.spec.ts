import { expect, test } from '@playwright/test';
import { balanceOf, company, createCompanyAsPlatformAdmin, eventually, stockAt } from './emulators';
import { login } from './ui';

test("an owner approves part of a distributor's claim and a credit note follows", async ({
  page,
}) => {
  const co = await createCompanyAsPlatformAdmin({
    name: 'Claim Traders',
    mode: 'principal',
    invoicePrefix: 'CT',
    ownerEmail: `claims.${Date.now()}@example.com`,
    ownerName: 'Olivia Owner',
  });
  const root = company(co.companyId);
  await root.collection('distributors').doc('d1').set({
    code: 'D1',
    name: 'Kandy Agencies',
    tradeDiscountPercent: 10,
    balance: 1_000_000,
    active: true,
  });
  await root.collection('products').doc('p1').set({
    code: 'TEA',
    name: 'Tea 100g',
    unit: 'piece',
    packSize: 1,
    cost: 7_000,
    companyPrice: 10_000,
    vatApplicable: true,
    active: true,
  });
  await root.collection('stockBalances').doc('ret_d1_p1').set({
    productId: 'p1',
    location: 'ret_d1',
    locationType: 'returns',
    locationId: 'd1',
    distributorId: 'd1',
    qty: 10,
  });
  const line = { returnId: 'r1', productId: 'p1', qty: 10, reason: 'expired', batchNo: 'B1' };
  await root
    .collection('marketClaims')
    .doc('clm_1')
    .set({
      claimNo: 'CL-000001',
      distributorId: 'd1',
      returnIds: ['r1'],
      lines: [{ ...line, unitCost: 7_000, claimValue: 70_000 }],
      totalValue: 70_000,
      status: 'submitted',
      note: '',
      submittedAt: new Date(),
    });
  await root
    .collection('marketReturns')
    .doc('r1')
    .set({ returnNo: 'r1', distributorId: 'd1', date: '2026-12-10', status: 'claimed', lines: [] });

  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/market-returns');
  await expect(page.getByRole('cell', { name: 'Kandy Agencies' })).toBeVisible();
  await page.getByRole('link', { name: 'CL-000001' }).click();
  await page.getByRole('button', { name: 'Decide claim' }).click();
  const dialog = page.getByRole('dialog', { name: 'Decide claim CL-000001' });
  await dialog.getByLabel('Approved quantity').fill('6');
  await dialog.getByLabel('Note to the distributor').fill('Four were still in date');
  await page.screenshot({ path: 'e2e/.results/claim-decide.png' });
  await dialog.getByRole('button', { name: 'Confirm decision' }).click();

  await expect(page.getByText('Partly approved')).toBeVisible();
  await expect(page.getByText('CN-000001', { exact: true })).toBeVisible();
  // 6 x 100.00, less 10%, plus 18% VAT = 637.20 off what the distributor owes.
  await eventually(
    () => balanceOf(co.companyId, 'distributors', 'd1'),
    (balance) => balance === 1_000_000 - 63_720,
    'the credit note on the balance',
  );
  expect(await stockAt(co.companyId, 'ret_d1', 'p1')).toBe(4);
  await page.screenshot({ path: 'e2e/.results/claim-decided.png', fullPage: true });
});
