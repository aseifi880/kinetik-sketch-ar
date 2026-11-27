import { useCallback, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { ARViewport, type ARViewportHandle } from './components/ARViewport';
import { ControlDock } from './components/ControlDock';
import { TopBar } from './components/TopBar';
import { countClosedLoops } from './engine/meshBuilder';
import { soundEngine } from './engine/sound';
import { useHandTracker } from './hooks/useHandTracker';
import {
  MATERIAL_CATALOG,
  STROKE_COLORS,
  type AppMode,
  type MaterialPresetId,
  type MaterialSelection,
  type MaterialSpec,
  type PhysicsTelemetry,
  type StrokePath,
} from './types/ar';

export default function App() {
  const viewportRef = useRef<ARViewportHandle | null>(null);
  const {
    videoRef,
    handsRef,
    cameraStatus,
    trackerStatus,
    handCount,
    cameraError,
    toggleCamera,
    retryCamera,
  } = useHandTracker();

  const [mode, setMode] = useState<AppMode>('draw');
  const [strokes, setStrokes] = useState<StrokePath[]>([]);
  const [strokeColor, setStrokeColor] = useState<string>(STROKE_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(9);
  const [selectedMaterial, setSelectedMaterial] =
    useState<MaterialSelection>('auto');

  const [materialSpec, setMaterialSpec] = useState<MaterialSpec | null>(null);
  const [gravityScale, setGravityScale] = useState<number>(1.0);
  const [bounciness, setBounciness] = useState<number>(0.48);
  const [muted, setMuted] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<PhysicsTelemetry>({
    speed: 0,
    altitude: 0,
    isHeld: false,
    isRestingOnHand: false,
    bounceCount: 0,
  });

  const handleAddStroke = useCallback((stroke: StrokePath) => {
    setStrokes((prev) => [...prev, stroke]);
  }, []);

  const handleUndo = useCallback(() => {
    setStrokes((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setStrokes([]);
    setApiError(null);
  }, []);

  const applyPresetMaterial = useCallback(
    (presetId: MaterialPresetId, customTitle?: string) => {
      const found =
        MATERIAL_CATALOG.find((m) => m.id === presetId) ?? MATERIAL_CATALOG[0];
      const spec: MaterialSpec = {
        ...found.defaultSpec,
        title: customTitle ?? `مجسمه ${found.label}`,
        summary: `فرم طراحی‌شده با بافت ${found.label}، جرم فیزیکی و قابلیت جهش بازسازی شد.`,
      };
      setMaterialSpec(spec);
      setBounciness(spec.bounciness);
      setMode('play');
      soundEngine.playMaterialize();
    },
    []
  );

  const handleMaterialize = useCallback(async () => {
    if (strokes.length === 0 || mode === 'materializing') return;
    soundEngine.unlock();
    setApiError(null);
    setMode('materializing');

    const snapshot = viewportRef.current?.captureSketchSnapshot();
    if (!snapshot) {
      setMode('draw');
      return;
    }

    try {
      const response = await fetch('/api/materialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: snapshot,
          preferredMaterial: selectedMaterial,
          strokeCount: strokes.length,
          closedLoopCount: countClosedLoops(strokes),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'تبدیل طراحی با خطا مواجه شد.');
      }

      const spec = data as MaterialSpec;
      setMaterialSpec(spec);
      setBounciness(spec.bounciness);
      setMode('play');
      soundEngine.playMaterialize();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'تبدیل طراحی با خطا مواجه شد.';
      setApiError(message);
      setMode('draw');
    }
  }, [strokes, mode, selectedMaterial]);

  const handleSwitchLiveMaterial = useCallback((presetId: MaterialPresetId) => {
    const found = MATERIAL_CATALOG.find((m) => m.id === presetId);
    if (!found) return;
    setMaterialSpec((prev) => ({
      ...found.defaultSpec,
      title: prev?.title ?? `مجسمه ${found.label}`,
      summary: `جنس شیء به ${found.label} (${found.defaultSpec.massKg.toFixed(2)} کیلوگرم) تغییر یافت.`,
    }));
    setBounciness(found.defaultSpec.bounciness);
    soundEngine.playImpact(presetId, 2.6);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleDrawNew = useCallback(() => {
    setMode('draw');
    setStrokes([]);
    setMaterialSpec(null);
    setApiError(null);
  }, []);

  const instructionText =
    mode === 'draw'
      ? cameraStatus === 'ready'
        ? 'انگشت شست و اشاره را به هم بچسبانید تا در هوا طراحی کنید، یا با ماوس بکشید.'
        : 'برای طراحی یک شکل یا شیء، نشانگر را روی صفحه بکشید.'
      : mode === 'materializing'
      ? 'در حال تحلیل هندسه طرح و ساخت بافت سطحی واقعی...'
      : cameraStatus === 'ready'
      ? 'کف دست باز را زیر شیء نگه دارید تا متعادل بماند، به بالا پرتاب کنید یا با نیشگون بگیرید.'
      : 'برای پرتاب شیء روی آن کلیک و کشش انجام دهید یا از دکمه پرتاب به بالا استفاده کنید.';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-zinc-950 select-none">
      <TopBar
        mode={mode}
        cameraStatus={cameraStatus}
        trackerStatus={trackerStatus}
        handCount={handCount}
        materialSpec={materialSpec}
        telemetry={telemetry}
        onToggleCamera={toggleCamera}
        onRetryCamera={retryCamera}
      />

      <ARViewport
        ref={viewportRef}
        mode={mode}
        videoRef={videoRef}
        handsRef={handsRef}
        cameraStatus={cameraStatus}
        strokes={strokes}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        materialSpec={materialSpec}
        gravityScale={gravityScale}
        bounciness={bounciness}
        onAddStroke={handleAddStroke}
        onTelemetry={setTelemetry}
      />

      {/* Quiet Top-Center Instruction Strip (non-obstructive) */}
      <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4">
        <p className="text-xs text-zinc-200 bg-zinc-950/75 border border-white/10 rounded-lg px-3.5 py-1.5 text-center whitespace-nowrap max-w-[90vw] truncate">
          {instructionText}
        </p>
      </div>

      {/* Camera / API Error Notice (placed just above bottom dock, never blocking center) */}
      {(apiError || cameraError) && (
        <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-30 w-[min(640px,92vw)]">
          <div className="flex items-start justify-between gap-3 px-4 py-3 bg-zinc-950/92 border border-amber-500/40 rounded-xl text-xs text-zinc-200 shadow-xl">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <p>{apiError || cameraError}</p>
                {apiError && strokes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const fallbackId: MaterialPresetId =
                        selectedMaterial === 'auto' ? 'wood' : selectedMaterial;
                      setApiError(null);
                      applyPresetMaterial(fallbackId);
                    }}
                    className="inline-flex items-center px-2.5 py-1 text-xs font-medium text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-md transition-colors cursor-pointer"
                  >
                    اعمال مستقیم بافت{' '}
                    {selectedMaterial === 'auto'
                      ? 'چوب بلوط'
                      : MATERIAL_CATALOG.find((m) => m.id === selectedMaterial)
                          ?.label}
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setApiError(null)}
              aria-label="بستن پیام"
              className="text-zinc-400 hover:text-white p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <ControlDock
        mode={mode}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
        strokeColor={strokeColor}
        onChangeStrokeColor={setStrokeColor}
        strokeWidth={strokeWidth}
        onChangeStrokeWidth={setStrokeWidth}
        selectedMaterial={selectedMaterial}
        onChangeSelectedMaterial={setSelectedMaterial}
        strokeCount={strokes.length}
        onUndo={handleUndo}
        onClear={handleClear}
        onMaterialize={handleMaterialize}
        materialSpec={materialSpec}
        onSwitchLiveMaterial={handleSwitchLiveMaterial}
        gravityScale={gravityScale}
        onChangeGravityScale={setGravityScale}
        bounciness={bounciness}
        onChangeBounciness={setBounciness}
        muted={muted}
        onToggleMute={handleToggleMute}
        onTossUp={() => viewportRef.current?.tossObjectUp()}
        onRecenter={() => viewportRef.current?.recenterObject()}
        onDrawNew={handleDrawNew}
      />
    </main>
  );
}
