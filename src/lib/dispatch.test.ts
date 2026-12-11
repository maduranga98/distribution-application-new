import { describe, expect, it } from 'vitest';
import { validateDispatch, type DispatchValues } from './dispatch';

const today = '2026-12-11';
const valid: DispatchValues = {
  vehicleNo: 'WP CAB-1234',
  driverName: 'Nimal',
  driverPhone: '0771234567',
  expectedDate: '2026-12-12',
  note: '',
};

describe('validateDispatch', () => {
  it('accepts a complete form, with the note optional', () => {
    expect(validateDispatch(valid, today)).toEqual({});
    expect(validateDispatch({ ...valid, driverPhone: '+94771234567' }, today)).toEqual({});
    expect(validateDispatch({ ...valid, expectedDate: today }, today)).toEqual({});
  });

  it('asks for every required field', () => {
    const errors = validateDispatch(
      { vehicleNo: ' ', driverName: '', driverPhone: '', expectedDate: '', note: '' },
      today,
    );
    expect(Object.keys(errors).sort()).toEqual([
      'driverName',
      'driverPhone',
      'expectedDate',
      'vehicleNo',
    ]);
  });

  it('rejects a bad phone and a past or malformed date', () => {
    expect(validateDispatch({ ...valid, driverPhone: '0112345678' }, today).driverPhone).toBe(
      'orders.dispatch.phoneInvalid',
    );
    expect(validateDispatch({ ...valid, expectedDate: '2026-12-10' }, today).expectedDate).toBe(
      'orders.dispatch.dateInvalid',
    );
    expect(validateDispatch({ ...valid, expectedDate: '2026-13-40' }, today).expectedDate).toBe(
      'orders.dispatch.dateInvalid',
    );
  });
});
