import { expect, test } from '@playwright/test';
import { company, createCompanyAsPlatformAdmin, eventually, idWhere, stockAt } from './emulators';
import { PROD_HEAD, login, workbook } from './ui';

test('raw materials become finished stock through a recipe', async ({ page }) => {
  const co = await createCompanyAsPlatformAdmin({
    name: 'Maker Foods',
    mode: 'principal',
    invoicePrefix: 'MF',
    ownerEmail: `maker.${Date.now()}@example.com`,
    ownerName: 'Mala Maker',
  });
  await login(page, co.ownerEmail, co.temporaryPassword);

  await page.goto('/products/import');
  await page
    .locator('input[type="file"]')
    .setInputFiles(
      workbook([PROD_HEAD, ['SYR1', 'Syrup 1L', 'Drinks', 'pcs', 150, 400, 400, 500, 'yes']]),
    );
  await page.getByRole('button', { name: /Import 1 products?/ }).click();
  await expect(page.getByText(/Imported: 1 created/).first()).toBeVisible();

  await page.goto('/materials');
  await page.getByRole('button', { name: 'New material' }).first().click();
  const materialForm = page.getByRole('dialog');
  await materialForm.getByLabel('Name').fill('Sugar');
  await materialForm.getByLabel('Code').fill('SUG');
  await materialForm.getByLabel('Cost per unit').fill('300');
  await materialForm.getByRole('button', { name: 'Save' }).click();
  await expect(materialForm).toBeHidden();

  await page.getByRole('button', { name: 'Record stock' }).click();
  const move = page.getByRole('dialog');
  await move.getByLabel('Material').selectOption({ label: 'SUG · Sugar' });
  await move.getByLabel('Quantity (kg)').fill('10');
  await move.getByRole('button', { name: 'Save' }).click();
  await expect(move).toBeHidden();
  await expect(page.getByRole('cell', { name: '10 kg' })).toBeVisible();

  const productId = await idWhere(co.companyId, 'products', 'code', 'SYR1');
  await page.goto(`/production?recipe=${productId}`);
  const recipe = page.getByRole('dialog');
  await recipe.getByLabel('One batch makes (pcs)').fill('10');
  await recipe.getByRole('combobox', { name: 'Add a material' }).selectOption({
    label: 'SUG · Sugar',
  });
  await recipe.getByLabel('Sugar (kg)').fill('2.5');
  await recipe.getByRole('button', { name: 'Save recipe' }).click();
  await expect(recipe).toBeHidden();

  await page.getByRole('button', { name: 'Record production' }).click();
  const make = page.getByRole('dialog');
  await make.getByLabel('Product made').selectOption({ label: 'SYR1 · Syrup 1L' });
  await make.getByLabel(/Quantity made/).fill('20');
  await expect(make.getByText('5 kg of 10 kg')).toBeVisible();
  await make.getByRole('button', { name: 'Record' }).click();
  await expect(make).toBeHidden();

  const storeId = await idWhere(co.companyId, 'stores', 'code', 'MAIN');
  await eventually(
    () => stockAt(co.companyId, `store_${storeId}`, productId),
    (qty) => qty === 20,
    'the made product in company stock',
  );
  const sugarId = await idWhere(co.companyId, 'rawMaterials', 'code', 'SUG');
  const left = await company(co.companyId)
    .collection('materialBalances')
    .doc(`${storeId}_${sugarId}`)
    .get();
  expect(left.get('qty')).toBe(5000);

  // The company tab lists what was just made.
  await page.goto('/stock');
  await expect(page.getByRole('tab', { name: 'Company stock' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /SYR1/ })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/company-stock.png` });
});
