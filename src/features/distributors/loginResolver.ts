import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { loginSchema, type LoginFormValues } from '../../lib/distributors';

/** Validates the create-login form with its Zod schema; the first issue per field is shown. */
export const loginResolver: Resolver<LoginFormValues> = (values) => {
  const result = loginSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<LoginFormValues> };
};
