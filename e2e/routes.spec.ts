/**
 * The daily route plan: shops are put on a route, and the day shows which of them
 * the rep reached.
 */
import { expect, test } from '@playwright/test';
import { callCallable, company, createCompanyAsPlatformAdmin, signIn } from './emulators';
import { login } from './ui';

test('a route is planned and its day is followed', async ({ page }) => {
  const co = await createCompanyAsPlatformAdmin({
    name: 'Route Traders',
    mode: 'direct',
    invoicePrefix: 'RO',
    ownerEmail: `route.${Date.now()}@example.com`,
    ownerName: 'Owner',
  });
  const root = company(co.companyId);
  const owner = await signIn(co.ownerEmail, co.temporaryPassword);
  await callCallable(
    'createUser',
    {
      role: 'rep',
      repCode: 'RTE',
      displayName: 'Nimal Perera',
      phone: '0771234567',
      distributorId: 'self',
      vehicleId: null,
      dailyCashLimit: 0,
    },
    owner,
  );
  const rep = (await root.collection('users').where('role', '==', 'rep').get()).docs[0]!.id;
  await root
    .collection('routes')
    .doc('town')
    .set({
      name: 'Kandy town',
      code: 'TOWN',
      distributorId: 'self',
      area: 'Kandy',
      repIds: [rep],
      visitDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      active: true,
    });
  const shops = ['City Stores', 'Hill Bakery', 'Lake Grocery'];
  for (const [index, name] of shops.entries()) {
    await root
      .collection('customers')
      .doc(`c${index}`)
      .set({
        code: `S${index}`,
        name,
        nameLower: name.toLowerCase(),
        address: `${index + 1} Temple Road, Kandy`,
        distributorId: 'self',
        routeId: '',
        latitude: 7.2906,
        longitude: 80.6337,
        active: true,
        balance: 0,
      });
  }

  await login(page, co.ownerEmail, co.temporaryPassword);
  await page.goto('/routes?tab=plan');
  // A new route is given its code; nobody types one.
  await page.getByRole('button', { name: 'New route' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: 'Name' }).fill('Lake side');
  await expect(form.getByRole('textbox', { name: 'Code' })).toHaveCount(0);
  await form.getByRole('checkbox', { name: 'Mon' }).check();
  await form.getByRole('button', { name: 'Create route' }).click();
  await expect(page.getByRole('cell', { name: 'R001' })).toBeVisible();
  await page
    .getByRole('row', { name: /Kandy town/ })
    .getByRole('button', { name: 'Shops', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add shops' }).click();
  for (const name of shops) await dialog.getByRole('checkbox', { name }).check();
  await dialog.getByRole('button', { name: 'Add 3 to route' }).click();
  await expect(dialog.getByRole('list', { name: 'Customers in visit order' })).toContainText(
    'Lake Grocery',
  );

  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  await root
    .collection('visits')
    .doc(`${rep}_${today}_c0`)
    .set({
      distributorId: 'self',
      repId: rep,
      customerId: 'c0',
      routeId: 'town',
      date: today,
      outcome: 'noSale',
      reason: 'has_stock',
      location: { lat: 7.2951, lng: 80.6337, accuracy: 10 },
    });

  await page.goto('/routes');
  await expect(page.getByText('1 of 3')).toBeVisible();
  await page.getByText('Nimal Perera').click();
  await expect(page.getByRole('dialog').getByText('Visited, no sale')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('To visit')).toHaveCount(2);
  await expect(page.getByRole('dialog').getByText('Still has stock')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/\d+ m from the shop/)).toBeVisible();
});
