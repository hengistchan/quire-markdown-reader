import { useReadingProgress } from '../hooks/useReadingProgress';

export function ReadingProgressBar({ resetKey }: { resetKey: string }) {
  const progress = useReadingProgress(resetKey);
  return <div className="reading-progress" style={{ transform: `scaleX(${progress / 100})` }} />;
}
