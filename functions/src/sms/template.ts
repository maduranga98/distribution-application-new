/**
 * Template rendering and SMS length accounting. Mirrors src/lib/sms.ts in the
 * dashboard so the preview in Settings and the stored log always agree.
 */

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

export const SMS_SINGLE_LIMIT = { gsm: 160, unicode: 70 } as const;
export const SMS_MULTIPART_LIMIT = { gsm: 153, unicode: 67 } as const;

export const DEFAULT_SMS_TEMPLATE =
  'Hi {distributorName}, order {orderNo} (bill {billNo}, {amount}) leaves on {dispatchDate} in vehicle {vehicleNo}.';

const PLACEHOLDER_PATTERN = /\{([^{}]*)\}/g;

function isPlaceholder(name: string): name is SmsPlaceholder {
  return (SMS_PLACEHOLDERS as readonly string[]).includes(name);
}

/** Replaces the known placeholders; anything else is left as written. */
export function renderSmsTemplate(template: string, values: SmsValues): string {
  return template.replace(PLACEHOLDER_PATTERN, (match, name: string) =>
    isPlaceholder(name) ? values[name] : match,
  );
}

export type SmsEncoding = keyof typeof SMS_SINGLE_LIMIT;
export type SmsStats = { chars: number; encoding: SmsEncoding; parts: number };

/** Plain ASCII is counted as GSM text (160 per part); anything else as Unicode (70 per part). */
export function smsEncoding(text: string): SmsEncoding {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 127) return 'unicode';
  }
  return 'gsm';
}

/** Characters, encoding and number of parts. A longer message uses 153 (or 67) characters per part. */
export function smsStats(text: string): SmsStats {
  const encoding = smsEncoding(text);
  const chars = text.length;
  if (chars === 0) return { chars, encoding, parts: 0 };
  if (chars <= SMS_SINGLE_LIMIT[encoding]) return { chars, encoding, parts: 1 };
  return { chars, encoding, parts: Math.ceil(chars / SMS_MULTIPART_LIMIT[encoding]) };
}

/** Cost in integer LKR cents: parts times the company's cost per part. */
export function smsCost(parts: number, costPerPart: number): number {
  return parts * costPerPart;
}
