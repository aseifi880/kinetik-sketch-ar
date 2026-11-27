import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  AppMode,
  HandCradleData,
  MaterialSpec,
  PhysicsTelemetry,
  Point2D,
  StrokePath,
} from '../types/ar';
import type { CameraStatus } from '../hooks/useHandTracker';
import { buildTextured3DObject, type BuiltARObject } from '../engine/meshBuilder';
import {
  createInitialBodyState,
  screenToWorld,
  stepRigidBodyPhysics,
  type RigidBodyState,
  type WorldBounds,
} from '../engine/physics';
import { soundEngine } from '../engine/sound';

export interface ARViewportHandle {
  captureSketchSnapshot: () => string;
  tossObjectUp: () => void;
  recenterObject: () => void;
}

interface ARViewportProps {
  mode: AppMode;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  handsRef: React.MutableRefObject<HandCradleData[]>;
  cameraStatus: CameraStatus;
  strokes: StrokePath[];
  strokeColor: string;
  strokeWidth: number;
  materialSpec: MaterialSpec | null;
  gravityScale: number;
  bounciness: number;
  onAddStroke: (stroke: StrokePath) => void;
  onTelemetry: (telemetry: PhysicsTelemetry) => void;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  color: string,
  widthPx: number,
  w: number,
  h: number
) {
  if (points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = widthPx;
  ctx.shadowColor = color;
  ctx.shadowBlur = Math.max(4, widthPx * 0.8);

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x * w, points[0].y * h, widthPx * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x * w, points[0].y * h);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = ((points[i].x + points[i + 1].x) * 0.5) * w;
    const midY = ((points[i].y + points[i + 1].y) * 0.5) * h;
    ctx.quadraticCurveTo(points[i].x * w, points[i].y * h, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x * w, last.y * h);
  ctx.stroke();
  ctx.restore();
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const _tmpVec = new THREE.Vector3();

export const ARViewport = forwardRef<ARViewportHandle, ARViewportProps>(
  function ARViewport(
    {
      mode,
      videoRef,
      handsRef,
      cameraStatus,
      strokes,
      strokeColor,
      strokeWidth,
      materialSpec,
      gravityScale,
      bounciness,
      onAddStroke,
      onTelemetry,
    },
    ref
  ) {
    const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const threeMountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    // Mutable refs for animation loops so React state updates never recreate WebGL
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const strokesRef = useRef(strokes);
    strokesRef.current = strokes;
    const strokeColorRef = useRef(strokeColor);
    strokeColorRef.current = strokeColor;
    const strokeWidthRef = useRef(strokeWidth);
    strokeWidthRef.current = strokeWidth;
    const materialSpecRef = useRef(materialSpec);
    materialSpecRef.current = materialSpec;
    const gravityScaleRef = useRef(gravityScale);
    gravityScaleRef.current = gravityScale;
    const bouncinessRef = useRef(bounciness);
    bouncinessRef.current = bounciness;
    const onAddStrokeRef = useRef(onAddStroke);
    onAddStrokeRef.current = onAddStroke;
    const onTelemetryRef = useRef(onTelemetry);
    onTelemetryRef.current = onTelemetry;

    // Active strokes being drawn (per hand id, plus pointer)
    const activeHandStrokesRef = useRef<Map<number, StrokePath>>(new Map());
    const pointerStrokeRef = useRef<StrokePath | null>(null);

    // Three.js scene & physics refs
    const sceneRef = useRef<THREE.Scene | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const isSoftwareGlRef = useRef<boolean>(false);
    const builtObjectRef = useRef<BuiltARObject | null>(null);
    const bodyStateRef = useRef<RigidBodyState>(createInitialBodyState());
    const worldBoundsRef = useRef<WorldBounds>({ halfWidth: 3.5, halfHeight: 2.2 });
    const shadowMeshRef = useRef<THREE.Mesh | null>(null);
    const lastPointerPosRef = useRef<{ x: number; y: number; time: number } | null>(
      null
    );

    useImperativeHandle(ref, () => ({
      captureSketchSnapshot: () => {
        const size = 512;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const ctx = off.getContext('2d')!;
        ctx.fillStyle = '#111318';
        ctx.fillRect(0, 0, size, size);

        const currentStrokes = strokesRef.current;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const s of currentStrokes) {
          for (const p of s.points) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
        }

        if (Number.isFinite(minX)) {
          const span = Math.max(0.05, maxX - minX, maxY - minY);
          const pad = 56;
          const target = size - pad * 2;
          const scale = target / span;
          const ox = (size - (maxX - minX) * scale) * 0.5;
          const oy = (size - (maxY - minY) * scale) * 0.5;

          const normalizedStrokes = currentStrokes.map((s) => ({
            ...s,
            points: s.points.map((p) => ({
              x: ((p.x - minX) * scale + ox) / size,
              y: ((p.y - minY) * scale + oy) / size,
            })),
          }));

          for (const s of normalizedStrokes) {
            drawSmoothStroke(ctx, s.points, s.color, s.width * 1.35, size, size);
          }
        }
        return off.toDataURL('image/png');
      },
      tossObjectUp: () => {
        soundEngine.unlock();
        const b = bodyStateRef.current;
        b.heldByHandId = null;
        b.heldByPointer = false;
        b.velocity.set(
          (Math.random() - 0.5) * 2.4,
          7.6 + Math.random() * 1.4,
          0
        );
        b.angularVelocity.set(
          2.8 + Math.random() * 1.8,
          (Math.random() - 0.5) * 4.5,
          (Math.random() - 0.5) * 4.2
        );
        if (materialSpecRef.current) {
          soundEngine.playImpact(materialSpecRef.current.material, 4.5);
        }
      },
      recenterObject: () => {
        const b = bodyStateRef.current;
        b.position.set(0, 0.4, 0);
        b.velocity.set(0, 0.5, 0);
        b.rotation.set(0.1, -0.15, 0);
        b.angularVelocity.set(0.15, 0.55, 0);
        b.heldByHandId = null;
        b.heldByPointer = false;
      },
    }));

    // 1. Initialize Three.js WebGL Stage & Physics Loop
    useEffect(() => {
      const mount = threeMountRef.current;
      if (!mount) return;

      const isSoftwareGl = (() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      })();
      isSoftwareGlRef.current = isSoftwareGl;

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
      );
      renderer.setClearColor(0x000000, 0);
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      mount.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const handleContextRestored = () => {
        setContextLost(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener(
        'webglcontextrestored',
        handleContextRestored
      );

      const scene = new THREE.Scene();
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(
        45,
        window.innerWidth / window.innerHeight,
        0.1,
        100
      );
      camera.position.set(0, 0, 6.2);
      cameraRef.current = camera;

      const updateBounds = () => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        const halfHeight =
          Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) *
          camera.position.z;
        const halfWidth = halfHeight * camera.aspect;
        worldBoundsRef.current = { halfWidth, halfHeight };
      };
      updateBounds();

      // Studio environment reflections
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTexture = pmremGenerator.fromScene(
        new RoomEnvironment(),
        0.04
      ).texture;
      scene.environment = envTexture;
      pmremGenerator.dispose();

      // 3-Point Studio Lighting Rig
      const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x27272a, 0.85);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
      keyLight.position.set(3.5, 5.5, 5.0);
      if (!isSoftwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.width = 1024;
        keyLight.shadow.mapSize.height = 1024;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.02;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.35);
      rimLight.position.set(-4.2, 2.5, -3.5);
      scene.add(rimLight);

      // Dynamic AR Contact Shadow disc
      const shadowTex = createContactShadowTexture();
      const shadowGeo = new THREE.PlaneGeometry(1.8, 0.55);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.45,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.visible = false;
      scene.add(shadowMesh);
      shadowMeshRef.current = shadowMesh;

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      window.addEventListener('resize', updateBounds);

      let frameId = 0;
      let disposed = false;
      let lastTime = performance.now();
      let lastTelemetryPush = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function tick() {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        const built = builtObjectRef.current;
        const spec = materialSpecRef.current;
        const shadow = shadowMeshRef.current;

        if (modeRef.current === 'play' && built && spec) {
          built.group.visible = true;
          const telemetry = stepRigidBodyPhysics(
            bodyStateRef.current,
            built.halfHeight,
            built.boundingRadius,
            spec,
            handsRef.current,
            worldBoundsRef.current,
            gravityScaleRef.current,
            bouncinessRef.current,
            dt
          );

          built.group.position.copy(bodyStateRef.current.position);
          built.group.rotation.copy(bodyStateRef.current.rotation);

          if (shadow) {
            shadow.visible = true;
            const bounds = worldBoundsRef.current;
            const floorY = -bounds.halfHeight + 0.14;
            const shadowTargetY = telemetry.isRestingOnHand
              ? bodyStateRef.current.position.y - built.halfHeight * 0.85
              : floorY;
            const dist = Math.max(
              0,
              bodyStateRef.current.position.y - shadowTargetY
            );
            const scale = Math.max(0.35, 1.1 - dist * 0.16);
            shadow.position.set(bodyStateRef.current.position.x, shadowTargetY, -0.2);
            shadow.scale.set(scale * built.halfWidth * 1.5, scale, 1);
            (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
              0.08,
              0.52 - dist * 0.12
            );
          }

          if (now - lastTelemetryPush > 110) {
            lastTelemetryPush = now;
            onTelemetryRef.current(telemetry);
          }
        } else {
          if (built) built.group.visible = false;
          if (shadow) shadow.visible = false;
        }

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }

      tick();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        window.removeEventListener('resize', updateBounds);
        renderer.domElement.removeEventListener(
          'webglcontextlost',
          handleContextLost
        );
        renderer.domElement.removeEventListener(
          'webglcontextrestored',
          handleContextRestored
        );
        if (builtObjectRef.current) {
          scene.remove(builtObjectRef.current.group);
          builtObjectRef.current.dispose();
          builtObjectRef.current = null;
        }
        shadowGeo.dispose();
        shadowMat.dispose();
        shadowTex.dispose();
        envTexture.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === mount) {
          mount.removeChild(renderer.domElement);
        }
      };
    }, [handsRef]);

    // 2. Rebuild 3D Textured Mesh when materialized spec changes
    useEffect(() => {
      const scene = sceneRef.current;
      const renderer = rendererRef.current;
      if (!scene || !renderer) return;

      if (builtObjectRef.current) {
        scene.remove(builtObjectRef.current.group);
        builtObjectRef.current.dispose();
        builtObjectRef.current = null;
      }

      if (mode === 'play' && materialSpec && strokes.length > 0) {
        const built = buildTextured3DObject(strokes, materialSpec, {
          isSoftwareGl: isSoftwareGlRef.current,
          maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        });
        scene.add(built.group);
        builtObjectRef.current = built;

        // Reset body smoothly into center-top toss entrance if newly entering play
        const b = bodyStateRef.current;
        if (
          Math.abs(b.position.x) > worldBoundsRef.current.halfWidth ||
          Math.abs(b.position.y) > worldBoundsRef.current.halfHeight
        ) {
          b.position.set(0, 0.35, 0);
        }
      }
    }, [mode, materialSpec, strokes]);

    // 3. 2D AR Canvas Loop: Hand Skeleton, Gesture Drawing, Palm Cradles
    useEffect(() => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let running = true;
      let rafId = 0;

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize();
      window.addEventListener('resize', resize);

      const render2D = () => {
        if (!running) return;
        rafId = requestAnimationFrame(render2D);

        const w = window.innerWidth;
        const h = window.innerHeight;
        ctx.clearRect(0, 0, w, h);

        const hands = handsRef.current;
        const currentMode = modeRef.current;

        // Handle hand-gesture stroke drawing in Draw Mode
        if (currentMode === 'draw') {
          const activeIds = new Set<number>();

          for (const hand of hands) {
            activeIds.add(hand.id);
            const active = activeHandStrokesRef.current.get(hand.id);

            if (hand.isPinching) {
              const pt = {
                x: Math.min(0.99, Math.max(0.01, hand.pinchPoint.x)),
                y: Math.min(0.99, Math.max(0.01, hand.pinchPoint.y)),
              };
              if (!active) {
                activeHandStrokesRef.current.set(hand.id, {
                  id: `hand-${hand.id}-${Date.now()}`,
                  points: [pt],
                  color: strokeColorRef.current,
                  width: strokeWidthRef.current,
                });
              } else {
                const lastPt = active.points[active.points.length - 1];
                if (
                  !lastPt ||
                  Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) > 0.0045
                ) {
                  active.points.push(pt);
                }
              }
            } else if (active) {
              if (active.points.length >= 2) {
                onAddStrokeRef.current(active);
              }
              activeHandStrokesRef.current.delete(hand.id);
            }
          }

          // Finalize strokes if hand vanished from frame
          for (const [id, stroke] of activeHandStrokesRef.current.entries()) {
            if (!activeIds.has(id)) {
              if (stroke.points.length >= 2) {
                onAddStrokeRef.current(stroke);
              }
              activeHandStrokesRef.current.delete(id);
            }
          }

          // Draw committed strokes
          for (const s of strokesRef.current) {
            drawSmoothStroke(ctx, s.points, s.color, s.width, w, h);
          }
          // Draw active hand strokes
          for (const s of activeHandStrokesRef.current.values()) {
            drawSmoothStroke(ctx, s.points, s.color, s.width, w, h);
          }
          // Draw active pointer stroke
          if (pointerStrokeRef.current) {
            drawSmoothStroke(
              ctx,
              pointerStrokeRef.current.points,
              pointerStrokeRef.current.color,
              pointerStrokeRef.current.width,
              w,
              h
            );
          }
        } else if (currentMode === 'materializing') {
          // Keep sketch visible softly behind processing state
          ctx.save();
          ctx.globalAlpha = 0.65;
          for (const s of strokesRef.current) {
            drawSmoothStroke(ctx, s.points, s.color, s.width, w, h);
          }
          ctx.restore();
        }

        // Draw crisp hand AR landmarks & gesture affordances
        for (const hand of hands) {
          // Subtle skeleton lines
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 1.5;
          for (const [a, b] of HAND_CONNECTIONS) {
            const pa = hand.landmarks[a];
            const pb = hand.landmarks[b];
            if (!pa || !pb) continue;
            ctx.beginPath();
            ctx.moveTo(pa.x * w, pa.y * h);
            ctx.lineTo(pb.x * w, pb.y * h);
            ctx.stroke();
          }
          ctx.restore();

          if (currentMode === 'draw') {
            const px = hand.isPinching
              ? hand.pinchPoint.x * w
              : hand.indexTip.x * w;
            const py = hand.isPinching
              ? hand.pinchPoint.y * h
              : hand.indexTip.y * h;

            ctx.save();
            if (hand.isPinching) {
              ctx.fillStyle = strokeColorRef.current;
              ctx.beginPath();
              ctx.arc(px, py, Math.max(6, strokeWidthRef.current * 0.7), 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2;
              ctx.stroke();
            } else {
              // Hover aim reticle
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(px, py, 11, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = strokeColorRef.current;
              ctx.beginPath();
              ctx.arc(px, py, 3, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          } else if (currentMode === 'play') {
            if (hand.isPinching) {
              const px = hand.pinchPoint.x * w;
              const py = hand.pinchPoint.y * h;
              ctx.save();
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(px, py, 14, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            } else {
              // Render tactile palm cradle platform arc
              const cx = hand.palmCenter.x * w;
              const cy = hand.palmCenter.y * h - 18;
              const halfSpan = Math.max(48, hand.palmWidth * w * 0.75);
              ctx.save();
              ctx.translate(cx, cy);
              ctx.rotate(hand.palmAngle * 0.5);
              ctx.strokeStyle = hand.isOpenPalm
                ? 'rgba(251, 191, 36, 0.78)'
                : 'rgba(255, 255, 255, 0.35)';
              ctx.lineWidth = hand.isOpenPalm ? 3 : 2;
              ctx.beginPath();
              ctx.moveTo(-halfSpan, 4);
              ctx.quadraticCurveTo(0, -6, halfSpan, 4);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      };

      rafId = requestAnimationFrame(render2D);
      return () => {
        running = false;
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', resize);
      };
    }, [handsRef]);

    // 4. Mouse / Touch Fallback Drawing & Physics Grabbing
    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      soundEngine.unlock();
      const nx = e.clientX / window.innerWidth;
      const ny = e.clientY / window.innerHeight;
      e.currentTarget.setPointerCapture(e.pointerId);

      if (mode === 'draw') {
        pointerStrokeRef.current = {
          id: `ptr-${Date.now()}`,
          points: [{ x: nx, y: ny }],
          color: strokeColor,
          width: strokeWidth,
        };
      } else if (mode === 'play') {
        screenToWorld(nx, ny, worldBoundsRef.current, _tmpVec);
        const body = bodyStateRef.current;
        const built = builtObjectRef.current;
        const grabRadius = built ? built.boundingRadius * 1.8 + 0.45 : 1.2;
        if (
          Math.hypot(
            body.position.x - _tmpVec.x,
            body.position.y - _tmpVec.y
          ) <= grabRadius
        ) {
          body.heldByPointer = true;
          body.heldByHandId = null;
          body.velocity.set(0, 0, 0);
          lastPointerPosRef.current = {
            x: _tmpVec.x,
            y: _tmpVec.y,
            time: performance.now(),
          };
        } else {
          // Clicking near/below the object gives it a playful upward bounce nudge
          body.velocity.y = Math.max(body.velocity.y + 4.8, 5.5);
          body.velocity.x += (body.position.x - _tmpVec.x) * 1.4;
          body.angularVelocity.z += (Math.random() - 0.5) * 4;
          if (materialSpec) soundEngine.playImpact(materialSpec.material, 3.2);
        }
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const nx = e.clientX / window.innerWidth;
      const ny = e.clientY / window.innerHeight;

      if (mode === 'draw' && pointerStrokeRef.current) {
        const pts = pointerStrokeRef.current.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(nx - last.x, ny - last.y) > 0.0035) {
          pts.push({ x: nx, y: ny });
        }
      } else if (mode === 'play' && bodyStateRef.current.heldByPointer) {
        screenToWorld(nx, ny, worldBoundsRef.current, _tmpVec);
        const body = bodyStateRef.current;
        const now = performance.now();
        const prev = lastPointerPosRef.current;
        if (prev) {
          const dt = Math.max(0.008, (now - prev.time) / 1000);
          body.velocity.set(
            (_tmpVec.x - prev.x) / dt,
            (_tmpVec.y - prev.y) / dt,
            0
          );
          body.velocity.clampLength(0, 14);
        }
        body.position.x = _tmpVec.x;
        body.position.y = _tmpVec.y;
        body.rotation.y += 0.03;
        lastPointerPosRef.current = { x: _tmpVec.x, y: _tmpVec.y, time: now };
      }
    };

    const handlePointerUp = () => {
      if (mode === 'draw' && pointerStrokeRef.current) {
        const finished = pointerStrokeRef.current;
        pointerStrokeRef.current = null;
        if (finished.points.length >= 2) {
          onAddStroke(finished);
        }
      } else if (mode === 'play' && bodyStateRef.current.heldByPointer) {
        bodyStateRef.current.heldByPointer = false;
        bodyStateRef.current.angularVelocity.set(
          1.4,
          (Math.random() - 0.5) * 3,
          -bodyStateRef.current.velocity.x * 0.8
        );
        lastPointerPosRef.current = null;
      }
    };

    const showVideo = cameraStatus === 'ready' || cameraStatus === 'initializing';

    return (
      <div className="relative w-screen h-screen overflow-hidden bg-zinc-950">
        {/* Studio Fallback Backdrop when camera is unavailable or paused */}
        <div
          className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(39,39,42,0.75),rgba(9,9,11,1)_75%)]"
          aria-hidden="true"
        />

        {/* Mirrored Webcam Video Feed */}
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
            showVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />

        {/* Subtle Dark Contrast Vignette for Legible AR Overlay */}
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_52%,rgba(0,0,0,0.52)_100%)]"
          aria-hidden="true"
        />

        {/* 2D Interactive Drawing & Hand-Skeleton Overlay Canvas */}
        <canvas
          ref={overlayCanvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 z-10 touch-none cursor-crosshair"
        />

        {/* Three.js Transparent WebGL AR Object Layer */}
        <div
          ref={threeMountRef}
          className="pointer-events-none absolute inset-0 z-20"
        />

        {/* WebGL Context Lost Notice */}
        {contextLost && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-zinc-950/90">
            <p className="text-sm text-zinc-200">
              در حال بازیابی موتور گرافیکی سه‌بعدی...
            </p>
          </div>
        )}
      </div>
    );
  }
);
