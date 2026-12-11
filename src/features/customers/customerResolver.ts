import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { customerSchema, type CustomerFormValues } from '../../lib/customers';

/** Validates the customer form with its Zod schema; the first issue per field is shown. */
export const customerResolver: Resolver<CustomerFormValues> = (values) => {
  const result = customerSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<CustomerFormValues> };
};
