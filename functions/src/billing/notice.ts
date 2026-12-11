/** The text of a bill notice (email and SMS), as plain functions so it can be tested. */

/** Integer cents as "Rs. 1,234.56" with no float involved. */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = String(abs % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}Rs. ${whole}.${fraction}`;
}

export type NoticeFacts = {
  billNo: string;
  orderNo: string;
  companyName: string;
  distributorName: string;
  total: number;
  issueDate: string;
  dueDate: string;
};

export function noticeEmail(facts: NoticeFacts): { subject: string; text: string } {
  const lines = [
    `Dear ${facts.distributorName},`,
    '',
    `${facts.companyName} has issued bill ${facts.billNo}.`,
    '',
    `Bill: ${facts.billNo}`,
    facts.orderNo ? `Order: ${facts.orderNo}` : '',
    `Date: ${facts.issueDate}`,
    `Total: ${formatCents(facts.total)}`,
    `Due: ${facts.dueDate}`,
  ].filter((line, index, all) => line !== '' || all[index - 1] !== '');
  return { subject: `Bill ${facts.billNo} from ${facts.companyName}`, text: lines.join('\n') };
}

export function noticeSms(facts: NoticeFacts): string {
  return `Bill ${facts.billNo}: ${formatCents(facts.total)}, due ${facts.dueDate}. ${facts.companyName}`;
}
