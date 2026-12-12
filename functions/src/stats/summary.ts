import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { adminDb } from '../admin';
import { intOr, textOf } from '../billing/plan';
import { colomboToday } from '../orders/billing';
import { previousDay, statsDocId } from './model';

/**
 * The optional daily email to the company owners with yesterday's totals.
 * A company turns it on in Settings (settings.dailySummaryEmail). The message
 * is a document in the `mail` collection, which the Firebase "Trigger Email
 * from Firestore" extension sends (see the README). The document id holds the
 * company and the date, so running the job twice never sends a second email.
 */

/** Cents as "Rs. 1,234.56". */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}Rs. ${whole}.${String(abs % 100).padStart(2, '0')}`;
}

export type SummaryInput = {
  companyName: string;
  date: string;
  mode: 'principal' | 'direct';
  /** The company dailyStats document of the day, or undefined when nothing happened. */
  stats: Record<string, unknown> | undefined;
  /** The company statsTotals document, or undefined. */
  totals: Record<string, unknown> | undefined;
};

export type SummaryEmail = { subject: string; text: string; html: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The subject, plain text and HTML of one summary. Pure, so it is unit tested. */
export function buildSummaryEmail(input: SummaryInput): SummaryEmail {
  const stats = input.stats ?? {};
  const totals = input.totals ?? {};
  const n = (key: string): number => intOr(stats[key], 0);
  const sales = n('sales');
  const returns = n('returns');

  const rows: [string, string][] = [
    ['Sales', `${formatCents(sales)} (${n('salesCount')} bills)`],
    ['Returns', `${formatCents(returns)} (${n('returnsCount')})`],
    ['Net sales', formatCents(sales - returns)],
    ['Cash sales', formatCents(n('cashSales'))],
    ['Credit sales', formatCents(n('creditSales'))],
    [
      'Collections',
      `${formatCents(n('collections'))} (cash ${formatCents(n('collectionsCash'))}, cheque ${formatCents(
        n('collectionsCheque'),
      )}, bank ${formatCents(n('collectionsBank'))})`,
    ],
    ['Reps present', String(n('attendance'))],
    ['Shops owe', formatCents(intOr(totals.shopReceivable, 0))],
  ];
  if (input.mode === 'principal') {
    rows.splice(
      6,
      0,
      ['Billed to distributors', `${formatCents(n('billed'))} (${n('billedCount')} bills)`],
      ['Paid by distributors', formatCents(n('distributorPayments'))],
    );
    rows.push(['Distributors owe', formatCents(intOr(totals.distributorReceivable, 0))]);
  }

  const heading = `${input.companyName}: summary for ${input.date}`;
  const text = [heading, '', ...rows.map(([label, value]) => `${label}: ${value}`)].join('\n');
  const html = [
    `<h2>${escapeHtml(heading)}</h2>`,
    '<table cellpadding="6" style="border-collapse:collapse">',
    ...rows.map(
      ([label, value]) =>
        `<tr><td style="color:#6b7280">${escapeHtml(label)}</td><td><strong>${escapeHtml(value)}</strong></td></tr>`,
    ),
    '</table>',
  ].join('');
  return { subject: heading, text, html };
}

const ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === ALREADY_EXISTS
  );
}

export type SummaryOutcome = 'queued' | 'duplicate' | 'no_recipient';

/** Queues the summary email of one company for `date`. */
export async function queueDailySummary(
  db: Firestore,
  companyId: string,
  date: string,
): Promise<SummaryOutcome> {
  const company = db.doc(`companies/${companyId}`);
  const [companySnap, statsSnap, totalsSnap, owners] = await Promise.all([
    company.get(),
    company.collection('dailyStats').doc(statsDocId(date, 'company')).get(),
    company.collection('statsTotals').doc('company').get(),
    company.collection('users').where('role', '==', 'owner').get(),
  ]);
  const to = owners.docs
    .filter((doc) => doc.get('active') !== false)
    .map((doc) => textOf(doc.get('email')))
    .filter((address) => address !== '' && !address.endsWith('.local'));
  if (to.length === 0) return 'no_recipient';

  const email = buildSummaryEmail({
    companyName: textOf(companySnap.get('name')) || 'Distribution',
    date,
    mode: companySnap.get('settings.mode') === 'direct' ? 'direct' : 'principal',
    stats: statsSnap.data(),
    totals: totalsSnap.data(),
  });
  try {
    await db.doc(`mail/summary_${companyId}_${date}`).create({
      to,
      message: { subject: email.subject, text: email.text, html: email.html },
      companyId,
      kind: 'dailySummary',
      date,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (isAlreadyExists(error)) return 'duplicate';
    throw error;
  }
  return 'queued';
}

/** Queues yesterday's summary for every company that has switched it on. */
export async function sendDailySummaries(
  db: Firestore = adminDb(),
  now: Date = new Date(),
): Promise<{ date: string; queued: number; failed: number }> {
  const date = previousDay(colomboToday(now));
  const companies = await db
    .collection('companies')
    .where('settings.dailySummaryEmail', '==', true)
    .get();
  let queued = 0;
  let failed = 0;
  for (const company of companies.docs) {
    try {
      if ((await queueDailySummary(db, company.id, date)) === 'queued') queued += 1;
    } catch (error) {
      failed += 1;
      logger.error('Daily summary failed', { companyId: company.id, date, error });
    }
  }
  return { date, queued, failed };
}

/** Every morning at 06:30 Colombo time. */
export const dailySummaryEmail = onSchedule(
  { schedule: '30 6 * * *', timeZone: 'Asia/Colombo', retryCount: 2, timeoutSeconds: 300 },
  async () => {
    const result = await sendDailySummaries();
    logger.info('Daily summaries', result);
  },
);
