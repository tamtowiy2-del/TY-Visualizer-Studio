import { useEffect, useRef, useState } from 'react';
import { AudioWaveform } from 'lucide-react';
import { APP_NAME } from '../utils/presets';

interface OpeningSplashProps {
  onFinish: () => void;
}

const EQ_BARS = [
  { delay: '0ms', height: 28 },
  { delay: '110ms', height: 52 },
  { delay: '220ms', height: 38 },
  { delay: '60ms', height: 68 },
  { delay: '180ms', height: 46 },
  { delay: '290ms', height: 74 },
  { delay: '140ms', height: 56 },
  { delay: '240ms', height: 40 },
  { delay: '90ms', height: 62 },
  { delay: '200ms', height: 34 },
  { delay: '310ms', height: 48 },
];

export function OpeningSplash({ onFinish }: OpeningSplashProps) {
  const [exiting, setExiting] = useState(false);
  const onFinishRef = useRef(onFinish);
  const finishedRef = useRef(false);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const holdMs = prefersReduced ? 350 : 2100;
    const exitMs = prefersReduced ? 150 : 480;

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, holdMs);
    const doneTimer = window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        onFinishRef.current();
      }
    }, holdMs + exitMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  const handleSkip = () => {
    if (exiting || finishedRef.current) return;
    setExiting(true);
    window.setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        onFinishRef.current();
      }
    }, 220);
  };

  return (
    <div
      role="presentation"
      aria-label={`Pembukaan ${APP_NAME}`}
      data-testid="opening-splash"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#070709] transition-all duration-500 ease-out ${
        exiting ? 'pointer-events-none scale-[1.03] opacity-0' : 'scale-100 opacity-100'
      }`}
    >
      {/* Subtle radial ambient glow */}
      <div
        aria-hidden="true"
        className="splash-ambient pointer-events-none absolute h-[640px] w-[640px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, color-mix(in srgb, var(--ui-accent) 34%, transparent) 0%, color-mix(in srgb, var(--ui-accent) 12%, transparent) 38%, rgba(7,7,9,0) 72%)',
        }}
      />

      {/* Skip button */}
      <button
        type="button"
        onClick={handleSkip}
        className="absolute right-5 top-5 z-10 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
      >
        Lewati
      </button>

      {/* Center cinematic emblem & equalizer */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        {/* Expanding pulse rings */}
        <div className="relative flex h-28 w-28 items-center justify-center">
          <span
            aria-hidden="true"
            className="splash-ring absolute inset-0 rounded-full border border-[var(--ui-accent)]/40"
          />
          <span
            aria-hidden="true"
            className="splash-ring splash-ring-delay absolute inset-2 rounded-full border border-white/15"
          />
          <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-[var(--ui-accent)]/45 bg-gradient-to-br from-[var(--ui-accent-soft)] via-zinc-900/90 to-zinc-950 shadow-2xl shadow-black/80">
            <AudioWaveform
              className="h-9 w-9 text-[var(--ui-accent)]"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Title reveal */}
        <h1
          className="splash-title mt-7 text-2xl font-semibold tracking-[0.22em] text-zinc-50 sm:text-3xl md:text-4xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {APP_NAME}
        </h1>

        <p className="splash-subtitle mt-2.5 text-xs uppercase tracking-[0.32em] text-zinc-400">
          Pro Audio &amp; Video Visualizer
        </p>

        {/* Animated equalizer bars */}
        <div
          aria-hidden="true"
          className="mt-8 flex h-12 items-end justify-center gap-1.5"
        >
          {EQ_BARS.map((bar, idx) => (
            <span
              key={idx}
              className="splash-eq-bar w-1 rounded-full bg-gradient-to-t from-[var(--ui-accent)] to-white/90"
              style={{
                height: `${bar.height}%`,
                animationDelay: bar.delay,
              }}
            />
          ))}
        </div>

        {/* Hairline loading progress bar */}
        <div className="mt-8 h-[2px] w-56 overflow-hidden rounded-full bg-white/10 sm:w-64">
          <div className="splash-progress h-full rounded-full bg-[var(--ui-accent)]" />
        </div>
      </div>
    </div>
  );
}
