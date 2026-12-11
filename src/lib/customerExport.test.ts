import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { customersCsvRows } from './customerExport';
import { parseCustomer } from './customers';

describe('customersCsvRows', () => {
  it('writes a header and one row per customer with plain decimal money', () => {
    const customer = parseCustomer('c1', {
      code: 'S1',
      name: 'Perera, Stores',
      phones: ['+94771234567', '+94112345678'],
      routeId: 'r1',
      repId: 'rep1',
      distributorId: 'd1',
      creditLimit: 5_000_050,
      balance: 123_456,
    });
    const rows = customersCsvRows([customer], {
      routes: new Map([['r1', 'North']]),
      reps: new Map([['rep1', 'Amal']]),
      distributors: new Map([['d1', 'Dist One']]),
    });
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual([
      'S1',
      'Perera, Stores',
      '',
      '0771234567 / 0112345678',
      '',
      'North',
      'Amal',
      'Dist One',
      '50000.50',
      '1234.56',
      '',
      'Active',
    ]);
    expect(toCsv(rows)).toContain('"Perera, Stores"');
  });
});
