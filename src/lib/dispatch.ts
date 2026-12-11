import { isDateString } from './dates';
import { parseLkMobile } from './distributors';
import type { MessageKey } from './i18n';

export type DispatchValues = {
  vehicleNo: string;
  driverName: string;
  driverPhone: string;
  /** YYYY-MM-DD. */
  expectedDate: string;
  note: string;
};

export type DispatchErrors = Partial<Record<keyof DispatchValues, MessageKey>>;

/**
 * What is wrong with the dispatch form, as message keys; empty when it can be
 * sent. The driver's phone may be typed 07XXXXXXXX or +947XXXXXXXX, and the
 * expected delivery date may not be in the past (Colombo `today`).
 */
export function validateDispatch(values: DispatchValues, today: string): DispatchErrors {
  const errors: DispatchErrors = {};
  if (values.vehicleNo.trim() === '') errors.vehicleNo = 'orders.dispatch.required';
  if (values.driverName.trim() === '') errors.driverName = 'orders.dispatch.required';
  if (values.driverPhone.trim() === '') errors.driverPhone = 'orders.dispatch.required';
  else if (parseLkMobile(values.driverPhone, true) === null)
    errors.driverPhone = 'orders.dispatch.phoneInvalid';
  if (values.expectedDate === '') errors.expectedDate = 'orders.dispatch.required';
  else if (!isDateString(values.expectedDate) || values.expectedDate < today)
    errors.expectedDate = 'orders.dispatch.dateInvalid';
  return errors;
}
