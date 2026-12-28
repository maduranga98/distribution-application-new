/**
 * Loading sheets: types, reading documents, the draft form schema, the live
 * stock check, the three line helpers (copy last, load to target, fill from
 * yesterday's sales), list filters and totals, and the loading board.
 * Pure logic; the stock moves themselves happen in the loading Cloud Functions
 * (functions/src/loading), which repeat the checks that matter.
 *
 * Quantities are base units, prices integer LKR cents per base unit.
 *
 * Life of a loading:
 *   draft -> posted -> cancelled        (postLoading, cancelLoading)
 * A distributor writes drafts from the client; nothing else changes status.
 */

import { z } from 'zod';
import { addDays } from './dates';
import type { MessageKey } from './i18n';
import type { StockBalance, StockMovement } from './productHistory';
import type { Product } from './products';
import { isRecord, readDate, readInt, readText } from './readers';
import { MAX_QUANTITY } from './units';

// ------------------------------------------------------------------ statuses

export const LOADING_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type LoadingStatus = (typeof LOADING_STATUSES)[number];

export function isLoadingStatus(value: unknown): value is LoadingStatus {
  return typeof value === 'string' && (LOADING_STATUSES as readonly string[]).includes(value);
}

export const LOADING_STATUS_KEYS: Record<LoadingStatus, MessageKey> = {
  draft: 'loading.status.draft',
  posted: 'loading.status.posted',
  cancelled: 'loading.status.cancelled',
};

export const LOADING_STATUS_TONES: Record<
  LoadingStatus,
  'neutral' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  draft: 'neutral',
  posted: 'success',
  cancelled: 'warning',
};

/** Same limit as the functions and the rules. */
export const MAX_LOADING_LINES = 100;

// --------------------------------------------------------------------- types

export type LoadingLine = {
  productId: string;
  name: string;
  /** Base units. */
  qty: number;
  /** Cents per base unit. */
  unitPrice: number;
};

export type Loading = {
  id: string;
  /** Empty for a draft: the number is given when the loading is posted. */
  loadingNo: string;
  /** The Colombo calendar day, YYYY-MM-DD. */
  date: string;
  distributorId: string;
  vehicleId: string;
  repId: string;
  status: LoadingStatus;
  lines: LoadingLine[];
  /** Cents. */
  totalValue: number;
  note: string;
  createdBy: string;
  createdAt: Date | null;
  postedBy: string;
  postedAt: Date | null;
  cancelReason: string;
  cancelledAt: Date | null;
};

// ------------------------------------------------------------ reading data

function parseLine(raw: unknown): LoadingLine | null {
  if (!isRecord(raw)) return null;
  const productId = readText(raw, 'productId');
  const qty = readInt(raw, 'qty');
  if (productId === '' || qty < 1) return null;
  return { productId, name: readText(raw, 'name'), qty, unitPrice: readInt(raw, 'unitPrice') };
}

/** The value of a list of lines at their own prices, in cents. */
export function linesValue(lines: readonly { qty: number; unitPrice: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
}

/** Reads a loading document tolerantly; missing fields take safe defaults. */
export function parseLoading(id: string, raw: unknown): Loading {
  const data = isRecord(raw) ? raw : {};
  const status = data.status;
  const lines = Array.isArray(data.lines)
    ? (data.lines as unknown[]).flatMap((entry) => {
        const line = parseLine(entry);
        return line ? [line] : [];
      })
    : [];
  return {
    id,
    loadingNo: readText(data, 'loadingNo'),
    date: readText(data, 'date'),
    distributorId: readText(data, 'distributorId'),
    vehicleId: readText(data, 'vehicleId'),
    repId: readText(data, 'repId'),
    status: isLoadingStatus(status) ? status : 'draft',
    lines,
    totalValue: Object.prototype.hasOwnProperty.call(data, 'totalValue')
      ? readInt(data, 'totalValue')
      : linesValue(lines),
    note: readText(data, 'note'),
    createdBy: readText(data, 'createdBy'),
    createdAt: readDate(data, 'createdAt'),
    postedBy: readText(data, 'postedBy'),
    postedAt: readDate(data, 'postedAt'),
    cancelReason: readText(data, 'cancelReason'),
    cancelledAt: readDate(data, 'cancelledAt'),
  };
}

// ---------------------------------------------------------------- the form

export type LoadingLineValues = { productId: string; qty: number };

export type LoadingFormValues = {
  date: string;
  vehicleId: string;
  /** The rep who takes the vehicle out, or '' while none is chosen. */
  repId: string;
  note: string;
  lines: LoadingLineValues[];
};

export function emptyLoadingValues(date: string): LoadingFormValues {
  return { date, vehicleId: '', repId: '', note: '', lines: [] };
}

const lineSchema = z.object({
  productId: z
    .string({ error: 'loading.error.product' })
    .min(1, { error: 'loading.error.product' }),
  qty: z
    .number({ error: 'loading.error.quantity' })
    .int({ error: 'loading.error.quantity' })
    .min(1, { error: 'loading.error.quantity' })
    .max(MAX_QUANTITY, { error: 'loading.error.quantity' }),
});

export const loadingFormSchema = z
  .object({
    date: z
      .string({ error: 'loading.error.date' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'loading.error.date' }),
    vehicleId: z
      .string({ error: 'loading.error.vehicle' })
      .min(1, { error: 'loading.error.vehicle' }),
    repId: z.string({ error: 'loading.error.rep' }),
    note: z.string({ error: 'loading.error.required' }).trim().max(500, {
      error: 'loading.error.tooLong',
    }),
    lines: z
      .array(lineSchema, { error: 'loading.error.lines' })
      .min(1, { error: 'loading.error.lines' })
      .max(MAX_LOADING_LINES, { error: 'loading.error.tooManyLines' }),
  })
  .superRefine((values, context) => {
    const seen = new Set<string>();
    for (const [index, line] of values.lines.entries()) {
      if (seen.has(line.productId)) {
        context.addIssue({
          code: 'custom',
          path: ['lines', index, 'productId'],
          message: 'loading.error.duplicateProduct',
        });
      }
      seen.add(line.productId);
    }
  });

/** The stored lines for the form lines: names and prices taken from the products. */
export function buildLines(
  lines: readonly LoadingLineValues[],
  products: ReadonlyMap<string, Product>,
): LoadingLine[] {
  return lines.flatMap((line) => {
    const product = products.get(line.productId);
    if (!product) return [];
    return [
      { productId: product.id, name: product.name, qty: line.qty, unitPrice: product.distributorPrice },
    ];
  });
}

/** A draft as the form shows it. */
export function toFormValues(loading: Loading): LoadingFormValues {
  return {
    date: loading.date,
    vehicleId: loading.vehicleId,
    repId: loading.repId,
    note: loading.note,
    lines: loading.lines.map((line) => ({ productId: line.productId, qty: line.qty })),
  };
}

// --------------------------------------------------------------- stock check

/** What one location holds, by product id, from the stock balances. */
export function locationStock(
  balances: readonly StockBalance[],
  location: string,
): ReadonlyMap<string, number> {
  const stock = new Map<string, number>();
  for (const balance of balances) {
    if (balance.location === location) stock.set(balance.productId, balance.qty);
  }
  return stock;
}

export type LineCheck = {
  productId: string;
  requested: number;
  /** The distributor's warehouse. */
  warehouse: number;
  /** The vehicle, before this loading. */
  vehicle: number;
  /** Units missing from the warehouse; 0 when it can cover the line. */
  short: number;
};

/** The live check of every line against the warehouse, with the vehicle's current quantity beside it. */
export function checkLines(
  lines: readonly LoadingLineValues[],
  warehouse: ReadonlyMap<string, number>,
  vehicle: ReadonlyMap<string, number>,
): LineCheck[] {
  return lines.map((line) => {
    const onHand = warehouse.get(line.productId) ?? 0;
    return {
      productId: line.productId,
      requested: line.qty,
      warehouse: onHand,
      vehicle: vehicle.get(line.productId) ?? 0,
      short: Math.max(0, line.qty - onHand),
    };
  });
}

/** Whether any line asks for more than the warehouse holds. */
export function hasShortage(checks: readonly LineCheck[]): boolean {
  return checks.some((check) => check.short > 0);
}

// ------------------------------------------------------------- line helpers

/** A product and a quantity in base units. */
export type QtyLine = { productId: string; qty: number };

/** The lines of the latest posted loading of a vehicle, or null when it has none. */
export function copyLastLoading(
  loadings: readonly Loading[],
  vehicleId: string,
  exceptId: string | null = null,
): QtyLine[] | null {
  const posted = loadings
    .filter(
      (loading) =>
        loading.status === 'posted' && loading.vehicleId === vehicleId && loading.id !== exceptId,
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0),
    );
  const last = posted[0];
  return last ? last.lines.map((line) => ({ productId: line.productId, qty: line.qty })) : null;
}

/**
 * 'Load to target': each line becomes the target quantity minus what is
 * already on the vehicle, never below zero. A product already at or above its
 * target gets no line (a line needs at least one unit).
 */
export function loadToTarget(
  targets: readonly QtyLine[],
  onVehicle: ReadonlyMap<string, number>,
): QtyLine[] {
  const lines: QtyLine[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    if (seen.has(target.productId)) continue;
    seen.add(target.productId);
    const need = Math.max(0, target.qty - Math.max(0, onVehicle.get(target.productId) ?? 0));
    if (need > 0) lines.push({ productId: target.productId, qty: need });
  }
  return lines;
}

/** The sale movements a 'Fill from yesterday's sales' reads: one vehicle's sales, summed per product. */
export function fillFromSales(
  movements: readonly Pick<StockMovement, 'type' | 'productId' | 'qty' | 'fromLocation'>[],
  vehicleId: string,
): QtyLine[] {
  const sold = new Map<string, number>();
  for (const movement of movements) {
    if (movement.type !== 'sale' || movement.fromLocation !== vehicleId) continue;
    if (!Number.isSafeInteger(movement.qty) || movement.qty < 1) continue;
    sold.set(movement.productId, (sold.get(movement.productId) ?? 0) + movement.qty);
  }
  return [...sold].map(([productId, qty]) => ({ productId, qty }));
}

/** The day before a YYYY-MM-DD date. */
export function previousDay(date: string): string {
  return addDays(date, -1);
}

/** Keeps the first MAX_LOADING_LINES lines. */
export function capLines(lines: readonly QtyLine[]): QtyLine[] {
  return lines.slice(0, MAX_LOADING_LINES);
}

// ---------------------------------------------------------------- the list

export type LoadingFilters = {
  /** Inclusive YYYY-MM-DD; '' for open. */
  from: string;
  to: string;
  vehicleId: string;
  repId: string;
  status: '' | LoadingStatus;
};

export const NO_LOADING_FILTERS: LoadingFilters = {
  from: '',
  to: '',
  vehicleId: '',
  repId: '',
  status: '',
};

export function filterLoadings(
  rows: readonly Loading[],
  filters: LoadingFilters,
): Loading[] {
  return rows.filter(
    (row) =>
      (filters.from === '' || row.date >= filters.from) &&
      (filters.to === '' || row.date <= filters.to) &&
      (filters.vehicleId === '' || row.vehicleId === filters.vehicleId) &&
      (filters.repId === '' || row.repId === filters.repId) &&
      (filters.status === '' || row.status === filters.status),
  );
}

export type LoadingTotals = {
  count: number;
  drafts: number;
  posted: number;
  cancelled: number;
  /** Cents: the value of the posted sheets (a draft has not left the warehouse, a cancelled one came back). */
  postedValue: number;
};

export function loadingTotals(rows: readonly Loading[]): LoadingTotals {
  const totals: LoadingTotals = { count: rows.length, drafts: 0, posted: 0, cancelled: 0, postedValue: 0 };
  for (const row of rows) {
    if (row.status === 'draft') totals.drafts += 1;
    else if (row.status === 'cancelled') totals.cancelled += 1;
    else {
      totals.posted += 1;
      totals.postedValue += row.totalValue;
    }
  }
  return totals;
}

/** What the signed-in role may do with a loading. */
export type LoadingActions = {
  canEdit: boolean;
  canPost: boolean;
  canCancel: boolean;
};

export function loadingActions(loading: Loading, role: string): LoadingActions {
  const staff = role === 'owner' || role === 'manager';
  const distributor = role === 'distributor';
  return {
    // A client writes drafts only, and only the distributor's own.
    canEdit: loading.status === 'draft' && distributor,
    canPost: loading.status === 'draft' && (staff || distributor),
    canCancel: loading.status === 'posted' && (staff || distributor),
  };
}

// --------------------------------------------------------------- the board

export const BOARD_STATUSES = ['notLoaded', 'loaded', 'out', 'closed'] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];

export const BOARD_STATUS_KEYS: Record<BoardStatus, MessageKey> = {
  notLoaded: 'loading.board.status.notLoaded',
  loaded: 'loading.board.status.loaded',
  out: 'loading.board.status.out',
  closed: 'loading.board.status.closed',
};

export type BoardVehicle = {
  id: string;
  registrationNo: string;
  distributorId: string | null;
  repId: string | null;
  active: boolean;
};

export type BoardCard = {
  vehicleId: string;
  registrationNo: string;
  repId: string;
  /** Today's posted loading, if any. */
  loadingId: string | null;
  loadingNo: string;
  /** Today's draft, if any and nothing is posted yet. */
  draftId: string | null;
  status: BoardStatus;
  /** Cents loaded today. */
  value: number;
  /** Whether the rep has marked attendance today; null when there is no rep to ask about. */
  present: boolean | null;
};

export type BoardInput = {
  vehicles: readonly BoardVehicle[];
  loadings: readonly Loading[];
  today: string;
  /** Vehicles a sale has left today. */
  soldVehicleIds: ReadonlySet<string>;
  /** Reps whose day has been closed today. */
  closedRepIds: ReadonlySet<string>;
  /** Reps with attendance today; null when the attendance data is not available. */
  presentRepIds: ReadonlySet<string> | null;
};

/**
 * One card per active vehicle. closed: the rep's day is closed. out: goods have
 * been sold from the vehicle today. loaded: a loading is posted today. else not
 * loaded (a draft does not count: nothing has left the warehouse).
 */
export function buildBoard(input: BoardInput): BoardCard[] {
  const { today } = input;
  return input.vehicles
    .filter((vehicle) => vehicle.active)
    .map((vehicle) => {
      const own = input.loadings.filter(
        (loading) => loading.vehicleId === vehicle.id && loading.date === today,
      );
      const posted = own
        .filter((loading) => loading.status === 'posted')
        .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0));
      const draft = own.find((loading) => loading.status === 'draft') ?? null;
      const repId = vehicle.repId ?? '';
      const status: BoardStatus =
        repId !== '' && input.closedRepIds.has(repId)
          ? 'closed'
          : input.soldVehicleIds.has(vehicle.id)
            ? 'out'
            : posted.length > 0
              ? 'loaded'
              : 'notLoaded';
      return {
        vehicleId: vehicle.id,
        registrationNo: vehicle.registrationNo,
        repId,
        loadingId: posted[0]?.id ?? null,
        loadingNo: posted[0]?.loadingNo ?? '',
        draftId: posted.length === 0 ? (draft?.id ?? null) : null,
        status,
        value: posted.reduce((sum, loading) => sum + loading.totalValue, 0),
        present:
          input.presentRepIds === null || repId === '' ? null : input.presentRepIds.has(repId),
      };
    })
    .sort((a, b) => a.registrationNo.localeCompare(b.registrationNo));
}

export type BoardTotals = { vehicles: number; loaded: number; value: number };

/** Loaded value is what was posted today, whatever has happened to the vehicle since. */
export function boardTotals(cards: readonly BoardCard[]): BoardTotals {
  return {
    vehicles: cards.length,
    loaded: cards.filter((card) => card.loadingId !== null).length,
    value: cards.reduce((sum, card) => sum + card.value, 0),
  };
}

export type LoadAllCandidate = { vehicle: BoardVehicle; source: Loading };

/**
 * 'Load all': the active vehicles that had a posted loading yesterday and have
 * no draft or posted loading today. Each carries yesterday's sheet to copy.
 */
export function loadAllCandidates(
  vehicles: readonly BoardVehicle[],
  loadings: readonly Loading[],
  today: string,
): LoadAllCandidate[] {
  const yesterday = previousDay(today);
  const candidates: LoadAllCandidate[] = [];
  for (const vehicle of vehicles) {
    if (!vehicle.active) continue;
    const hasToday = loadings.some(
      (loading) =>
        loading.vehicleId === vehicle.id && loading.date === today && loading.status !== 'cancelled',
    );
    if (hasToday) continue;
    const source = loadings
      .filter(
        (loading) =>
          loading.vehicleId === vehicle.id && loading.date === yesterday && loading.status === 'posted',
      )
      .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0))[0];
    if (source) candidates.push({ vehicle, source });
  }
  return candidates.sort((a, b) => a.vehicle.registrationNo.localeCompare(b.vehicle.registrationNo));
}

/** The drafts waiting to be posted, oldest sheet date first. */
export function postableDrafts(loadings: readonly Loading[]): Loading[] {
  return loadings
    .filter((loading) => loading.status === 'draft')
    .sort((a, b) => a.date.localeCompare(b.date));
}
