/**
 * Routes: types, reading documents, form validation, and the pure parts of
 * reordering the customers on a route (routeOrder is 1-based).
 */

import { z } from 'zod';
import { isRecord, readBool, readInt, readText } from './readers';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,9}$/;

export type Route = {
  id: string;
  name: string;
  code: string;
  distributorId: string | null;
  area: string;
  repIds: string[];
  visitDays: Weekday[];
  active: boolean;
};

export function isWeekday(value: unknown): value is Weekday {
  return typeof value === 'string' && (WEEKDAYS as readonly string[]).includes(value);
}

function readStrings(source: Record<string, unknown>, key: string): string[] {
  const value = source[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

export function parseRoute(id: string, data: unknown): Route {
  const source = isRecord(data) ? data : {};
  const days = readStrings(source, 'visitDays').filter(isWeekday);
  return {
    id,
    name: readText(source, 'name'),
    code: readText(source, 'code'),
    distributorId: readText(source, 'distributorId') || null,
    area: readText(source, 'area'),
    repIds: readStrings(source, 'repIds'),
    visitDays: WEEKDAYS.filter((day) => days.includes(day)),
    active: readBool(source, 'active', true),
  };
}

export function sortRoutes(routes: readonly Route[]): Route[] {
  return [...routes].sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

/** Whether another route already uses this code (case-insensitive). */
export function findRouteCodeConflict(
  code: string,
  routes: readonly Pick<Route, 'id' | 'code'>[],
  exceptId: string | null,
): boolean {
  const wanted = code.trim().toUpperCase();
  if (wanted === '') return false;
  return routes.some((route) => route.id !== exceptId && route.code.toUpperCase() === wanted);
}

const AUTO_CODE = /^R(\d{1,9})$/i;

/** The code of a new route: one above the highest R-number in use (R001, R002, ...). */
export function nextRouteCode(routes: readonly Pick<Route, 'code'>[]): string {
  const highest = routes.reduce(
    (max, route) => Math.max(max, Number(AUTO_CODE.exec(route.code)?.[1] ?? 0)),
    0,
  );
  return `R${String(highest + 1).padStart(3, '0')}`;
}

/** Routes a rep is assigned to. */
export function routeIdsForRep(routes: readonly Route[], repId: string): string[] {
  return routes.filter((route) => route.repIds.includes(repId)).map((route) => route.id);
}

export type RouteFormValues = {
  name: string;
  code: string;
  distributorId: string;
  area: string;
  repIds: string[];
  visitDays: Weekday[];
  active: boolean;
};

export function emptyRouteValues(distributorId = ''): RouteFormValues {
  return { name: '', code: '', distributorId, area: '', repIds: [], visitDays: [], active: true };
}

export function routeToFormValues(route: Route): RouteFormValues {
  return {
    name: route.name,
    code: route.code,
    distributorId: route.distributorId ?? '',
    area: route.area,
    repIds: [...route.repIds],
    visitDays: [...route.visitDays],
    active: route.active,
  };
}

export const routeFormSchema = z.object({
  name: z
    .string({ error: 'team.error.required' })
    .trim()
    .min(1, { error: 'team.error.required' })
    .max(80, { error: 'team.error.tooLong' }),
  code: z
    .string({ error: 'team.error.required' })
    .trim()
    .toUpperCase()
    .regex(CODE_PATTERN, { error: 'team.error.routeCode' }),
  distributorId: z.string().min(1, { error: 'team.error.required' }),
  area: z.string().trim().max(80, { error: 'team.error.tooLong' }),
  repIds: z.array(z.string()),
  visitDays: z.array(z.enum(WEEKDAYS)).min(1, { error: 'team.error.visitDays' }),
  active: z.boolean(),
});

// ------------------------------------------------------- customers on a route

export type RouteCustomer = {
  id: string;
  name: string;
  address: string;
  /** 1-based position on the route; null when never ordered. */
  routeOrder: number | null;
};

export function parseRouteCustomer(id: string, data: unknown): RouteCustomer {
  const source = isRecord(data) ? data : {};
  const order = readInt(source, 'routeOrder', 0);
  return {
    id,
    name: readText(source, 'name'),
    address: readText(source, 'address'),
    routeOrder: order > 0 ? order : null,
  };
}

/** By routeOrder (customers never ordered go last), then by name. */
export function sortRouteCustomers(customers: readonly RouteCustomer[]): RouteCustomer[] {
  return [...customers].sort((a, b) => {
    const left = a.routeOrder ?? Number.MAX_SAFE_INTEGER;
    const right = b.routeOrder ?? Number.MAX_SAFE_INTEGER;
    return left - right || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

/** A copy of the list with the item at `from` moved to `to`. Out-of-range moves change nothing. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items];
  if (from === to || from < 0 || to < 0 || from >= copy.length || to >= copy.length) return copy;
  const [moved] = copy.splice(from, 1);
  if (moved === undefined) return copy;
  copy.splice(to, 0, moved);
  return copy;
}

export type RouteOrderUpdate = { id: string; routeOrder: number };

/**
 * The writes that make `ordered` the route's order: 1, 2, 3, ... for every
 * customer whose stored routeOrder differs. Nothing for a customer already in place.
 */
export function routeOrderUpdates(
  ordered: readonly RouteCustomer[],
  stored: readonly RouteCustomer[],
): RouteOrderUpdate[] {
  const current = new Map(stored.map((customer) => [customer.id, customer.routeOrder]));
  const updates: RouteOrderUpdate[] = [];
  ordered.forEach((customer, index) => {
    const routeOrder = index + 1;
    if (current.get(customer.id) !== routeOrder) updates.push({ id: customer.id, routeOrder });
  });
  return updates;
}
