/** SMS template placeholders, rendering and length accounting. */

import { formatDate } from './dates';
import { formatLkr } from './money';

export const SMS_PLACEHOLDERS = [
  'distributorName',
  'orderNo',
  'billNo',
  'amount',
  'dispatchDate',
  'vehicleNo',
] as const;
export type SmsPlaceholder = (typeof SMS_PLACEHOLDERS)[number];

export type SmsValues = Record<SmsPlaceholder, string>;

/** Characters in a single (unconcatenated) SMS. */
export const SMS_SINGLE_LIMIT = { gsm: 160, unicode: 70 } as const;
/** Characters per part once a message needs several parts (header takes the rest). */
export const SMS_MULTIPART_LIMIT = { gsm: 153, unicode: 67 } as const;

const PLACEHOLDER_PATTERN = /\{([^{}]*)\}/g;

function isPlaceholder(name: string): name is SmsPlaceholder {
  return (SMS_PLACEHOLDERS as readonly string[]).includes(name);
}

/** Names used in `{braces}` that are not supported placeholders, without duplicates. */
export function findUnknownPlaceholders(template: string): string[] {
  const unknown = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_PATTERN)) {
    const name = match[1] ?? '';
    if (!isPlaceholder(name)) unknown.add(name);
  }
  return [...unknown];
}

/** Replaces known placeholders; anything else is left as written. */
export function renderSmsTemplate(template: string, values: SmsValues): string {
  return template.replace(PLACEHOLDER_PATTERN, (match, name: string) =>
    isPlaceholder(name) ? values[name] : match,
  );
}

export type SmsEncoding = keyof typeof SMS_SINGLE_LIMIT;

export type SmsStats = {
  length: number;
  encoding: SmsEncoding;
  parts: number;
  /** Characters allowed in one part at the current length. */
  perPart: number;
  /** Characters left before another part is needed. */
  remaining: number;
};

/** English (plain ASCII) text uses 160-character parts; Sinhala or any other Unicode, 70. */
export function smsEncoding(text: string): SmsEncoding {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 127) return 'unicode';
  }
  return 'gsm';
}

/** Length, encoding and number of SMS parts for a message. */
export function smsStats(text: string): SmsStats {
  const encoding = smsEncoding(text);
  const length = text.length;
  const single = SMS_SINGLE_LIMIT[encoding];
  if (length <= single) {
    return {
      length,
      encoding,
      parts: length === 0 ? 0 : 1,
      perPart: single,
      remaining: single - length,
    };
  }
  const perPart = SMS_MULTIPART_LIMIT[encoding];
  const parts = Math.ceil(length / perPart);
  return { length, encoding, parts, perPart, remaining: parts * perPart - length };
}

/** Realistic sample values for the live preview, using the company's own prefixes. */
export function sampleSmsValues(
  prefixes: { orderPrefix: string; billPrefix: string },
  now: Date = new Date(),
): SmsValues {
  return {
    distributorName: 'Perera Distributors',
    orderNo: `${prefixes.orderPrefix}-000123`,
    billNo: `${prefixes.billPrefix}-000045`,
    amount: formatLkr(12_500_000),
    dispatchDate: formatDate(now),
    vehicleNo: 'WP CAB-1234',
  };
}
