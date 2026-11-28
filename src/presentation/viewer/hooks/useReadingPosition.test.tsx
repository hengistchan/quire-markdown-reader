import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReadingPosition } from './useReadingPosition';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('saves the old document heading and suppresses its delayed callback after switching documents', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('scrollY', 320);
  let complete!: (value: string) => void;
  const oldSave = new Promise<string>((resolve) => {
    complete = resolve;
  });
  const persist = vi.fn().mockReturnValueOnce(oldSave).mockResolvedValue('new');
  const saved = vi.fn();
  const hook = renderHook(({ id, heading }) => useReadingPosition(id, heading, persist, saved), {
    initialProps: { id: 'old', heading: 'old-heading' },
  });
  act(() => window.dispatchEvent(new Event('scroll')));
  hook.rerender({ id: 'new', heading: 'new-heading' });
  expect(persist).toHaveBeenCalledWith('old', 320, 'old-heading');
  await act(async () => {
    complete('old');
    await oldSave;
  });
  expect(saved).not.toHaveBeenCalledWith('old');
  act(() => window.dispatchEvent(new Event('scroll')));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(800);
  });
  expect(persist).toHaveBeenCalledWith('new', 320, 'new-heading');
  expect(saved).toHaveBeenCalledWith('new');
});
