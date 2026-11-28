import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReadingProgress } from './useReadingProgress';

describe('useReadingProgress', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 0 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  it('coalesces scroll updates per animation frame and recalculates when the document changes', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 1800 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });

    const { result, rerender } = renderHook(({ resetKey }) => useReadingProgress(resetKey), {
      initialProps: { resetKey: 'doc-a' },
    });
    expect(result.current).toBe(0);

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 250 });
    act(() => {
      dispatchEvent(new Event('scroll'));
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 500 });
      dispatchEvent(new Event('scroll'));
    });
    expect(frames).toHaveLength(1);

    act(() => {
      frames.shift()?.(16);
    });
    expect(result.current).toBe(50);

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    rerender({ resetKey: 'doc-b' });
    expect(result.current).toBe(0);
  });
});
