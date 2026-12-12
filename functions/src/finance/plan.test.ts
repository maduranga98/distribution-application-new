import { describe, expect, it } from 'vitest';
import { foldBalance, type MarkerView } from './fold';
import {
  markerId,
  readAdjustment,
  readAllocations,
  readInvoice,
  readPayment,
  type PaymentFacts,
} from './model';
import {
  billStatusOf,
  canTransition,
  paymentStateOf,
  planInvoice,
  planPayment,
  planReversal,
  type InvoiceState,
} from './plan';

const facts = (patch: Partial<PaymentFacts> = {}): PaymentFacts => ({
  type: 'customer',
  partyId: 'c1',
  distributorId: 'd1',
  amount: 1000,
  method: 'cash',
  status: 'received',
  reference: '',
  chequeNo: '',
  allocations: [],
  ...patch,
});

const invoice = (patch: Partial<InvoiceState> = {}): InvoiceState => ({
  exists: true,
  ready: true,
  kind: 'sale',
  partyType: 'customer',
  partyId: 'c1',
  total: 500,
  paid: 0,
  cancelled: false,
  ...patch,
});

const party = { exists: true, distributorId: 'd1' };

describe('paymentStateOf and billStatusOf', () => {
  it('maps paid amounts to a state', () => {
    expect(paymentStateOf(500, 0)).toBe('unpaid');
    expect(paymentStateOf(500, 200)).toBe('partial');
    expect(paymentStateOf(500, 500)).toBe('paid');
    expect(paymentStateOf(0, 0)).toBe('paid');
  });

  it('keeps bill statuses in step', () => {
    expect(billStatusOf('unpaid')).toBe('issued');
    expect(billStatusOf('partial')).toBe('part_paid');
    expect(billStatusOf('paid')).toBe('paid');
  });
});

describe('canTransition', () => {
  it('allows only the cheque life cycle', () => {
    expect(canTransition('received', 'banked')).toBe(true);
    expect(canTransition('received', 'bounced')).toBe(true);
    expect(canTransition('received', 'cancelled')).toBe(true);
    expect(canTransition('banked', 'bounced')).toBe(true);
    expect(canTransition('banked', 'cancelled')).toBe(false);
    expect(canTransition('bounced', 'received')).toBe(false);
    expect(canTransition('cancelled', 'banked')).toBe(false);
  });
});

describe('readPayment', () => {
  const valid = {
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    amount: 1500,
    method: 'cheque',
    status: 'received',
    chequeNo: '000123',
    allocations: [
      { invoiceId: 'i1', amount: 500 },
      { invoiceId: 'i1', amount: 100 },
      { invoiceId: 'bad/id', amount: 5 },
      { invoiceId: 'i2', amount: 0 },
      { invoiceId: 'i3', amount: 1.5 },
    ],
  };

  it('reads a good payment and merges repeated invoices', () => {
    const result = readPayment(valid);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.facts.allocations).toEqual([{ invoiceId: 'i1', amount: 600 }]);
  });

  it('rejects money that is not whole positive cents', () => {
    for (const amount of [0, -5, 10.5, '100', null, Number.MAX_SAFE_INTEGER]) {
      const result = readPayment({ ...valid, amount });
      expect(result.ok).toBe(false);
    }
  });

  it('rejects an unknown method, status or party type', () => {
    expect(readPayment({ ...valid, method: 'card' }).ok).toBe(false);
    expect(readPayment({ ...valid, status: 'lost' }).ok).toBe(false);
    expect(readPayment({ ...valid, type: 'supplier' }).ok).toBe(false);
  });

  it('requires a distributor payment to carry its own distributorId', () => {
    const base = { ...valid, type: 'distributor', partyId: 'd1' };
    expect(readPayment({ ...base, distributorId: 'd1' }).ok).toBe(true);
    expect(readPayment({ ...base, distributorId: 'd2' }).ok).toBe(false);
  });
});

describe('readAllocations', () => {
  it('keeps at most 50 invoices', () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({ invoiceId: `i${index}`, amount: 1 }));
    expect(readAllocations(rows)).toHaveLength(50);
  });
});

describe('readInvoice', () => {
  it('ignores types it does not handle', () => {
    expect(readInvoice({ type: 'quote' })).toBeNull();
    expect(readInvoice(undefined)).toBeNull();
  });

  it('reads a rep sale, its total and its dates', () => {
    const parsed = readInvoice({
      type: 'sale',
      customerId: 'c1',
      distributorId: 'd1',
      total: 700,
      date: '2026-12-01',
    });
    expect(parsed?.ok).toBe(true);
    if (parsed?.ok) {
      expect(parsed.facts).toMatchObject({
        kind: 'sale',
        partyType: 'customer',
        partyId: 'c1',
        total: 700,
        issueDate: '2026-12-01',
      });
    }
  });

  it('reads a distributor bill from totals.total and treats it as the distributor', () => {
    const parsed = readInvoice({
      type: 'distributor_sale',
      distributorId: 'd1',
      totals: { total: 9000 },
      status: 'cancelled',
    });
    expect(parsed?.ok).toBe(true);
    if (parsed?.ok) {
      expect(parsed.facts).toMatchObject({ kind: 'bill', partyId: 'd1', total: 9000, cancelled: true });
    }
  });

  it('rejects a sale without a usable total or customer', () => {
    expect(readInvoice({ type: 'sale', customerId: 'c1', distributorId: 'd1', total: 1.5 })?.ok).toBe(false);
    expect(readInvoice({ type: 'sale', distributorId: 'd1', total: 5 })?.ok).toBe(false);
  });
});

describe('readAdjustment', () => {
  it('reads an opening balance written by the customers module', () => {
    const parsed = readAdjustment({
      type: 'opening',
      customerId: 'c1',
      distributorId: 'd1',
      amount: 25000,
      note: 'Opening',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.facts).toMatchObject({ partyType: 'customer', partyId: 'c1', amount: 25000 });
    }
  });

  it('reads a distributor adjustment and keeps the sign', () => {
    const parsed = readAdjustment({
      type: 'correction',
      partyType: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: -300,
      reason: 'Duplicate bill',
    });
    expect(parsed.ok && parsed.facts.amount).toBe(-300);
  });

  it('rejects zero, a positive write-off and a distributor mismatch', () => {
    const base = { type: 'correction', partyType: 'distributor', partyId: 'd1', distributorId: 'd1' };
    expect(readAdjustment({ ...base, amount: 0 }).ok).toBe(false);
    expect(readAdjustment({ ...base, type: 'write_off', amount: 100 }).ok).toBe(false);
    expect(readAdjustment({ ...base, distributorId: 'd2', amount: 100 }).ok).toBe(false);
  });
});

describe('planPayment', () => {
  it('lowers the balance by the whole amount and clamps allocations to what is due', () => {
    const plan = planPayment({
      facts: facts({
        amount: 1000,
        allocations: [
          { invoiceId: 'a', amount: 800 },
          { invoiceId: 'b', amount: 800 },
        ],
      }),
      party,
      invoices: new Map([
        ['a', invoice({ total: 500, paid: 100 })],
        ['b', invoice({ total: 900 })],
      ]),
    });
    expect(plan.kind).toBe('apply');
    if (plan.kind !== 'apply') return;
    expect(plan.effect).toBe(-1000);
    // a owes 400 (800 asked), then b gets what is left of the 1000.
    expect(plan.allocations.map((a) => [a.invoiceId, a.amount])).toEqual([
      ['a', 400],
      ['b', 600],
    ]);
    expect(plan.updates[0]).toMatchObject({ invoiceId: 'a', paidAmount: 500, balanceDue: 0, paymentState: 'paid' });
    expect(plan.updates[1]).toMatchObject({ invoiceId: 'b', paidAmount: 600, balanceDue: 300, paymentState: 'partial' });
    expect(plan.unallocated).toBe(0);
  });

  it('keeps the rest on account when allocations are smaller than the payment', () => {
    const plan = planPayment({
      facts: facts({ amount: 1000, allocations: [{ invoiceId: 'a', amount: 300 }] }),
      party,
      invoices: new Map([['a', invoice({ total: 500 })]]),
    });
    expect(plan.kind === 'apply' && plan.unallocated).toBe(700);
  });

  it('holds an allocation pending when the invoice is not there or not ready', () => {
    const plan = planPayment({
      facts: facts({
        amount: 400,
        allocations: [
          { invoiceId: 'late', amount: 250 },
          { invoiceId: 'unready', amount: 400 },
        ],
      }),
      party,
      invoices: new Map([['unready', invoice({ ready: false })]]),
    });
    expect(plan.kind).toBe('apply');
    if (plan.kind !== 'apply') return;
    expect(plan.allocations).toEqual([
      { invoiceId: 'late', requested: 250, amount: 250, status: 'pending' },
      { invoiceId: 'unready', requested: 400, amount: 150, status: 'pending' },
    ]);
    expect(plan.pending).toBe(400);
    expect(plan.updates).toEqual([]);
  });

  it('skips invoices of another customer, cancelled ones and returns', () => {
    const plan = planPayment({
      facts: facts({
        allocations: [
          { invoiceId: 'other', amount: 100 },
          { invoiceId: 'cancelled', amount: 100 },
          { invoiceId: 'return', amount: 100 },
        ],
      }),
      party,
      invoices: new Map([
        ['other', invoice({ partyId: 'c2' })],
        ['cancelled', invoice({ cancelled: true })],
        ['return', invoice({ kind: 'return' })],
      ]),
    });
    expect(plan.kind === 'apply' && plan.allocations).toEqual([]);
    expect(plan.kind === 'apply' && plan.unallocated).toBe(1000);
  });

  it('pays distributor bills, not rep sales', () => {
    const plan = planPayment({
      facts: facts({
        type: 'distributor',
        partyId: 'd1',
        allocations: [
          { invoiceId: 'bill', amount: 400 },
          { invoiceId: 'sale', amount: 400 },
        ],
      }),
      party: { exists: true, distributorId: '' },
      invoices: new Map([
        ['bill', invoice({ kind: 'bill', partyType: 'distributor', partyId: 'd1', total: 900 })],
        ['sale', invoice({ partyId: 'd1' })],
      ]),
    });
    expect(plan.kind === 'apply' && plan.allocations.map((a) => a.invoiceId)).toEqual(['bill']);
  });

  it('rejects a payment for a missing party or another distributor’s customer', () => {
    expect(planPayment({ facts: facts(), party: { exists: false, distributorId: '' }, invoices: new Map() }))
      .toEqual({ kind: 'reject', reason: 'party_missing' });
    expect(planPayment({ facts: facts(), party: { exists: true, distributorId: 'd2' }, invoices: new Map() }))
      .toEqual({ kind: 'reject', reason: 'distributor_mismatch' });
  });

  it('ignores a payment that is already bounced or cancelled', () => {
    for (const status of ['bounced', 'cancelled'] as const) {
      expect(planPayment({ facts: facts({ status }), party, invoices: new Map() }).kind).toBe('ignore');
    }
  });
});

describe('planInvoice', () => {
  const sale = (patch: Record<string, unknown> = {}) => {
    const parsed = readInvoice({
      type: 'sale',
      customerId: 'c1',
      distributorId: 'd1',
      total: 800,
      date: '2026-12-01',
      ...patch,
    });
    if (!parsed?.ok) throw new Error('bad test invoice');
    return parsed.facts;
  };
  const owner = { exists: true, distributorId: 'd1', creditDays: 14 };

  it('raises the balance and starts with the whole total due', () => {
    const plan = planInvoice({ facts: sale(), party: owner, pending: [] });
    expect(plan).toMatchObject({
      kind: 'apply',
      effect: 800,
      paidAmount: 0,
      balanceDue: 800,
      paymentState: 'unpaid',
      dueDate: '2026-12-15',
    });
  });

  it('keeps a due date the invoice already has', () => {
    const plan = planInvoice({ facts: sale({ dueDate: '2026-12-31' }), party: owner, pending: [] });
    expect(plan.kind === 'apply' && plan.dueDate).toBe('2026-12-31');
  });

  it('lowers the balance for a return and takes no payment', () => {
    const parsed = readInvoice({ type: 'return', customerId: 'c1', distributorId: 'd1', total: 300 });
    if (!parsed?.ok) throw new Error('bad');
    const plan = planInvoice({ facts: parsed.facts, party: owner, pending: [] });
    expect(plan).toMatchObject({ kind: 'apply', effect: -300, balanceDue: 0, paymentState: null });
  });

  it('applies payments that were waiting, up to what is owed', () => {
    const plan = planInvoice({
      facts: sale(),
      party: owner,
      pending: [
        { id: 'p1_i', partyType: 'customer', partyId: 'c1', amount: 500 },
        { id: 'p2_i', partyType: 'customer', partyId: 'c1', amount: 500 },
        { id: 'p3_i', partyType: 'customer', partyId: 'someone-else', amount: 100 },
      ],
    });
    expect(plan.kind).toBe('apply');
    if (plan.kind !== 'apply') return;
    expect(plan.paidAmount).toBe(800);
    expect(plan.balanceDue).toBe(0);
    expect(plan.paymentState).toBe('paid');
    expect(plan.pending).toEqual([
      { id: 'p1_i', applied: 500, status: 'applied' },
      { id: 'p2_i', applied: 300, status: 'applied' },
      { id: 'p3_i', applied: 0, status: 'void' },
    ]);
  });

  it('rejects an invoice for a customer of another distributor and ignores void ones', () => {
    expect(planInvoice({ facts: sale(), party: { ...owner, distributorId: 'd2' }, pending: [] }))
      .toEqual({ kind: 'reject', reason: 'distributor_mismatch' });
    expect(planInvoice({ facts: sale({ status: 'void' }), party: owner, pending: [] }).kind).toBe('ignore');
  });

  it('leaves a distributor bill’s balance to the function that issued it', () => {
    const parsed = readInvoice({
      type: 'distributor_sale',
      distributorId: 'd1',
      totals: { total: 5000 },
      issueDate: '2026-12-01',
    });
    if (!parsed?.ok) throw new Error('bad');
    const plan = planInvoice({
      facts: parsed.facts,
      party: { exists: true, distributorId: '', creditDays: 0 },
      pending: [{ id: 'p_b', partyType: 'distributor', partyId: 'd1', amount: 2000 }],
    });
    expect(plan).toMatchObject({ kind: 'apply', effect: 0, paidAmount: 2000, balanceDue: 3000 });
  });
});

describe('planReversal', () => {
  it('gives the party and the invoices back what the payment took', () => {
    const plan = planReversal({
      effect: -1000,
      allocations: [
        { id: 'p_a', invoiceId: 'a', amount: 400, status: 'applied' },
        { id: 'p_b', invoiceId: 'b', amount: 100, status: 'pending' },
        { id: 'p_c', invoiceId: 'c', amount: 100, status: 'void' },
      ],
      invoices: new Map([['a', invoice({ total: 500, paid: 500 })]]),
    });
    expect(plan.balanceDelta).toBe(1000);
    expect(plan.allocationIds).toEqual(['p_a', 'p_b']);
    expect(plan.updates).toEqual([
      { invoiceId: 'a', kind: 'sale', paidAmount: 100, balanceDue: 400, paymentState: 'partial' },
    ]);
  });

  it('never takes a paid amount below zero or touches a cancelled invoice', () => {
    const plan = planReversal({
      effect: -50,
      allocations: [
        { id: 'p_a', invoiceId: 'a', amount: 999, status: 'applied' },
        { id: 'p_x', invoiceId: 'x', amount: 10, status: 'applied' },
      ],
      invoices: new Map([
        ['a', invoice({ total: 500, paid: 100 })],
        ['x', invoice({ cancelled: true, paid: 10 })],
      ]),
    });
    expect(plan.updates.map((u) => [u.invoiceId, u.paidAmount])).toEqual([['a', 0]]);
  });
});

describe('foldBalance', () => {
  const applied = (effect: number, extra: Partial<MarkerView> = {}): MarkerView => ({
    status: 'applied',
    reversed: false,
    effect,
    reversalEffect: 0,
    ...extra,
  });

  it('adds sales and adjustments, subtracts returns and payments, leaves out reversed payments', () => {
    const result = foldBalance({
      invoices: [
        { id: 's1', data: { type: 'sale', customerId: 'c1', distributorId: 'd1', total: 1000 } },
        { id: 'r1', data: { type: 'return', customerId: 'c1', distributorId: 'd1', total: 200 } },
      ],
      payments: [
        { id: 'p1', data: { type: 'customer', partyId: 'c1', distributorId: 'd1', amount: 300, method: 'cash' } },
        { id: 'p2', data: { type: 'customer', partyId: 'c1', distributorId: 'd1', amount: 400, method: 'cheque', status: 'bounced' } },
      ],
      adjustments: [
        { id: 'a1', data: { type: 'opening', customerId: 'c1', distributorId: 'd1', amount: 5000 } },
      ],
      markers: new Map([
        [markerId('invoice', 's1'), applied(1000)],
        [markerId('invoice', 'r1'), applied(-200)],
        [markerId('payment', 'p1'), applied(-300)],
        [markerId('payment', 'p2'), applied(-400, { reversed: true, reversalEffect: 400 })],
        [markerId('adjustment', 'a1'), applied(5000)],
      ]),
    });
    expect(result).toEqual({ balance: 5000 + 1000 - 200 - 300, unprocessed: 0, mismatches: 0 });
  });

  it('counts a distributor bill unless it is cancelled, without needing a marker', () => {
    const result = foldBalance({
      invoices: [
        { id: 'b1', data: { type: 'distributor_sale', distributorId: 'd1', totals: { total: 900 } } },
        { id: 'b2', data: { type: 'distributor_sale', distributorId: 'd1', totals: { total: 700 }, status: 'cancelled' } },
      ],
      payments: [],
      adjustments: [],
      markers: new Map(),
    });
    expect(result.balance).toBe(900);
  });

  it('leaves out documents that have no marker yet and says so', () => {
    const result = foldBalance({
      invoices: [{ id: 's1', data: { type: 'sale', customerId: 'c1', distributorId: 'd1', total: 1000 } }],
      payments: [],
      adjustments: [],
      markers: new Map(),
    });
    expect(result).toEqual({ balance: 0, unprocessed: 1, mismatches: 0 });
  });

  it('leaves out rejected documents and flags a marker that disagrees with its document', () => {
    const result = foldBalance({
      invoices: [{ id: 's1', data: { type: 'sale', customerId: 'c1', distributorId: 'd1', total: 1000 } }],
      payments: [
        { id: 'p1', data: { type: 'customer', partyId: 'c1', distributorId: 'd1', amount: 300, method: 'cash' } },
      ],
      adjustments: [],
      markers: new Map([
        [markerId('invoice', 's1'), applied(999)],
        [markerId('payment', 'p1'), { status: 'rejected', reversed: false, effect: 0, reversalEffect: 0 }],
      ]),
    });
    expect(result.balance).toBe(1000);
    expect(result.mismatches).toBe(1);
  });
});
