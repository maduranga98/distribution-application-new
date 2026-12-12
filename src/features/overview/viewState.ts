import type { LiveDoc, LiveList } from '../../data/useLive';
import type { Loaded } from '../../data/useLoad';

/** A live list as a loaded value, so every card can take the same kind of state. */
export function listState<T>(list: LiveList<T>): Loaded<T[]> {
  if (list.status === 'ready') return { status: 'ready', value: list.rows };
  return list;
}

/** A live document as a loaded value; a missing document is an error here. */
export function docState<T>(doc: LiveDoc<T>, missing: string): Loaded<T> {
  if (doc.status === 'ready') return { status: 'ready', value: doc.value };
  if (doc.status === 'missing') return { status: 'error', message: missing };
  return doc;
}

/** Pairs two loaded values: loading until both are ready, an error as soon as one fails. */
export function bothLoaded<A, B>(a: Loaded<A>, b: Loaded<B>): Loaded<[A, B]> {
  if (a.status === 'error') return a;
  if (b.status === 'error') return b;
  if (a.status === 'ready' && b.status === 'ready')
    return { status: 'ready', value: [a.value, b.value] };
  return { status: 'loading' };
}
