import { expect, type Locator, type Page } from '@playwright/test';

/** Signs in through the login form and waits for the app to leave /login. */
export async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function logout(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // Clears Firebase's persisted session (IndexedDB) so the next login starts clean.
    const dbs = await indexedDB.databases();
    await Promise.all(
      dbs.map((db) =>
        db.name
          ? new Promise((done) => {
              const r = indexedDB.deleteDatabase(db.name as string);
              r.onsuccess = r.onerror = r.onblocked = () => done(null);
            })
          : null,
      ),
    );
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.context().clearCookies();
}

import * as XLSX from 'xlsx';

/** An .xlsx file in memory, the first row being the headings. */
export function workbook(rows: (string | number)[][]): {
  name: string;
  mimeType: string;
  buffer: Buffer;
} {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return {
    name: 'import.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  };
}

/** Uploads a spreadsheet on an import page and presses the commit button. */
export async function importWorkbook(
  page: Page,
  rows: (string | number)[][],
  commit: RegExp,
  done: RegExp,
): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(workbook(rows));
  await page.getByRole('button', { name: commit }).click();
  await expect(page.getByText(done).first()).toBeVisible();
}

export type NewUser = {
  role: 'Manager' | 'Store' | 'Distributor' | 'Rep';
  name: string;
  /** Email for everyone but a rep; the rep code for a rep. */
  login: string;
  distributor?: string;
  phone?: string;
};

/**
 * Creates a user and returns the temporary password shown once. Company staff
 * use the separate pages.
 */
export async function createUserOnTeamPage(page: Page, user: NewUser): Promise<string> {
  const path = {
    Manager: '/company-team',
    Store: '/company-team',
    Distributor: '/distributors?tab=logins',
    Rep: '/reps',
  }[user.role];
  await page.goto(path);
  // An empty list offers the button a second time.
  await page
    .getByRole('button', { name: /New user/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New user' });
  await dialog.getByRole('combobox', { name: 'Role' }).selectOption({ label: user.role });
  await dialog.getByRole('textbox', { name: 'Full name' }).fill(user.name);
  const loginField = user.role === 'Rep' ? 'Rep code' : /Username or email/;
  await dialog.getByRole('textbox', { name: loginField }).fill(user.login);
  if (user.phone) await dialog.getByRole('textbox', { name: 'Phone' }).fill(user.phone);
  if (user.distributor) {
    await dialog
      .getByRole('combobox', { name: 'Distributor' })
      .selectOption({ label: user.distributor });
  }
  await dialog.getByRole('button', { name: 'Create user' }).click();
  const password = page.getByLabel('Temporary password');
  await expect(password).toBeVisible();
  const text = (await password.textContent())?.trim() ?? '';
  expect(text.length).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Done' }).click();
  return text;
}

/** Chooses the option of a select whose text contains `text` (labels may carry a code prefix). */
export async function chooseOption(select: Locator, text: string): Promise<void> {
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value');
  if (value === null) throw new Error(`No option containing "${text}"`);
  await select.selectOption(value);
}

export const DIST_HEAD = [
  'Code',
  'Name',
  'Owner name',
  'Phone',
  'SMS number',
  'Credit limit (LKR)',
  'Trade discount (%)',
  'Payment terms (days)',
];

export const PROD_HEAD = [
  'Code',
  'Name',
  'Category',
  'Base unit',
  'Cost (LKR)',
  'Company price (LKR)',
  'Distributor price (LKR)',
  'MRP (LKR)',
  'VAT applicable',
];
