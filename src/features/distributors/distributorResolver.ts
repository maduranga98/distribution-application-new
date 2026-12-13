import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import {
  contactSchema,
  distributorSchema,
  type DistributorFormValues,
} from '../../lib/distributors';

type Issues = { path: PropertyKey[]; code: string; message: string }[];

/** The first issue per field, in the shape react-hook-form expects. */
function toErrors(issues: Issues): FieldErrors<DistributorFormValues> {
  const errors: Record<string, FieldError> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return errors as unknown as FieldErrors<DistributorFormValues>;
}

/** Validates the distributor form with its Zod schema; the first issue per field is shown. */
export const distributorResolver: Resolver<DistributorFormValues> = (values) => {
  const result = distributorSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  return { values: {}, errors: toErrors(result.error.issues) };
};

/**
 * The limited form a distributor sees on its own profile. Only phone, SMS number,
 * email, address and notes are validated; the other fields are not shown and
 * updateOwnContact never writes them.
 */
export const contactResolver: Resolver<DistributorFormValues> = (values) => {
  const result = contactSchema.safeParse(values);
  if (result.success) return { values: { ...values, ...result.data }, errors: {} };
  return { values: {}, errors: toErrors(result.error.issues) };
};
