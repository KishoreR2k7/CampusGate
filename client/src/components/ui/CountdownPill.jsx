import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

function formatIstShort(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

function formatRemaining(totalSecs) {
  if (totalSecs <= 0) return '0m 00s';
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  return `${mins} min ${String(secs).padStart(2, '0')}s`;
}

export function CountdownPill({ windowData, className = '' }) {
  const { t } = useTranslation();
  const [elapsedSec, setElapsedSec] = useState(0);
  const receivedAtRef = useRef(Date.now());

  useEffect(() => {
    receivedAtRef.current = Date.now();
    setElapsedSec(0);
  }, [windowData?.id, windowData?.secondsToCutoff, windowData?.secondsToStart, windowData?.cutoffAt]);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - receivedAtRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  if (!windowData) return null;

  const baseSecsToCutoff =
    windowData.secondsToCutoff !== undefined
      ? Number(windowData.secondsToCutoff)
      : Math.max(0, Math.floor((new Date(windowData.cutoffAt).getTime() - Date.now()) / 1000));
  const secsToCutoff = Math.max(0, baseSecsToCutoff - elapsedSec);

  const baseSecsToStart =
    windowData.secondsToStart !== undefined
      ? Number(windowData.secondsToStart)
      : Math.max(0, Math.floor((new Date(windowData.startsAt).getTime() - Date.now()) / 1000));
  const secsToStart = Math.max(0, baseSecsToStart - elapsedSec);

  const passed = secsToCutoff <= 0 || windowData.isCutoffPassed;

  const windowStart = formatIstShort(windowData.startsAt);
  const cutoffStr = formatIstShort(windowData.cutoffAt);
  const windowLabel = `${windowStart} window`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[12px] font-semibold ${
        passed
          ? 'bg-amber-50 border-warning/30 text-warningText'
          : 'bg-tint border-accent/25 text-accentText'
      } ${className}`}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        {passed
          ? t('home.windowClosed')
          : t('home.countdownLabel', {
              time: formatRemaining(secsToStart || secsToCutoff),
              window: windowLabel,
              cutoff: cutoffStr,
            })}
      </span>
    </div>
  );
}
