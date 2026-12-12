import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { wizardErrors, type WizardValues } from '../../lib/platform';

/** Validates the create-company wizard; each field shows its first problem (a message key). */
export const wizardResolver: Resolver<WizardValues> = (values) => {
  const problems = wizardErrors(values);
  const fields = Object.keys(problems) as (keyof WizardValues)[];
  if (fields.length === 0) return { values, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const field of fields) {
    errors[field] = { type: 'validate', message: problems[field] };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<WizardValues> };
};
