import { describe, expect, it } from 'vitest';
import type { StockBalance } from './productHistory';
import {
  buildBoard,
  boardTotals,
  buildLines,
  checkLines,
  copyLastLoading,
  fillFromSales,
  filterLoadings,
  hasShortage,
  loadAllCandidates,
  loadToTarget,
  loadingActions,
  loadingFormSchema,
  loadingTotals,
  locationStock,
  parseLoading,
  postableDrafts,
  previousDay,
  type BoardVehicle,
  type Loading,
  NO_LOADING_FILTERS,
} from './loading';
import { parseProduct } from './products';

function loading(id: string, extra: Partial<Loading> = {}): Loading {
  return {
    ...parseLoading(id, {}),
    date: '2026-12-12',
    distributorId: 'd1',
    vehicleId: 'v1',
    repId: 'rep1',
    status: 'posted',
    loadingNo: `LD-${id}`,
    lines: [{ productId: 'p1', name: 'Tea', qty: 24, unitPrice: 1_000 }],
    totalValue: 24_000,
    ...extra,
  };
}

describe('parseLoading', () => {
  it('reads a stored document and drops malformed lines', () => {
    const parsed = parseLoading('l1', {
      loadingNo: 'LD-000001',
      date: '2026-12-12',
      distributorId: 'd1',
      vehicleId: 'v1',
      repId: 'rep1',
      status: 'posted',
      totalValue: 30_000,
      lines: [
        { productId: 'p1', name: 'Tea', qty: 24, unitPrice: 1_000 },
        { productId: '', name: 'x', qty: 1, unitPrice: 1 },
        { productId: 'p2', name: 'y', qty: 0, unitPrice: 1 },
        'junk',
      ],
    });
    expect(parsed).toMatchObject({ id: 'l1', status: 'posted', loadingNo: 'LD-000001', totalValue: 30_000 });
    expect(parsed.lines).toEqual([{ productId: 'p1', name: 'Tea', qty: 24, unitPrice: 1_000 }]);
  });

  it('takes safe defaults from nothing', () => {
    const parsed = parseLoading('l1', undefined);
    expect(parsed).toMatchObject({ status: 'draft', lines: [], totalValue: 0, loadingNo: '' });
  });

  it('values a document that has no stored total from its lines', () => {
    const parsed = parseLoading('l1', {
      lines: [{ productId: 'p1', name: 'Tea', qty: 3, unitPrice: 500 }],
    });
    expect(parsed.totalValue).toBe(1_500);
  });
});

describe('loadingFormSchema', () => {
  const ok = { date: '2026-12-12', vehicleId: 'v1', repId: '', note: '', lines: [{ productId: 'p1', qty: 12 }] };

  it('accepts a valid form', () => {
    expect(loadingFormSchema.safeParse(ok).success).toBe(true);
  });

  it('refuses a missing vehicle, a bad date, no lines, a zero or fractional quantity', () => {
    expect(loadingFormSchema.safeParse({ ...ok, vehicleId: '' }).success).toBe(false);
    expect(loadingFormSchema.safeParse({ ...ok, date: '12/12/2026' }).success).toBe(false);
    expect(loadingFormSchema.safeParse({ ...ok, lines: [] }).success).toBe(false);
    expect(loadingFormSchema.safeParse({ ...ok, lines: [{ productId: 'p1', qty: 0 }] }).success).toBe(false);
    expect(loadingFormSchema.safeParse({ ...ok, lines: [{ productId: 'p1', qty: 1.5 }] }).success).toBe(false);
  });

  it('refuses a product twice', () => {
    const result = loadingFormSchema.safeParse({
      ...ok,
      lines: [
        { productId: 'p1', qty: 1 },
        { productId: 'p1', qty: 2 },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe('buildLines', () => {
  it('takes the name and the distributor price from the product and skips unknown products', () => {
    const products = new Map([
      ['p1', parseProduct('p1', { name: 'Tea', code: 'T1', distributorPrice: 1_250, packSize: 12 })],
    ]);
    expect(
      buildLines(
        [
          { productId: 'p1', qty: 24 },
          { productId: 'gone', qty: 5 },
        ],
        products,
      ),
    ).toEqual([{ productId: 'p1', name: 'Tea', qty: 24, unitPrice: 1_250 }]);
  });
});

describe('the live stock check', () => {
  const balance = (location: string, productId: string, qty: number): StockBalance =>
    ({ id: `${location}_${productId}`, location, productId, qty }) as StockBalance;
  const balances = [
    balance('dist_d1', 'p1', 100),
    balance('dist_d1', 'p2', 5),
    balance('v1', 'p1', 10),
    balance('v2', 'p1', 99),
  ];

  it('reads one location from the balances', () => {
    expect([...locationStock(balances, 'dist_d1')]).toEqual([
      ['p1', 100],
      ['p2', 5],
    ]);
    expect(locationStock(balances, 'nowhere').size).toBe(0);
  });

  it('shows the warehouse and the vehicle quantity of every line and what is missing', () => {
    const checks = checkLines(
      [
        { productId: 'p1', qty: 40 },
        { productId: 'p2', qty: 8 },
        { productId: 'p3', qty: 1 },
      ],
      locationStock(balances, 'dist_d1'),
      locationStock(balances, 'v1'),
    );
    expect(checks).toEqual([
      { productId: 'p1', requested: 40, warehouse: 100, vehicle: 10, short: 0 },
      { productId: 'p2', requested: 8, warehouse: 5, vehicle: 0, short: 3 },
      { productId: 'p3', requested: 1, warehouse: 0, vehicle: 0, short: 1 },
    ]);
    expect(hasShortage(checks)).toBe(true);
    expect(hasShortage(checks.slice(0, 1))).toBe(false);
  });
});

describe('copy last loading', () => {
  const rows = [
    loading('a', { date: '2026-12-10', lines: [{ productId: 'p1', name: 'T', qty: 10, unitPrice: 1 }] }),
    loading('b', { date: '2026-12-11', lines: [{ productId: 'p2', name: 'S', qty: 20, unitPrice: 1 }] }),
    loading('c', { date: '2026-12-12', status: 'draft' }),
    loading('d', { date: '2026-12-12', status: 'cancelled' }),
    loading('e', { date: '2026-12-11', vehicleId: 'v2' }),
  ];

  it("takes the lines of the vehicle's latest posted loading, ignoring drafts and cancelled ones", () => {
    expect(copyLastLoading(rows, 'v1')).toEqual([{ productId: 'p2', qty: 20 }]);
  });

  it('breaks a tie on the day by the posting time', () => {
    const two = [
      loading('x', { postedAt: new Date('2026-12-11T08:00:00Z'), lines: [{ productId: 'p1', name: 'T', qty: 1, unitPrice: 1 }] }),
      loading('y', { postedAt: new Date('2026-12-11T09:00:00Z'), lines: [{ productId: 'p2', name: 'S', qty: 2, unitPrice: 1 }] }),
    ];
    expect(copyLastLoading(two, 'v1')).toEqual([{ productId: 'p2', qty: 2 }]);
  });

  it('can leave out the sheet being edited and returns null when there is none', () => {
    expect(copyLastLoading(rows, 'v1', 'b')).toEqual([{ productId: 'p1', qty: 10 }]);
    expect(copyLastLoading(rows, 'v9')).toBeNull();
  });
});

describe('load to target', () => {
  it('is the target minus what is on the vehicle, never below zero', () => {
    const lines = loadToTarget(
      [
        { productId: 'p1', qty: 100 },
        { productId: 'p2', qty: 50 },
        { productId: 'p3', qty: 30 },
      ],
      new Map([
        ['p1', 40],
        ['p2', 80],
      ]),
    );
    expect(lines).toEqual([
      { productId: 'p1', qty: 60 },
      { productId: 'p3', qty: 30 },
    ]);
  });

  it('gives no line for a product already at its target or with a target of zero', () => {
    expect(
      loadToTarget(
        [
          { productId: 'p1', qty: 40 },
          { productId: 'p2', qty: 0 },
        ],
        new Map([['p1', 40]]),
      ),
    ).toEqual([]);
  });

  it('treats a negative vehicle balance as empty and a repeated product once', () => {
    expect(
      loadToTarget(
        [
          { productId: 'p1', qty: 10 },
          { productId: 'p1', qty: 99 },
        ],
        new Map([['p1', -5]]),
      ),
    ).toEqual([{ productId: 'p1', qty: 10 }]);
  });
});

describe("fill from yesterday's sales", () => {
  const sale = (productId: string, qty: number, fromLocation = 'v1', type = 'sale') => ({
    type,
    productId,
    qty,
    fromLocation,
  });

  it("sums the vehicle's sold quantities per product", () => {
    expect(
      fillFromSales([sale('p1', 5), sale('p2', 3), sale('p1', 7)], 'v1'),
    ).toEqual([
      { productId: 'p1', qty: 12 },
      { productId: 'p2', qty: 3 },
    ]);
  });

  it('ignores other vehicles, other movement types and bad quantities', () => {
    expect(
      fillFromSales(
        [sale('p1', 5, 'v2'), sale('p1', 4, 'v1', 'load'), sale('p1', 0), sale('p1', 1.5), sale('p1', 2)],
        'v1',
      ),
    ).toEqual([{ productId: 'p1', qty: 2 }]);
  });

  it('is empty when nothing was sold', () => {
    expect(fillFromSales([], 'v1')).toEqual([]);
  });

  it('finds the day before', () => {
    expect(previousDay('2026-12-12')).toBe('2026-12-11');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });
});

describe('the list', () => {
  const rows = [
    loading('a', { date: '2026-12-10', vehicleId: 'v1', repId: 'r1', totalValue: 100 }),
    loading('b', { date: '2026-12-11', vehicleId: 'v2', repId: 'r2', totalValue: 200 }),
    loading('c', { date: '2026-12-12', vehicleId: 'v1', repId: 'r1', status: 'draft', totalValue: 300 }),
    loading('d', { date: '2026-12-12', vehicleId: 'v2', repId: 'r2', status: 'cancelled', totalValue: 400 }),
  ];

  it('filters by date range, vehicle, rep and status', () => {
    const ids = (filters: Partial<typeof NO_LOADING_FILTERS>) =>
      filterLoadings(rows, { ...NO_LOADING_FILTERS, ...filters }).map((row) => row.id);
    expect(ids({})).toEqual(['a', 'b', 'c', 'd']);
    expect(ids({ from: '2026-12-11' })).toEqual(['b', 'c', 'd']);
    expect(ids({ to: '2026-12-11' })).toEqual(['a', 'b']);
    expect(ids({ vehicleId: 'v1' })).toEqual(['a', 'c']);
    expect(ids({ repId: 'r2' })).toEqual(['b', 'd']);
    expect(ids({ status: 'draft' })).toEqual(['c']);
    expect(ids({ vehicleId: 'v2', status: 'posted' })).toEqual(['b']);
  });

  it('totals the sheets and values only what has been posted', () => {
    expect(loadingTotals(rows)).toEqual({ count: 4, drafts: 1, posted: 2, cancelled: 1, postedValue: 300 });
    expect(loadingTotals([])).toEqual({ count: 0, drafts: 0, posted: 0, cancelled: 0, postedValue: 0 });
  });

  it('lets a distributor edit drafts, and staff and the distributor post and cancel', () => {
    const draft = loading('c', { status: 'draft' });
    const posted = loading('a');
    expect(loadingActions(draft, 'distributor')).toEqual({ canEdit: true, canPost: true, canCancel: false });
    expect(loadingActions(draft, 'owner')).toEqual({ canEdit: false, canPost: true, canCancel: false });
    expect(loadingActions(posted, 'manager')).toEqual({ canEdit: false, canPost: false, canCancel: true });
    expect(loadingActions(posted, 'distributor').canCancel).toBe(true);
    expect(loadingActions(posted, 'store')).toEqual({ canEdit: false, canPost: false, canCancel: false });
    expect(loadingActions(loading('x', { status: 'cancelled' }), 'owner').canCancel).toBe(false);
  });

  it('lists drafts oldest first', () => {
    expect(postableDrafts(rows).map((row) => row.id)).toEqual(['c']);
  });
});

describe('the board', () => {
  const vehicle = (id: string, repId: string | null, extra: Partial<BoardVehicle> = {}): BoardVehicle => ({
    id,
    registrationNo: `WP ${id.toUpperCase()}`,
    distributorId: 'd1',
    repId,
    active: true,
    ...extra,
  });
  const vehicles = [
    vehicle('v1', 'r1'),
    vehicle('v2', 'r2'),
    vehicle('v3', 'r3'),
    vehicle('v4', 'r4'),
    vehicle('v5', null),
    vehicle('v6', 'r6', { active: false }),
  ];
  const today = '2026-12-12';
  const loadings = [
    loading('l1', { vehicleId: 'v1', date: today, totalValue: 1_000 }),
    loading('l2', { vehicleId: 'v2', date: today, totalValue: 2_000 }),
    loading('l3', { vehicleId: 'v3', date: today, totalValue: 3_000 }),
    loading('l4', { vehicleId: 'v4', date: today, status: 'draft', totalValue: 4_000 }),
    loading('old', { vehicleId: 'v5', date: '2026-12-11' }),
  ];

  const cards = buildBoard({
    vehicles,
    loadings,
    today,
    soldVehicleIds: new Set(['v2', 'v3']),
    closedRepIds: new Set(['r3']),
    presentRepIds: new Set(['r1']),
  });
  const byId = new Map(cards.map((card) => [card.vehicleId, card]));

  it('shows one card per active vehicle', () => {
    expect(cards.map((card) => card.vehicleId)).toEqual(['v1', 'v2', 'v3', 'v4', 'v5']);
  });

  it('works out not loaded, loaded, out and closed', () => {
    expect(byId.get('v1')?.status).toBe('loaded');
    expect(byId.get('v2')?.status).toBe('out');
    expect(byId.get('v3')?.status).toBe('closed');
    expect(byId.get('v4')?.status).toBe('notLoaded');
    expect(byId.get('v5')?.status).toBe('notLoaded');
  });

  it("does not count a draft as loaded, but offers it", () => {
    expect(byId.get('v4')).toMatchObject({ loadingId: null, draftId: 'l4', value: 0 });
    expect(byId.get('v1')).toMatchObject({ loadingId: 'l1', loadingNo: 'LD-l1', draftId: null, value: 1_000 });
  });

  it('shows attendance, or nothing when there is no rep or no attendance data', () => {
    expect(byId.get('v1')?.present).toBe(true);
    expect(byId.get('v2')?.present).toBe(false);
    expect(byId.get('v5')?.present).toBeNull();
    const without = buildBoard({
      vehicles,
      loadings,
      today,
      soldVehicleIds: new Set(),
      closedRepIds: new Set(),
      presentRepIds: null,
    });
    expect(without.every((card) => card.present === null)).toBe(true);
  });

  it('totals the vehicles, those loaded and the value loaded today', () => {
    expect(boardTotals(cards)).toEqual({ vehicles: 5, loaded: 3, value: 6_000 });
  });
});

describe('load all', () => {
  const vehicles: BoardVehicle[] = [
    { id: 'v1', registrationNo: 'A', distributorId: 'd1', repId: 'r1', active: true },
    { id: 'v2', registrationNo: 'B', distributorId: 'd1', repId: 'r2', active: true },
    { id: 'v3', registrationNo: 'C', distributorId: 'd1', repId: 'r3', active: true },
    { id: 'v4', registrationNo: 'D', distributorId: 'd1', repId: 'r4', active: false },
    { id: 'v5', registrationNo: 'E', distributorId: 'd1', repId: 'r5', active: true },
  ];
  const today = '2026-12-12';
  const loadings = [
    loading('y1', { vehicleId: 'v1', date: '2026-12-11' }),
    loading('y2', { vehicleId: 'v2', date: '2026-12-11' }),
    loading('t2', { vehicleId: 'v2', date: today, status: 'draft' }),
    loading('y3', { vehicleId: 'v3', date: '2026-12-11' }),
    loading('t3', { vehicleId: 'v3', date: today, status: 'cancelled' }),
    loading('y4', { vehicleId: 'v4', date: '2026-12-11' }),
    loading('y5', { vehicleId: 'v5', date: '2026-12-11', status: 'cancelled' }),
  ];

  it('finds the active vehicles loaded yesterday and not yet today', () => {
    const found = loadAllCandidates(vehicles, loadings, today);
    expect(found.map((candidate) => [candidate.vehicle.id, candidate.source.id])).toEqual([
      ['v1', 'y1'],
      ['v3', 'y3'],
    ]);
  });

  it('finds nothing when there was no loading yesterday', () => {
    expect(loadAllCandidates(vehicles, [], today)).toEqual([]);
  });
});
