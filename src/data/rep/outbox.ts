/**
 * What this device has written, so the rep can see that each sale reached the
 * office and which ones the server refused. Kept in localStorage because a
 * refusal that arrives after the app was closed would otherwise be silent.
 */

export type OutboxStatus = 'pending' | 'sent' | 'failed';

export type OutboxEntry = {
  /** Firestore document path. */
  path: string;
  label: string;
  at: number;
  status: OutboxStatus;
};

const KEEP = 200;
const listeners = new Set<() => void>();
const cache = new Map<string, OutboxEntry[]>();

const storageKey = (uid: string) => `rep.outbox.${uid}`;

export function readOutbox(uid: string): OutboxEntry[] {
  let entries = cache.get(uid);
  if (!entries) {
    try {
      entries = JSON.parse(localStorage.getItem(storageKey(uid)) ?? '[]') as OutboxEntry[];
    } catch {
      entries = [];
    }
    cache.set(uid, entries);
  }
  return entries;
}

function save(uid: string, entries: OutboxEntry[]): void {
  // Unsent and refused entries are never dropped to make room.
  const open = entries.filter((e) => e.status !== 'sent');
  const sent = entries.filter((e) => e.status === 'sent').slice(0, Math.max(0, KEEP - open.length));
  const next = [...open, ...sent].sort((a, b) => b.at - a.at);
  cache.set(uid, next);
  localStorage.setItem(storageKey(uid), JSON.stringify(next));
  listeners.forEach((listener) => listener());
}

export function addEntry(uid: string, path: string, label: string): void {
  const rest = readOutbox(uid).filter((e) => e.path !== path);
  save(uid, [{ path, label, at: Date.now(), status: 'pending' }, ...rest]);
}

export function markEntry(uid: string, path: string, status: OutboxStatus): void {
  save(
    uid,
    readOutbox(uid).map((e) => (e.path === path ? { ...e, status } : e)),
  );
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
