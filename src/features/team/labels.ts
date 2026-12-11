import type { Role } from '../../lib/access';
import { t, type MessageKey } from '../../lib/i18n';
import type { Weekday } from '../../lib/routes';
import type { VehicleType } from '../../lib/vehicles';

export function roleLabel(role: Role): string {
  return t(`team.role.${role}` as MessageKey);
}

export function weekdayLabel(day: Weekday): string {
  return t(`team.day.${day}` as MessageKey);
}

export function vehicleTypeLabel(type: VehicleType): string {
  return t(`team.vehicleType.${type}` as MessageKey);
}
