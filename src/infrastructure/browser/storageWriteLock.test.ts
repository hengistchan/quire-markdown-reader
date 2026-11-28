import { afterEach, describe, expect, it, vi } from 'vitest';
import { withStorageWriteLock } from './storageWriteLock';

afterEach(() => vi.restoreAllMocks());

describe('storage write coordination', () => {
  it('serializes a key, permits unrelated writes, and releases the queue after failure', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const first = withStorageWriteLock('same', async () => {
      calls.push('first');
      await gate;
      throw new Error('failed');
    });
    const failure = expect(first).rejects.toThrow('failed');
    const second = withStorageWriteLock('same', async () => {
      calls.push('second');
      return 2;
    });
    const unrelated = withStorageWriteLock('different', async () => {
      calls.push('unrelated');
      return 3;
    });
    await expect(unrelated).resolves.toBe(3);
    expect(calls).toEqual(['first', 'unrelated']);
    release();
    await failure;
    await expect(second).resolves.toBe(2);
    await expect(withStorageWriteLock('same', async () => 4)).resolves.toBe(4);
    expect(calls).toEqual(['first', 'unrelated', 'second']);
  });

  it('holds a shared browser lock throughout the read/modify/write operation', async () => {
    const calls: string[] = [];
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: vi.fn(async (name: string, callback: () => Promise<unknown>) => {
          calls.push(`locked:${name}`);
          try {
            return await callback();
          } finally {
            calls.push('released');
          }
        }),
      },
    });
    try {
      await expect(
        withStorageWriteLock('resources', async () => {
          calls.push('writing');
          return 42;
        }),
      ).resolves.toBe(42);
      expect(calls).toEqual(['locked:quire:storage:resources', 'writing', 'released']);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });
});
