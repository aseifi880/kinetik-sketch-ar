import { Camera, CameraOff, RotateCcw } from 'lucide-react';
import type { AppMode, MaterialSpec, PhysicsTelemetry } from '../types/ar';
import type { CameraStatus, TrackerStatus } from '../hooks/useHandTracker';

interface TopBarProps {
  mode: AppMode;
  cameraStatus: CameraStatus;
  trackerStatus: TrackerStatus;
  handCount: number;
  materialSpec: MaterialSpec | null;
  telemetry: PhysicsTelemetry;
  onToggleCamera: () => void;
  onRetryCamera: () => void;
}

export function TopBar({
  mode,
  cameraStatus,
  trackerStatus,
  handCount,
  materialSpec,
  telemetry,
  onToggleCamera,
  onRetryCamera,
}: TopBarProps) {
  const modeLabel =
    mode === 'draw'
      ? 'طراحی با حرکت دست'
      : mode === 'materializing'
      ? 'در حال بافت‌دهی'
      : 'فیزیک واقعیت افزوده';

  const handLabel =
    cameraStatus === 'ready'
      ? trackerStatus === 'ready'
        ? handCount === 0
          ? 'دستی در کادر نیست'
          : handCount === 1
          ? '۱ دست ردیابی شد'
          : '۲ دست ردیابی شد'
        : trackerStatus === 'loading'
        ? 'در حال بارگذاری ردیاب دست'
        : 'ردیاب در دسترس نیست'
      : cameraStatus === 'paused'
      ? 'دوربین متوقف است'
      : cameraStatus === 'initializing'
      ? 'در حال راه‌اندازی دوربین'
      : 'حالت ماوس';

  const isCameraError =
    cameraStatus === 'denied' || cameraStatus === 'unavailable';

  return (
    <header className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-8 px-6 py-3.5 bg-zinc-950/85 border-b border-white/10">
      {/* Zone 1: Single text element wordmark */}
      <span className="font-display text-base font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
        اسکچ جنبشی AR
      </span>

      {/* Zone 2: Clean unboxed metadata with typographic separators */}
      <div className="hidden md:flex items-center gap-3 text-xs text-zinc-400 whitespace-nowrap truncate">
        <span className="text-zinc-200 font-medium">{modeLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{handLabel}</span>
        {mode === 'play' && materialSpec && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-zinc-200">{materialSpec.title}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-zinc-300" dir="ltr">
              {materialSpec.massKg.toFixed(2)} kg
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-zinc-300">
              {telemetry.isHeld
                ? 'در دست'
                : telemetry.isRestingOnHand
                ? 'متعادل روی دست'
                : `${telemetry.speed.toFixed(1)} متر/ثانیه`}
            </span>
          </>
        )}
      </div>

      {/* Zone 3: Single primary camera action */}
      <div className="flex items-center shrink-0">
        {isCameraError ? (
          <button
            type="button"
            onClick={onRetryCamera}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            تلاش مجدد دوربین
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCamera}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {cameraStatus === 'paused' ? (
              <>
                <Camera className="w-3.5 h-3.5" />
                ادامه دوربین
              </>
            ) : (
              <>
                <CameraOff className="w-3.5 h-3.5" />
                توقف دوربین
              </>
            )}
          </button>
        )}
      </div>
    </header>
  );
}
