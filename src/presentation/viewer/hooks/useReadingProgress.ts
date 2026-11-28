import { useEffect, useState } from 'react';

function readScrollProgress(): number {
  const max = document.documentElement.scrollHeight - innerHeight;
  return max <= 0 ? 0 : Math.min(100, Math.max(0, (scrollY / max) * 100));
}

export function useReadingProgress(resetKey?: string): number {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const commit = () => {
      frame = 0;
      const next = Math.round(readScrollProgress() * 2) / 2;
      setProgress((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(commit);
    };
    commit();
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      removeEventListener('scroll', schedule);
      removeEventListener('resize', schedule);
    };
  }, [resetKey]);
  return progress;
}
