/**
 * Getting past a bad saved copy. Firestore keeps a copy of the data in the
 * browser (IndexedDB), shared by every tab of the site. That copy, or the tab in
 * charge of it, can stop answering. The way out here is to run one tab without
 * it: nothing is deleted, so changes still waiting to be sent stay where they are.
 */

const FLAG = 'firestore-without-saved-copy';

/** Per tab: a new tab tries the saved copy again. */
type FlagStore = Pick<Storage, 'getItem' | 'setItem'>;

function tabStore(): FlagStore | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null; // Storage blocked by the browser: there is nothing to remember with.
  }
}

/** Whether this tab has been told to run without the saved copy. */
export function savedCopyOff(store: FlagStore | null = tabStore()): boolean {
  return store?.getItem(FLAG) === '1';
}

/**
 * Turns the saved copy off for this tab from its next load. Returns false when
 * a reload would not help: already off, offline (the page could not be fetched
 * again), or the flag cannot be kept (which would reload for ever).
 */
export function turnSavedCopyOff(
  online: boolean = typeof navigator === 'undefined' || navigator.onLine,
  store: FlagStore | null = tabStore(),
): boolean {
  if (!online || !store || savedCopyOff(store)) return false;
  try {
    store.setItem(FLAG, '1');
  } catch {
    return false;
  }
  return savedCopyOff(store);
}

/** The Firestore SDK has broken itself and answers nothing more in this page. */
export function isBrokenFirestore(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('FIRESTORE') && message.includes('INTERNAL ASSERTION FAILED');
}
