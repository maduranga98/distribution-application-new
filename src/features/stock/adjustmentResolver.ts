import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { adjustmentSchema, type AdjustmentValues } from '../../lib/stock';

/** Validates the adjustment form with its Zod schema; the first issue per field is shown. */
export const adjustmentResolver: Resolver<AdjustmentValues> = (values) => {
  const result = adjustmentSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<AdjustmentValues> };
};
