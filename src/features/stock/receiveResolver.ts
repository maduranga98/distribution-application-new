import type { Resolver } from 'react-hook-form';
import { receiveStockSchema, type ReceiveStockValues } from '../../lib/stockReceive';

type Tree = Record<string, unknown>;

/** Validates the add-stock form; errors are nested the way react-hook-form reads them. */
export const receiveResolver: Resolver<ReceiveStockValues> = (values) => {
  const result = receiveStockSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Tree = {};
  for (const issue of result.error.issues) {
    const path = issue.path.map(String);
    // A problem with the list itself (no lines, too many) sits beside its items.
    if (path.length === 1 && path[0] === 'lines') path.push('root');
    let node = errors;
    for (const key of path.slice(0, -1)) node = (node[key] ??= {}) as Tree;
    node[path[path.length - 1] ?? 'root'] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors };
};
