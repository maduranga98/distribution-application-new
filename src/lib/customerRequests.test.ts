import { describe, expect, it } from 'vitest';
import { isCompleteCustomer } from './customers';
import { parseCustomerRequest, parseDraft, rejectSchema, sortQueue } from './customerRequests';

const defaults = { creditDays: 21 };

describe('parseDraft', () => {
  it('turns a rep’s draft into form values with local phones and text coordinates', () => {
    const draft = parseDraft(
      {
        name: 'New Shop',
        phones: ['+94771234567', '+94112345678'],
        latitude: 6.9271,
        longitude: 79.8612,
        creditLimit: 500000,
        customerType: 'pharmacy',
      },
      defaults,
    );
    expect(draft).toMatchObject({
      name: 'New Shop',
      phone: '0771234567',
      phone2: '0112345678',
      latitude: '6.9271',
      longitude: '79.8612',
      creditLimit: 500000,
      creditDays: 21,
      customerType: 'pharmacy',
      active: true,
    });
  });

  it('survives a nearly empty draft', () => {
    const draft = parseDraft(undefined, defaults);
    expect(draft.name).toBe('');
    expect(draft.customerType).toBe('retail');
    expect(isCompleteCustomer(draft)).toBe(false);
  });

  it('is incomplete without a code and complete once one is added', () => {
    const draft = parseDraft({ name: 'Shop', phone: '0771234567' }, defaults);
    expect(isCompleteCustomer(draft)).toBe(false);
    expect(isCompleteCustomer({ ...draft, code: 'new-1' })).toBe(true);
  });
});

describe('parseCustomerRequest', () => {
  it('reads a pending request and assigns the shop to the rep who made it', () => {
    const request = parseCustomerRequest(
      'q1',
      {
        status: 'pending_approval',
        distributorId: 'd1',
        repId: 'rep1',
        repName: 'Amal',
        draft: { name: 'Shop', code: 'x1', phone: '0771234567' },
      },
      defaults,
    );
    expect(request).toMatchObject({
      status: 'pending_approval',
      distributorId: 'd1',
      repName: 'Amal',
      customerId: '',
    });
    expect(request.draft.repId).toBe('rep1');
    expect(request.draft.code).toBe('X1');
  });

  it('treats an unknown status as pending so it is never lost from the queue', () => {
    expect(parseCustomerRequest('q', { status: 'weird' }, defaults).status).toBe(
      'pending_approval',
    );
  });
});

describe('sortQueue', () => {
  it('works oldest first', () => {
    const make = (id: string, at: string) =>
      parseCustomerRequest(id, { createdAt: new Date(at) }, defaults);
    const sorted = sortQueue([make('b', '2026-12-02'), make('a', '2026-12-01')]);
    expect(sorted.map((request) => request.id)).toEqual(['a', 'b']);
  });
});

describe('rejectSchema', () => {
  it('needs a reason of at least three characters', () => {
    expect(rejectSchema.safeParse({ reason: '' }).success).toBe(false);
    expect(rejectSchema.safeParse({ reason: 'no' }).success).toBe(false);
    expect(rejectSchema.safeParse({ reason: '  Duplicate shop  ' })).toMatchObject({
      success: true,
      data: { reason: 'Duplicate shop' },
    });
    expect(rejectSchema.safeParse({ reason: 'x'.repeat(301) }).success).toBe(false);
  });
});
