import { formatCents } from '../billing/notice';

/**
 * The credit.reminder SMS: a note to a shop about what it owes. Mirrors
 * src/lib/creditReminder.ts in the dashboard so the preview and the stored
 * message agree. Placeholders are {customerName}, {distributorName} and
 * {amount}; anything else is left as written.
 */

export const CREDIT_REMINDER_PLACEHOLDERS = ['customerName', 'distributorName', 'amount'] as const;
export type CreditReminderValues = Record<(typeof CREDIT_REMINDER_PLACEHOLDERS)[number], string>;

export const DEFAULT_CREDIT_REMINDER_TEMPLATE =
  'Dear {customerName}, your balance with {distributorName} is {amount}. Please arrange payment. Thank you.';

const PATTERN = /\{([^{}]*)\}/g;

function isPlaceholder(name: string): name is keyof CreditReminderValues {
  return (CREDIT_REMINDER_PLACEHOLDERS as readonly string[]).includes(name);
}

export function renderCreditReminder(
  template: string,
  facts: { customerName: string; distributorName: string; balance: number },
): { template: string; text: string } {
  const used = template.trim() === '' ? DEFAULT_CREDIT_REMINDER_TEMPLATE : template.trim();
  const values: CreditReminderValues = {
    customerName: facts.customerName,
    distributorName: facts.distributorName,
    amount: formatCents(facts.balance),
  };
  return {
    template: used,
    text: used.replace(PATTERN, (match, name: string) =>
      isPlaceholder(name) ? values[name] : match,
    ),
  };
}
