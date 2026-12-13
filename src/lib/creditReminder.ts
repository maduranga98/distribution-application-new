/**
 * The credit.reminder SMS: what a shop is told about its balance, and what a
 * batch of them costs. Mirrors functions/src/sms/creditReminder.ts so the
 * preview in the dashboard and the stored message agree. Money is integer LKR
 * cents; the cost is parts times the company's cost per part.
 */

import { formatLkr } from './money';
import { smsStats } from './sms';

export const CREDIT_REMINDER_PLACEHOLDERS = ['customerName', 'distributorName', 'amount'] as const;
export type CreditReminderPlaceholder = (typeof CREDIT_REMINDER_PLACEHOLDERS)[number];

const PATTERN = /\{([^{}]*)\}/g;

function isPlaceholder(name: string): name is CreditReminderPlaceholder {
  return (CREDIT_REMINDER_PLACEHOLDERS as readonly string[]).includes(name);
}

/** Names used in `{braces}` that the credit.reminder template does not support. */
export function findUnknownCreditPlaceholders(template: string): string[] {
  const unknown = new Set<string>();
  for (const match of template.matchAll(PATTERN)) {
    const name = match[1] ?? '';
    if (!isPlaceholder(name)) unknown.add(name);
  }
  return [...unknown];
}

export const DEFAULT_CREDIT_REMINDER =
  'Dear {customerName}, your balance with {distributorName} is {amount}. Please arrange payment. Thank you.';

/** The message to one shop. An empty template falls back to the default. */
export function renderCreditReminder(
  template: string,
  facts: { customerName: string; distributorName: string; balance: number },
): string {
  const used = template.trim() === '' ? DEFAULT_CREDIT_REMINDER : template.trim();
  const values: Record<CreditReminderPlaceholder, string> = {
    customerName: facts.customerName,
    distributorName: facts.distributorName,
    amount: formatLkr(facts.balance),
  };
  return used.replace(PATTERN, (match, name: string) =>
    isPlaceholder(name) ? values[name] : match,
  );
}

export type ReminderShop = {
  id: string;
  name: string;
  distributorName: string;
  balance: number;
  /** Whether the shop has a number the SMS provider can use. */
  hasNumber: boolean;
};

export type ReminderPreviewRow = {
  id: string;
  name: string;
  text: string;
  parts: number;
  /** Cents. */
  cost: number;
};

export type ReminderPreview = {
  rows: ReminderPreviewRow[];
  /** Shops that will not be texted, with the reason. */
  skipped: { id: string; name: string; reason: 'no_balance' | 'no_number' }[];
  messages: number;
  parts: number;
  /** Total cost in cents at `costPerPart` (the Dialog rate set in Settings). */
  cost: number;
};

/** What sending would do: one message per shop that owes money and has a number, and what it costs. */
export function previewReminders(
  template: string,
  shops: readonly ReminderShop[],
  costPerPart: number,
): ReminderPreview {
  const rows: ReminderPreviewRow[] = [];
  const skipped: ReminderPreview['skipped'] = [];
  for (const shop of shops) {
    if (shop.balance <= 0) {
      skipped.push({ id: shop.id, name: shop.name, reason: 'no_balance' });
      continue;
    }
    if (!shop.hasNumber) {
      skipped.push({ id: shop.id, name: shop.name, reason: 'no_number' });
      continue;
    }
    const text = renderCreditReminder(template, {
      customerName: shop.name,
      distributorName: shop.distributorName,
      balance: shop.balance,
    });
    const parts = smsStats(text).parts;
    rows.push({ id: shop.id, name: shop.name, text, parts, cost: parts * costPerPart });
  }
  return {
    rows,
    skipped,
    messages: rows.length,
    parts: rows.reduce((sum, row) => sum + row.parts, 0),
    cost: rows.reduce((sum, row) => sum + row.cost, 0),
  };
}
