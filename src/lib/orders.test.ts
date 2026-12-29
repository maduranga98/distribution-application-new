import { describe, expect, it } from 'vitest';
import {
  acceptShortages,
  addDraftLine,
  availabilityByProduct,
  buildTimeline,
  countByTab,
  currentQty,
  defaultTab,
  draftKey,
  draftProblems,
  emptyDraft,
  filterByTab,
  groupByLocation,
  hasReducedLines,
  orderTotal,
  orderedTotal,
  parseDraft,
  parseOrder,
  parsePickList,
  placePayload,
  removeDraftLine,
  serializeDraft,
  setDraftQty,
  setPayload,
  setProblems,
  tabsFor,
  type Order,
  type OrderItem,
  type PickLine,
} from './orders';

const item = (over: Partial<OrderItem> = {}): OrderItem => ({
  productId: 'p1',
  code: 'P1',
  name: 'Tea',
  packSize: 12,
  baseUnit: 'pcs',
  vatApplicable: true,
  qtyOrdered: 24,
  qtyAccepted: null,
  qtySet: null,
  unitPrice: 15000,
  ...over,
});

const order = (status: Order['status'], over: Partial<Order> = {}): Order => ({
  id: status,
  orderNo: 'ORD-000001',
  distributorId: 'd1',
  distributorName: 'Kandy',
  status,
  items: [item()],
  notes: '',
  total: 0,
  storeId: null,
  billId: null,
  grnId: null,
  history: [],
  setDifferences: [],
  vehicleNo: '',
  driverName: '',
  driverPhone: '',
  expectedDate: '',
  dispatchNote: '',
  createdBy: 'u1',
  createdAt: null,
  updatedAt: null,
  ...over,
});

describe('parseOrder', () => {
  it('reads an order and keeps integer cents', () => {
    const parsed = parseOrder('o1', {
      orderNo: 'ORD-000123',
      distributorId: 'd1',
      status: 'accepted',
      items: [
        {
          productId: 'p1',
          name: 'Tea',
          qtyOrdered: 24,
          qtyAccepted: 12,
          qtySet: null,
          unitPrice: 15000,
        },
        { name: 'no id, dropped' },
      ],
      statusHistory: [{ status: 'placed', by: 'u1', note: '' }],
    });
    expect(parsed.orderNo).toBe('ORD-000123');
    expect(parsed.status).toBe('accepted');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({ qtyAccepted: 12, qtySet: null, unitPrice: 15000 });
    expect(parsed.history).toHaveLength(1);
  });

  it('falls back safely on junk', () => {
    const parsed = parseOrder('o1', 7);
    expect(parsed.items).toEqual([]);
    expect(parsed.status).toBe('placed');
  });
});

describe('quantities and totals', () => {
  it('uses the latest quantity of a line', () => {
    expect(currentQty(item())).toBe(24);
    expect(currentQty(item({ qtyAccepted: 18 }))).toBe(18);
    expect(currentQty(item({ qtyAccepted: 18, qtySet: 12 }))).toBe(12);
    expect(currentQty(item({ qtyAccepted: 18, qtySet: 0 }))).toBe(0);
  });

  it('totals in cents, ordered and current', () => {
    const items = [
      item({ qtyAccepted: 12 }),
      item({ productId: 'p2', qtyOrdered: 2, unitPrice: 999 }),
    ];
    expect(orderedTotal(items)).toBe(24 * 15000 + 2 * 999);
    expect(orderTotal(items)).toBe(12 * 15000 + 2 * 999);
  });

  it('spots reduced lines', () => {
    expect(hasReducedLines([item()])).toBe(false);
    expect(hasReducedLines([item({ qtyAccepted: 12 })])).toBe(true);
    expect(hasReducedLines([item({ qtyAccepted: 24, qtySet: 20 })])).toBe(true);
  });
});

describe('tabs', () => {
  const orders = [
    order('placed'),
    order('placed'),
    order('cancelled'),
    order('rejected'),
    order('set'),
  ];

  it('counts per tab, folding cancelled and rejected into closed', () => {
    const counts = countByTab(orders);
    expect(counts).toMatchObject({ all: 5, placed: 2, set: 1, closed: 2, accepted: 0 });
  });

  it('filters by tab', () => {
    expect(filterByTab(orders, 'closed')).toHaveLength(2);
    expect(filterByTab(orders, 'all')).toHaveLength(5);
  });

  it('keeps an order in progress until it is received or closed', () => {
    const open = filterByTab(orders, 'open');
    expect(open.map((order) => order.status).sort()).toEqual(['placed', 'placed', 'set']);
    expect(countByTab(orders).open).toBe(3);
  });

  it('chooses tabs by role', () => {
    expect(defaultTab('owner')).toBe('open');
    expect(defaultTab('manager')).toBe('open');
    expect(defaultTab('store')).toBe('sent_to_store');
    expect(defaultTab('distributor')).toBe('all');
    expect(tabsFor('store')).not.toContain('placed');
    expect(tabsFor('owner')).toContain('closed');
    expect(tabsFor('owner')[0]).toBe('open');
    expect(tabsFor('distributor')).not.toContain('open');
  });
});

describe('buildTimeline', () => {
  it('marks done, current and upcoming steps', () => {
    const steps = buildTimeline({
      status: 'sent_to_store',
      history: [
        { status: 'placed', by: 'u', at: new Date(1), note: '' },
        { status: 'accepted', by: 'u', at: new Date(2), note: 'reduced' },
        { status: 'sent_to_store', by: 'u', at: new Date(3), note: '' },
      ],
    });
    expect(steps.map((s) => s.state)).toEqual([
      'done',
      'done',
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    expect(steps[1]?.note).toBe('reduced');
  });

  it('ends a cancelled order at the steps it reached', () => {
    const steps = buildTimeline({
      status: 'cancelled',
      history: [
        { status: 'placed', by: 'u', at: null, note: '' },
        { status: 'cancelled', by: 'u', at: null, note: 'changed mind' },
      ],
    });
    expect(steps.map((s) => [s.status, s.state])).toEqual([
      ['placed', 'done'],
      ['cancelled', 'closed'],
    ]);
    expect(steps[1]?.note).toBe('changed mind');
  });
});

describe('drafts', () => {
  const draft = emptyDraft('d1', 'client-ref-0001', 10);

  it('adds a line once, edits and removes it', () => {
    const added = addDraftLine(addDraftLine(draft, 'p1', 11), 'p1', 12);
    expect(added.lines).toEqual([{ productId: 'p1', qty: 0 }]);
    const set = setDraftQty(added, 'p1', 5, 13);
    expect(set.lines[0]?.qty).toBe(5);
    expect(removeDraftLine(set, 'p1', 14).lines).toEqual([]);
  });

  it('does not exceed 50 lines', () => {
    let current = draft;
    for (let i = 0; i < 60; i += 1) current = addDraftLine(current, `p${i}`, i);
    expect(current.lines).toHaveLength(50);
  });

  it('round-trips through storage and drops bad data', () => {
    const full = setDraftQty(addDraftLine(draft, 'p1', 11), 'p1', 5, 12);
    expect(parseDraft(serializeDraft(full))).toEqual(full);
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft('{not json')).toBeNull();
    expect(parseDraft(JSON.stringify({ clientRef: 'x', lines: [] }))).toBeNull();
  });

  it('drops duplicate and out-of-range lines on read', () => {
    const text = JSON.stringify({
      distributorId: 'd1',
      clientRef: 'client-ref-0001',
      notes: 'hi',
      lines: [
        { productId: 'a', qty: 1 },
        { productId: 'a', qty: 2 },
        { productId: 'b', qty: -1 },
      ],
    });
    expect(parseDraft(text)?.lines).toEqual([{ productId: 'a', qty: 1 }]);
  });

  it('keys drafts by user and distributor', () => {
    expect(draftKey('c', 'u', 'd')).not.toBe(draftKey('c', 'u2', 'd'));
    expect(draftKey('c', 'u', 'd')).not.toBe(draftKey('c', 'u', 'd2'));
  });

  it('lists what blocks a submit', () => {
    expect(draftProblems(draft)).toEqual(['noLines']);
    expect(draftProblems({ lines: [{ productId: 'p', qty: 0 }], notes: '' })).toEqual(['zeroQty']);
    expect(draftProblems({ lines: [{ productId: 'p', qty: 1 }], notes: 'x'.repeat(501) })).toEqual([
      'notesTooLong',
    ]);
    expect(draftProblems({ lines: [{ productId: 'p', qty: 1 }], notes: '' })).toEqual([]);
  });

  it('sends no prices', () => {
    const payload = placePayload(setDraftQty(addDraftLine(draft, 'p1', 1), 'p1', 3, 2), null);
    expect(payload).toEqual({
      clientRef: 'client-ref-0001',
      notes: '',
      lines: [{ productId: 'p1', qty: 3 }],
    });
    expect(placePayload(draft, 'd9').distributorId).toBe('d9');
  });
});

describe('availability', () => {
  const availability = availabilityByProduct(
    new Map([
      ['p1', 100],
      ['p2', 10],
    ]),
    new Map([
      ['p1', 40],
      ['p3', 5],
    ]),
  );

  it('is on hand less reserved', () => {
    expect(availability.get('p1')).toEqual({ onHand: 100, reserved: 40, available: 60 });
    expect(availability.get('p2')?.available).toBe(10);
    expect(availability.get('p3')).toEqual({ onHand: 0, reserved: 5, available: -5 });
  });

  it('reports lines asking for more than is available', () => {
    expect(
      acceptShortages(
        [
          { productId: 'p1', qty: 60 },
          { productId: 'p2', qty: 11 },
          { productId: 'p3', qty: 1 },
          { productId: 'p4', qty: 0 },
        ],
        availability,
      ),
    ).toEqual([
      { productId: 'p2', requested: 11, available: 10 },
      { productId: 'p3', requested: 1, available: 0 },
    ]);
  });
});

describe('pick list', () => {
  const line = (over: Partial<PickLine>): PickLine => ({
    productId: 'p1',
    code: 'A',
    name: 'Tea',
    packSize: 1,
    baseUnit: 'pcs',
    qty: 10,
    qtySet: null,
    location: 'store_1',
    locationName: 'Main',
    ...over,
  });

  it('parses and drops lines without a product', () => {
    const list = parsePickList('o1', {
      orderNo: 'ORD-1',
      status: 'done',
      lines: [{ productId: 'p1', qty: 4, qtySet: 3 }, { qty: 1 }],
    });
    expect(list.status).toBe('done');
    expect(list.lines).toHaveLength(1);
    expect(list.lines[0]).toMatchObject({ qty: 4, qtySet: 3 });
  });

  it('groups by location in code order', () => {
    const groups = groupByLocation([
      line({ productId: 'b', code: 'B' }),
      line({ productId: 'c', code: 'C', location: 'store_2', locationName: 'Annex' }),
      line({ productId: 'a', code: 'A' }),
    ]);
    expect(groups.map((g) => g.locationName)).toEqual(['Annex', 'Main']);
    expect(groups[1]?.lines.map((l) => l.code)).toEqual(['A', 'B']);
  });

  it('defaults the set quantity to the quantity to pick', () => {
    const lines = [line({ productId: 'a', qty: 10 }), line({ productId: 'b', qty: 5 })];
    expect(setPayload(lines, new Map([['b', 3]]))).toEqual([
      { productId: 'a', qtySet: 10 },
      { productId: 'b', qtySet: 3 },
    ]);
  });

  it('flags over-picking and an all-zero set', () => {
    const lines = [line({ productId: 'a', qty: 10 })];
    expect(setProblems(lines, [{ productId: 'a', qtySet: 11 }])).toEqual(['over']);
    expect(setProblems(lines, [{ productId: 'a', qtySet: 0 }])).toEqual(['none']);
    expect(setProblems(lines, [{ productId: 'a', qtySet: 10 }])).toEqual([]);
  });
});
