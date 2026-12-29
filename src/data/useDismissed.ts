import { useCallback, useState } from 'react';

function read(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Whether the user has closed a one-off panel, remembered in this browser. */
export function useDismissed(key: string): [boolean, () => void] {
  const [dismissed, setDismissed] = useState(() => read(key));
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      // Storage is unavailable; the panel returns on reload.
    }
  }, [key]);
  return [dismissed, dismiss];
}
