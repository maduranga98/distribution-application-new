import type { FieldErrors, Resolver } from 'react-hook-form';
import { costingSchema, type CostingValues } from '../../lib/costing';

type ErrorNode = { [key: string]: ErrorNode | string };

/** Validates the costing form; errors are nested by path, so each line shows its own. */
export const costingResolver: Resolver<CostingValues> = (values) => {
  const result = costingSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: ErrorNode = {};
  for (const issue of result.error.issues) {
    let node = errors;
    for (const part of issue.path.slice(0, -1)) {
      const key = String(part);
      node[key] ??= {};
      node = node[key] as ErrorNode;
    }
    const field = String(issue.path.at(-1) ?? 'root');
    node[field] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<CostingValues> };
};
