const DEVICE_KEY = 'deviceId';

/** A random document / entity id (UUID v4). */
export function newId(): string {
  return crypto.randomUUID();
}

/** A stable per-browser id, kept in localStorage (falls back to a per-load id). */
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = newId();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return newId();
  }
}
