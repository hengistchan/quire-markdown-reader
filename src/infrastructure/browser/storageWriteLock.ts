const writes = new Map<string, Promise<unknown>>();

/** Serialize read/modify/write operations in this page and across extension tabs. */
export function withStorageWriteLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = writes.get(key) ?? Promise.resolve();
  const next: Promise<T> = previous
    .catch(() => undefined)
    .then(async () => {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        return await navigator.locks.request(`quire:storage:${key}`, () => operation());
      }
      return operation();
    });
  writes.set(key, next);
  const release = () => {
    if (writes.get(key) === next) writes.delete(key);
  };
  void next.then(release, release);
  return next;
}
