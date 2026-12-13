/** The SMS log as the dashboard reads it: parsing, filtering, totals and CSV. */

import type { CsvCell } from './csv';
import { formatDateTime } from './dates';
import type { MessageKey } from './i18n';
import { centsToDecimal } from './money';
import { isRecord, readDate, readInt, readText } from './readers';

export const SMS_STATUSES = ['queued', 'sent', 'delivered', 'failed'] as const;
export type SmsStatus = (typeof SMS_STATUSES)[number];

export const SMS_STATUS_KEYS: Record<SmsStatus, MessageKey> = {
  queued: 'sms.status.queued',
  sent: 'sms.status.sent',
  delivered: 'sms.status.delivered',
  failed: 'sms.status.failed',
};

export function isSmsStatus(value: unknown): value is SmsStatus {
  return typeof value === 'string' && (SMS_STATUSES as readonly string[]).includes(value);
}

export type SmsLogEntry = {
  id: string;
  to: string;
  kind: 'dispatch' | 'test' | 'credit_reminder';
  distributorId: string;
  distributorName: string;
  orderId: string;
  orderNo: string;
  text: string;
  chars: number;
  parts: number;
  provider: string;
  providerMessageId: string;
  status: SmsStatus;
  attempts: number;
  error: string;
  /** Integer LKR cents charged; 0 until the message has been sent. */
  cost: number;
  createdAt: Date | null;
  sentAt: Date | null;
};

export function parseSmsLog(id: string, raw: unknown): SmsLogEntry {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  return {
    id,
    to: readText(data, 'to'),
    kind: data.kind === 'test' || data.kind === 'credit_reminder' ? data.kind : 'dispatch',
    distributorId: readText(data, 'distributorId'),
    distributorName: readText(data, 'distributorName'),
    orderId: readText(data, 'orderId'),
    orderNo: readText(data, 'orderNo'),
    text: readText(data, 'text'),
    chars: readInt(data, 'chars'),
    parts: readInt(data, 'parts'),
    provider: readText(data, 'provider'),
    providerMessageId: readText(data, 'providerMessageId'),
    status: isSmsStatus(status) ? status : 'queued',
    attempts: readInt(data, 'attempts'),
    error: readText(data, 'error'),
    cost: readInt(data, 'cost'),
    createdAt: readDate(data, 'createdAt'),
    sentAt: readDate(data, 'sentAt'),
  };
}

export type SmsFilters = { status: SmsStatus | ''; distributorId: string };
export const NO_SMS_FILTERS: SmsFilters = { status: '', distributorId: '' };

export function hasSmsFilters(filters: SmsFilters): boolean {
  return filters.status !== '' || filters.distributorId !== '';
}

export function filterSms(rows: readonly SmsLogEntry[], filters: SmsFilters): SmsLogEntry[] {
  return rows.filter(
    (row) =>
      (filters.status === '' || row.status === filters.status) &&
      (filters.distributorId === '' || row.distributorId === filters.distributorId),
  );
}

export type SmsTotals = { messages: number; parts: number; cost: number; failed: number };

/** Messages that reached the gateway count towards parts and cost; failures cost nothing. */
export function summarizeSms(rows: readonly SmsLogEntry[]): SmsTotals {
  let parts = 0;
  let cost = 0;
  let messages = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.status === 'failed') failed += 1;
    if (row.status === 'sent' || row.status === 'delivered') {
      messages += 1;
      parts += row.parts;
      cost += row.cost;
    }
  }
  return { messages, parts, cost, failed };
}

/** A failed message can be sent again. */
export function canResend(entry: SmsLogEntry): boolean {
  return entry.status === 'failed';
}

export function smsCsv(
  rows: readonly SmsLogEntry[],
  label: (key: MessageKey) => string,
): CsvCell[][] {
  const header = [
    'smsExport.date',
    'smsExport.to',
    'smsExport.distributor',
    'smsExport.order',
    'smsExport.message',
    'smsExport.parts',
    'smsExport.status',
    'smsExport.attempts',
    'smsExport.cost',
    'smsExport.error',
  ] as const satisfies readonly MessageKey[];
  return [
    header.map((key) => label(key)),
    ...rows.map((row) => [
      row.createdAt ? formatDateTime(row.createdAt) : '',
      row.to,
      row.distributorName || row.distributorId,
      row.orderNo,
      row.text,
      row.parts,
      label(SMS_STATUS_KEYS[row.status]),
      row.attempts,
      centsToDecimal(row.cost),
      row.error,
    ]),
  ];
}
