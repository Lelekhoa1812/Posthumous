/**
 * A closed listener preference kept in localStorage and read through useSyncExternalStore. Storage can be blocked:
 * then the fallback holds and a choice lasts the page load. Any stored value outside the closed list reads as the
 * fallback, so a hand-edited or stale value never reaches a request.
 */
export type StoredChoice<T extends string> = {
  read: () => T;
  subscribe: (listener: () => void) => () => void;
  set: (value: T) => void;
  fallback: T;
};

export function storedChoice<T extends string>(key: string, allowed: readonly T[], fallback: T, storage: () => Storage | null = defaultStorage): StoredChoice<T> {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  return {
    fallback,
    read() {
      if (value === null) {
        try {
          const saved = storage()?.getItem(key) ?? null;
          value = saved !== null && (allowed as readonly string[]).includes(saved) ? (saved as T) : fallback;
        } catch {
          value = fallback;
        }
      }
      return value;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      value = next;
      try {
        storage()?.setItem(key, next);
      } catch {
        // Storage is blocked. The choice lasts this page load.
      }
      listeners.forEach((listener) => listener());
    },
  };
}

function defaultStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}
