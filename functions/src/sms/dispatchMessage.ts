import { formatCents } from '../billing/notice';
import { DEFAULT_SMS_TEMPLATE, renderSmsTemplate, type SmsValues } from './template';

/** "11 Dec 2026" in Colombo time, the same shape the dashboard shows. */
export function formatColomboDate(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Colombo',
  }).format(date);
}

export type DispatchFacts = {
  distributorName: string;
  orderNo: string;
  billNo: string;
  /** Bill total in integer LKR cents. */
  total: number;
  dispatchedAt: Date;
  vehicleNo: string;
};

export function dispatchValues(facts: DispatchFacts): SmsValues {
  return {
    distributorName: facts.distributorName,
    orderNo: facts.orderNo,
    billNo: facts.billNo,
    amount: formatCents(facts.total),
    dispatchDate: formatColomboDate(facts.dispatchedAt),
    vehicleNo: facts.vehicleNo,
  };
}

/** The company's template (the default when none is set) with the dispatch facts filled in. */
export function renderDispatchSms(
  template: string,
  facts: DispatchFacts,
): { template: string; text: string } {
  const used = template.trim() === '' ? DEFAULT_SMS_TEMPLATE : template.trim();
  return { template: used, text: renderSmsTemplate(used, dispatchValues(facts)) };
}
