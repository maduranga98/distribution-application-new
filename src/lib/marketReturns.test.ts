import { describe, expect, it } from 'vitest';
import {
  ALL_RETURNS,
  countByStatus,
  defaultCredit,
  filterReturns,
  inspectInput,
  monthlyByReason,
  openClaims,
  parseClaim,
  parseMarketReturn,
  pendingInspection,
  returnActions,
  shortLines,
  stuckValue,
  totals,
  totalStuck,
  type InspectDraft,
  type MarketReturn,
  type ReturnLine,
} from './marketReturns';

const line = (over: Partial<ReturnLine> = {}): ReturnLine => ({
  productId: 'p1',
  name: 'Soap',
  qty: 10,
  reason: 'expired',
  batchNo: '',
  expiryDate: '',
  unitCost: 100,
  unitPrice: 150,
  receivedQty: null,
  outcome: null,
  creditAmount: 0,
  photoPath: '',
  ...over,
});

const row = (over: Partial<MarketReturn> = {}): MarketReturn => ({
  id: 'MR-A-000001',
  returnNo: 'MR-A-000001',
  distributorId: 'd1',
  repId: 'r1',
  customerId: 'c1',
  vehicleId: 'v1',
  billNo: '',
  date: '2026-12-10',
  status: 'collected',
  lines: [line()],
  totalAtCost: 1000,
  totalAtPrice: 1500,
  note: '',
  photoPaths: [],
  creditTotal: 0,
  creditNoteNo: '',
  claimId: '',
  claimNo: '',
  receivedAt: null,
  inspectedAt: null,
  createdAt: null,
  ...over,
});

describe('parsing', () => {
  it('reads a stored return and defaults a bad status', () => {
    const parsed = parseMarketReturn('x', {
      returnNo: 'MR-A-000002',
      status: 'weird',
      lines: [{ productId: 'p1', qty: 3, reason: 'damaged', unitCost: 5, unitPrice: 8 }, null],
      photoPaths: ['a.jpg', 4],
    });
    expect(parsed.status).toBe('collected');
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]?.receivedQty).toBeNull();
    expect(parsed.photoPaths).toEqual(['a.jpg']);
  });

  it('reads a claim with no decision yet', () => {
    const claim = parseClaim('c', { claimNo: 'CL-000001', status: 'submitted', totalValue: 500 });
    expect(claim.approvedValue).toBeNull();
    expect(claim.creditNoteNo).toBe('');
    expect(parseClaim('d', { approvedValue: 300 }).approvedValue).toBe(300);
  });
});

describe('figures', () => {
  it('defaults the credit to the received quantity at price', () => {
    expect(defaultCredit(line())).toBe(1500);
    expect(defaultCredit(line({ receivedQty: 4 }))).toBe(600);
  });

  it('finds short and pending lines', () => {
    const lines = [line({ receivedQty: 6 }), line({ receivedQty: 10 }), line({ receivedQty: 0 })];
    expect(shortLines(lines)).toHaveLength(2);
    expect(pendingInspection(lines)).toHaveLength(2);
  });

  it('values stock still in the returns area by status', () => {
    expect(stuckValue(row())).toBe(1000);
    expect(stuckValue(row({ status: 'received', lines: [line({ receivedQty: 6 })] }))).toBe(600);
    const inspected = row({
      status: 'inspected',
      lines: [
        line({ receivedQty: 10, outcome: 'resell' }),
        line({ receivedQty: 4, outcome: 'claim' }),
        line({ receivedQty: 3, outcome: 'back_to_supplier' }),
        line({ receivedQty: 2, outcome: 'destroy' }),
      ],
    });
    expect(stuckValue(inspected)).toBe(700);
    expect(stuckValue(row({ status: 'settled' }))).toBe(0);
    expect(totalStuck([row(), inspected])).toBe(1700);
  });

  it('sums totals and counts by status', () => {
    const rows = [row(), row({ id: 'b', status: 'received' })];
    expect(totals(rows)).toEqual({ atCost: 2000, atPrice: 3000 });
    expect(countByStatus(rows).received).toBe(1);
  });

  it('lists open claims only', () => {
    const claims = ['submitted', 'approved', 'partially_approved', 'rejected', 'settled'].map(
      (status) => parseClaim(status, { status }),
    );
    expect(openClaims(claims).map((claim) => claim.status)).toEqual(['submitted', 'approved']);
  });

  it('totals a month by reason, largest first, ignoring other months', () => {
    const rows = [
      row({ lines: [line({ reason: 'expired', qty: 2 }), line({ reason: 'damaged', qty: 5 })] }),
      row({ date: '2026-11-30', lines: [line({ reason: 'recalled', qty: 99 })] }),
    ];
    expect(monthlyByReason(rows, '2026-12')).toEqual([
      { reason: 'damaged', atCost: 500, qty: 5 },
      { reason: 'expired', atCost: 200, qty: 2 },
    ]);
  });
});

describe('filters', () => {
  const rows = [
    row(),
    row({ id: 'b', status: 'received', repId: 'r2', date: '2026-12-11' }),
    row({ id: 'c', customerId: 'c2', lines: [line({ reason: 'damaged' })] }),
  ];
  it('filters by status tab, rep, shop, date and reason', () => {
    expect(filterReturns(rows, ALL_RETURNS, 'collected')).toHaveLength(2);
    expect(filterReturns(rows, { ...ALL_RETURNS, repId: 'r2' }, null)).toHaveLength(1);
    expect(filterReturns(rows, { ...ALL_RETURNS, customerId: 'c2' }, null)).toHaveLength(1);
    expect(filterReturns(rows, { ...ALL_RETURNS, date: '2026-12-11' }, null)).toHaveLength(1);
    expect(filterReturns(rows, { ...ALL_RETURNS, reason: 'damaged' }, null)).toHaveLength(1);
  });
  it('offers receive on collected and inspect on received only', () => {
    expect(returnActions('collected')).toEqual({ receive: true, inspect: false });
    expect(returnActions('received')).toEqual({ receive: false, inspect: true });
    expect(returnActions('inspected')).toEqual({ receive: false, inspect: false });
  });
});

describe('inspectInput', () => {
  const lines = [line({ receivedQty: 4 }), line({ receivedQty: 0 }), line({ receivedQty: 2 })];
  it('needs an outcome for every received line and skips zero lines', () => {
    const drafts = new Map<number, InspectDraft>([
      [0, { outcome: 'claim', creditAmount: 600, photoPath: '' }],
    ]);
    expect(inspectInput(lines, drafts)).toEqual({ ok: false, reason: 'missing' });
    drafts.set(2, { outcome: 'resell', creditAmount: 0, photoPath: '' });
    const result = inspectInput(lines, drafts);
    expect(result.ok && result.lines.map((item) => item.index)).toEqual([0, 2]);
  });
  it('refuses a credit above the received quantity at price', () => {
    const drafts = new Map<number, InspectDraft>([
      [0, { outcome: 'claim', creditAmount: 601, photoPath: '' }],
      [2, { outcome: 'resell', creditAmount: 0, photoPath: '' }],
    ]);
    expect(inspectInput(lines, drafts)).toEqual({ ok: false, reason: 'credit' });
  });
});
