import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Pencil,
  RotateCcw,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  MATERIAL_CATALOG,
  STROKE_COLORS,
  type AppMode,
  type MaterialPresetId,
  type MaterialSelection,
  type MaterialSpec,
} from '../types/ar';

interface ControlDockProps {
  mode: AppMode;
  collapsed: boolean;
  onToggleCollapse: () => void;
  // Draw mode props
  strokeColor: string;
  onChangeStrokeColor: (hex: string) => void;
  strokeWidth: number;
  onChangeStrokeWidth: (w: number) => void;
  selectedMaterial: MaterialSelection;
  onChangeSelectedMaterial: (mat: MaterialSelection) => void;
  strokeCount: number;
  onUndo: () => void;
  onClear: () => void;
  onMaterialize: () => void;
  // Play mode props
  materialSpec: MaterialSpec | null;
  onSwitchLiveMaterial: (presetId: MaterialPresetId) => void;
  gravityScale: number;
  onChangeGravityScale: (val: number) => void;
  bounciness: number;
  onChangeBounciness: (val: number) => void;
  muted: boolean;
  onToggleMute: () => void;
  onTossUp: () => void;
  onRecenter: () => void;
  onDrawNew: () => void;
}

const BRUSH_SIZES = [
  { label: 'ظریف', value: 5 },
  { label: 'متوسط', value: 9 },
  { label: 'ضخیم', value: 14 },
];

export function ControlDock({
  mode,
  collapsed,
  onToggleCollapse,
  strokeColor,
  onChangeStrokeColor,
  strokeWidth,
  onChangeStrokeWidth,
  selectedMaterial,
  onChangeSelectedMaterial,
  strokeCount,
  onUndo,
  onClear,
  onMaterialize,
  materialSpec,
  onSwitchLiveMaterial,
  gravityScale,
  onChangeGravityScale,
  bounciness,
  onChangeBounciness,
  muted,
  onToggleMute,
  onTossUp,
  onRecenter,
  onDrawNew,
}: ControlDockProps) {
  return (
    <div
      className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-30 w-[min(940px,94vw)] transition-transform duration-200 ease-out ${
        collapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
      }`}
    >
      {/* Collapse / Expand tab attached to top edge of dock */}
      <div className="flex justify-center mb-1.5">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-950/90 border border-white/12 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              نمایش کنترل‌ها
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              پنهان کردن کنترل‌ها
            </>
          )}
        </button>
      </div>

      {/* Unified Dock Body (no backdrop-blur over WebGL) */}
      <div className="bg-zinc-950/92 border border-white/12 rounded-xl px-4 py-3 shadow-2xl">
        {mode === 'draw' || mode === 'materializing' ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Stroke Color & Size */}
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5" role="group" aria-label="رنگ قلم">
                {STROKE_COLORS.map((c) => {
                  const active = strokeColor === c.hex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onChangeStrokeColor(c.hex)}
                      title={c.label}
                      aria-label={`انتخاب رنگ ${c.label}`}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        active
                          ? 'border-white scale-110'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>

              <div className="h-6 w-px bg-white/10" aria-hidden="true" />

              <div className="flex items-center gap-1 p-1 bg-zinc-900 rounded-lg border border-white/10">
                {BRUSH_SIZES.map((b) => {
                  const active = strokeWidth === b.value;
                  return (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => onChangeStrokeWidth(b.value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-zinc-700 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Material Target Selector */}
            <div className="flex items-center gap-2">
              <label
                htmlFor="material-target"
                className="text-xs text-zinc-400 whitespace-nowrap"
              >
                جنس بافت
              </label>
              <select
                id="material-target"
                value={selectedMaterial}
                onChange={(e) =>
                  onChangeSelectedMaterial(e.target.value as MaterialSelection)
                }
                disabled={mode === 'materializing'}
                className="px-2.5 py-1.5 text-xs font-medium text-zinc-100 bg-zinc-900 border border-white/15 rounded-lg outline-none focus:border-amber-500 cursor-pointer"
              >
                <option value="auto">خودکار (تشخیص هوشمند)</option>
                {MATERIAL_CATALOG.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Undo / Clear / Submit */}
            <div className="flex items-center gap-2 ms-auto">
              <button
                type="button"
                onClick={onUndo}
                disabled={strokeCount === 0 || mode === 'materializing'}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 disabled:pointer-events-none border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                بازگشت
              </button>
              <button
                type="button"
                onClick={onClear}
                disabled={strokeCount === 0 || mode === 'materializing'}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 disabled:pointer-events-none border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                پاک کردن
              </button>
              <button
                type="button"
                onClick={onMaterialize}
                disabled={strokeCount === 0 || mode === 'materializing'}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {mode === 'materializing' ? 'در حال پردازش...' : 'تبدیل سه‌بعدی'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {/* Row 1: Live Material Swatches + Summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-zinc-100 truncate">
                  {materialSpec?.title ?? 'شیء سه‌بعدی'}
                </span>
                <span className="text-zinc-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs text-zinc-400 truncate max-w-md">
                  {materialSpec?.summary}
                </span>
              </div>

              <div className="flex items-center gap-1.5" role="group" aria-label="بافت و جنس شیء">
                {MATERIAL_CATALOG.map((m) => {
                  const active = materialSpec?.material === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSwitchLiveMaterial(m.id)}
                      title={m.label}
                      aria-label={`تغییر جنس به ${m.label}`}
                      className={`w-6 h-6 rounded-md border transition-transform cursor-pointer ${
                        active
                          ? 'border-white scale-110 ring-1 ring-amber-400'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: m.swatch }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Row 2: Physics Sliders & Play Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5">
                <label className="flex items-center gap-2.5 text-xs text-zinc-300">
                  <span className="whitespace-nowrap">جاذبه</span>
                  <input
                    type="range"
                    min="0.25"
                    max="1.8"
                    step="0.05"
                    value={gravityScale}
                    onChange={(e) => onChangeGravityScale(Number(e.target.value))}
                    className="studio-slider w-24"
                    dir="ltr"
                  />
                  <span className="font-mono text-zinc-400 w-9 text-end" dir="ltr">
                    {gravityScale.toFixed(1)}x
                  </span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-zinc-300">
                  <span className="whitespace-nowrap">جهندگی</span>
                  <input
                    type="range"
                    min="0.15"
                    max="0.9"
                    step="0.05"
                    value={bounciness}
                    onChange={(e) => onChangeBounciness(Number(e.target.value))}
                    className="studio-slider w-24"
                    dir="ltr"
                  />
                  <span className="font-mono text-zinc-400 w-9 text-end" dir="ltr">
                    {Math.round(bounciness * 100)}%
                  </span>
                </label>
              </div>

              <div className="flex items-center gap-2 ms-auto">
                <button
                  type="button"
                  onClick={onTossUp}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  پرتاب به بالا
                </button>
                <button
                  type="button"
                  onClick={onRecenter}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  مرکز
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={muted ? 'فعال کردن صدا' : 'بی‌صدا کردن'}
                  className="inline-flex items-center justify-center p-2 text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-white/12 rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  {muted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onDrawNew}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  طراحی جدید
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
