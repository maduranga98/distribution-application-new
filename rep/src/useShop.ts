import { useParams } from 'react-router-dom';
import type { Customer } from '../../src/lib/customers';
import { useRep } from './context';

export function useShop(): Customer | null {
  const { shopId } = useParams();
  const { data } = useRep();
  return data.customers.find((c) => c.id === shopId) ?? null;
}

/** Why the rep cannot write sales or payments right now, if they cannot. */
export function useEntryBlock(needsVehicle: boolean) {
  const { rep, data } = useRep();
  const { attendanceRequired } = data.company.settings;
  if (data.closing && data.closing.status !== 'rejected') return 'repApp.bill.dayClosed' as const;
  if (needsVehicle && !rep.vehicleId) return 'repApp.bill.needVehicle' as const;
  if (attendanceRequired && !data.checkedIn) return 'repApp.bill.checkInFirst' as const;
  return null;
}
