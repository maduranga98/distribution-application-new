import { describe, expect, it } from 'vitest';
import {
  findUnknownCreditPlaceholders,
  previewReminders,
  renderCreditReminder,
  type ReminderShop,
} from './creditReminder';

const shop = (over: Partial<ReminderShop> = {}): ReminderShop => ({
  id: 's1',
  name: 'Perera Stores',
  distributorName: 'Kandy Dist',
  balance: 1_250_000,
  hasNumber: true,
  ...over,
});

describe('renderCreditReminder', () => {
  it('fills the placeholders and leaves unknown ones as written', () => {
    expect(
      renderCreditReminder('Hi {customerName}, {amount} to {distributorName} {x}', {
        customerName: 'Perera Stores',
        distributorName: 'Kandy Dist',
        balance: 1_250_000,
      }),
    ).toBe('Hi Perera Stores, Rs. 12,500.00 to Kandy Dist {x}');
  });

  it('falls back to the default text for an empty template', () => {
    const text = renderCreditReminder('  ', {
      customerName: 'A',
      distributorName: 'B',
      balance: 100,
    });
    expect(text).toBe(
      'Dear A, your balance with B is Rs. 1.00. Please arrange payment. Thank you.',
    );
  });

  it('names the placeholders it does not know', () => {
    expect(findUnknownCreditPlaceholders('{customerName} {orderNo} {orderNo} {vehicleNo}')).toEqual(
      ['orderNo', 'vehicleNo'],
    );
  });
});

describe('previewReminders cost arithmetic', () => {
  const template = 'Dear {customerName}, you owe {amount}.';

  it('charges parts times the rate for each message and adds them up', () => {
    const preview = previewReminders(template, [shop(), shop({ id: 's2', name: 'B' })], 58);
    expect(preview.messages).toBe(2);
    expect(preview.parts).toBe(2);
    expect(preview.cost).toBe(116);
    expect(preview.rows.map((row) => row.cost)).toEqual([58, 58]);
  });

  it('counts a long message as several parts', () => {
    const long = `${'x'.repeat(170)} {customerName}`;
    const preview = previewReminders(long, [shop()], 58);
    expect(preview.rows[0]?.parts).toBe(2);
    expect(preview.cost).toBe(116);
  });

  it('counts unicode text at 70 characters per part', () => {
    const sinhala = `${'අ'.repeat(75)}`;
    const preview = previewReminders(sinhala, [shop()], 60);
    expect(preview.rows[0]?.parts).toBe(2);
    expect(preview.cost).toBe(120);
  });

  it('skips shops that owe nothing or have no usable number, and does not charge for them', () => {
    const preview = previewReminders(
      template,
      [
        shop(),
        shop({ id: 'z', balance: 0 }),
        shop({ id: 'n', hasNumber: false }),
        shop({ id: 'c', balance: -5 }),
      ],
      58,
    );
    expect(preview.messages).toBe(1);
    expect(preview.cost).toBe(58);
    expect(preview.skipped).toEqual([
      { id: 'z', name: 'Perera Stores', reason: 'no_balance' },
      { id: 'n', name: 'Perera Stores', reason: 'no_number' },
      { id: 'c', name: 'Perera Stores', reason: 'no_balance' },
    ]);
  });

  it('costs nothing at a rate of zero and for an empty list', () => {
    expect(previewReminders(template, [shop()], 0).cost).toBe(0);
    expect(previewReminders(template, [], 58)).toMatchObject({ messages: 0, parts: 0, cost: 0 });
  });
});
