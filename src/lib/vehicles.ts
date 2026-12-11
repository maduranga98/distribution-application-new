/**
 * Vehicles: types, reading documents and form validation. A vehicle is also a
 * stock location: its locationId is its document id and locationType is 'vehicle'.
 */

import { z } from 'zod';
import { isRecord, readBool, readInt, readText } from './readers';

export const VEHICLE_TYPES = [
  'lorry',
  'van',
  'pickup',
  'threeWheeler',
  'motorbike',
  'other',
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

/** Capacity in kilograms: whole numbers up to 100 tonnes. */
export const MAX_CAPACITY_KG = 100_000;

export type Vehicle = {
  id: string;
  registrationNo: string;
  type: VehicleType;
  capacityKg: number;
  distributorId: string | null;
  repId: string | null;
  locationType: 'vehicle';
  /** The stock location id: the vehicle's document id. */
  locationId: string;
  active: boolean;
};

export function isVehicleType(value: unknown): value is VehicleType {
  return typeof value === 'string' && (VEHICLE_TYPES as readonly string[]).includes(value);
}

/** Upper-cases and collapses spaces: ' wp  cab-1234 ' becomes 'WP CAB-1234'. */
export function normalizeRegistration(input: string): string {
  return input.trim().replace(/\s+/g, ' ').toUpperCase();
}

/** Comparison key that ignores spaces and dashes: 'WP CAB-1234' equals 'WPCAB1234'. */
function registrationKey(input: string): string {
  return normalizeRegistration(input).replace(/[\s-]/g, '');
}

export function parseVehicle(id: string, data: unknown): Vehicle {
  const source = isRecord(data) ? data : {};
  const type = source.type;
  return {
    id,
    registrationNo: readText(source, 'registrationNo'),
    type: isVehicleType(type) ? type : 'other',
    capacityKg: readInt(source, 'capacityKg', 0),
    distributorId: readText(source, 'distributorId') || null,
    repId: readText(source, 'repId') || null,
    locationType: 'vehicle',
    locationId: readText(source, 'locationId') || id,
    active: readBool(source, 'active', true),
  };
}

export function sortVehicles(vehicles: readonly Vehicle[]): Vehicle[] {
  return [...vehicles].sort((a, b) => a.registrationNo.localeCompare(b.registrationNo));
}

/** Whether another vehicle already has this registration (ignoring case, spaces and dashes). */
export function findRegistrationConflict(
  registrationNo: string,
  vehicles: readonly Pick<Vehicle, 'id' | 'registrationNo'>[],
  exceptId: string | null,
): boolean {
  const wanted = registrationKey(registrationNo);
  if (wanted === '') return false;
  return vehicles.some(
    (vehicle) => vehicle.id !== exceptId && registrationKey(vehicle.registrationNo) === wanted,
  );
}

export type VehicleFormValues = {
  registrationNo: string;
  type: VehicleType;
  capacityKg: number | null;
  distributorId: string;
  /** The assigned rep's uid, or '' for none. Saved through the assignVehicle function. */
  repId: string;
  active: boolean;
};

export function emptyVehicleValues(distributorId = ''): VehicleFormValues {
  return {
    registrationNo: '',
    type: 'lorry',
    capacityKg: null,
    distributorId,
    repId: '',
    active: true,
  };
}

export function vehicleToFormValues(vehicle: Vehicle): VehicleFormValues {
  return {
    registrationNo: vehicle.registrationNo,
    type: vehicle.type,
    capacityKg: vehicle.capacityKg,
    distributorId: vehicle.distributorId ?? '',
    repId: vehicle.repId ?? '',
    active: vehicle.active,
  };
}

export const vehicleFormSchema = z.object({
  registrationNo: z
    .string({ error: 'team.error.required' })
    .trim()
    .min(2, { error: 'team.error.required' })
    .max(20, { error: 'team.error.tooLong' }),
  type: z.enum(VEHICLE_TYPES),
  capacityKg: z
    .number({ error: 'team.error.capacity' })
    .int({ error: 'team.error.capacity' })
    .min(1, { error: 'team.error.capacity' })
    .max(MAX_CAPACITY_KG, { error: 'team.error.capacity' }),
  distributorId: z.string().min(1, { error: 'team.error.required' }),
  repId: z.string(),
  active: z.boolean(),
});

/** The vehicle fields a client writes. The assigned rep is not among them. */
export type VehicleWrite = {
  registrationNo: string;
  type: VehicleType;
  capacityKg: number;
  distributorId: string;
  active: boolean;
};

export function toVehicleWrite(values: {
  registrationNo: string;
  type: VehicleType;
  capacityKg: number;
  distributorId: string;
  active: boolean;
}): VehicleWrite {
  return {
    registrationNo: normalizeRegistration(values.registrationNo),
    type: values.type,
    capacityKg: values.capacityKg,
    distributorId: values.distributorId,
    active: values.active,
  };
}
