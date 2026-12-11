/**
 * Invoice number blocks and rep devices: types, reading documents and the
 * used / remaining arithmetic. Blocks are written by Cloud Functions only.
 */

import { isRecord, readBool, readDate, readInt, readText } from './readers';

export const BLOCK_SIZE = 300;

export type BlockStatus = 'active' | 'void';

export type InvoiceBlock = {
  id: string;
  repId: string;
  distributorId: string | null;
  start: number;
  end: number;
  size: number;
  deviceId: string;
  status: BlockStatus;
  reservedAt: Date | null;
  voidedAt: Date | null;
  /** Invoices already inside the block when it was voided. */
  usedAtVoid: number | null;
  /** Numbers given up when it was voided. */
  voidedCount: number | null;
};

export type RepCounter = {
  repId: string;
  distributorId: string | null;
  lastEnd: number;
  blockCount: number;
};

export type RepDevice = {
  deviceId: string;
  repId: string;
  distributorId: string | null;
  revoked: boolean;
  blockCount: number;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
};

function nullableInt(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

export function parseInvoiceBlock(id: string, data: unknown): InvoiceBlock {
  const source = isRecord(data) ? data : {};
  const start = readInt(source, 'start', 0);
  const end = readInt(source, 'end', 0);
  return {
    id,
    repId: readText(source, 'repId'),
    distributorId: readText(source, 'distributorId') || null,
    start,
    end,
    size: readInt(source, 'size', Math.max(0, end - start + 1)),
    deviceId: readText(source, 'deviceId'),
    status: source.status === 'void' ? 'void' : 'active',
    reservedAt: readDate(source, 'reservedAt'),
    voidedAt: readDate(source, 'voidedAt'),
    usedAtVoid: nullableInt(source, 'usedAtVoid'),
    voidedCount: nullableInt(source, 'voidedCount'),
  };
}

export function parseRepCounter(repId: string, data: unknown): RepCounter {
  const source = isRecord(data) ? data : {};
  return {
    repId,
    distributorId: readText(source, 'distributorId') || null,
    lastEnd: readInt(source, 'lastEnd', 0),
    blockCount: readInt(source, 'blockCount', 0),
  };
}

export function parseRepDevice(deviceId: string, data: unknown): RepDevice {
  const source = isRecord(data) ? data : {};
  return {
    deviceId,
    repId: readText(source, 'repId'),
    distributorId: readText(source, 'distributorId') || null,
    revoked: readBool(source, 'revoked', false),
    blockCount: readInt(source, 'blockCount', 0),
    firstSeenAt: readDate(source, 'firstSeenAt'),
    lastSeenAt: readDate(source, 'lastSeenAt'),
    revokedAt: readDate(source, 'revokedAt'),
  };
}

/** Newest block first. */
export function sortBlocks(blocks: readonly InvoiceBlock[]): InvoiceBlock[] {
  return [...blocks].sort((a, b) => b.start - a.start);
}

/** Newest activity first. */
export function sortDevices(devices: readonly RepDevice[]): RepDevice[] {
  return [...devices].sort(
    (a, b) => (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0),
  );
}

export type BlockUsage = {
  /** Numbers handed to the device. */
  allocated: number;
  /** Invoices written with a number from the block. */
  used: number;
  /** Numbers given up by voiding. */
  voided: number;
  /** Numbers still available to the rep: allocated - used - voided, never below 0. */
  remaining: number;
};

/** Usage of one block, given how many invoices carry a number inside it. */
export function blockUsage(block: InvoiceBlock, used: number): BlockUsage {
  const inside = Math.max(0, Math.min(used, block.size));
  const voided =
    block.status === 'void'
      ? Math.max(0, block.voidedCount ?? block.size - (block.usedAtVoid ?? inside))
      : 0;
  return {
    allocated: block.size,
    used: inside,
    voided,
    remaining: Math.max(0, block.size - inside - voided),
  };
}

/**
 * A rep's totals across all blocks. `totalUsed` is the number of the rep's
 * invoices, which all carry a number from some block.
 */
export function repUsage(blocks: readonly InvoiceBlock[], totalUsed: number): BlockUsage {
  const allocated = blocks.reduce((sum, block) => sum + block.size, 0);
  const voided = blocks.reduce((sum, block) => sum + blockUsage(block, 0).voided, 0);
  const used = Math.max(0, Math.min(totalUsed, allocated));
  return { allocated, used, voided, remaining: Math.max(0, allocated - used - voided) };
}

/** Whether a block can still be voided. */
export function canVoid(block: InvoiceBlock): boolean {
  return block.status === 'active';
}
