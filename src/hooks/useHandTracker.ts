import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import type { HandCradleData, Point2D } from '../types/ar';

export type CameraStatus =
  | 'initializing'
  | 'ready'
  | 'denied'
  | 'unavailable'
  | 'paused';

export type TrackerStatus = 'loading' | 'ready' | 'error';

interface PrevHandState {
  pinchPoint: Point2D;
  palmCenter: Point2D;
  velocity: Point2D;
  isPinching: boolean;
  timestamp: number;
}

export interface HandTrackerResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  handsRef: React.MutableRefObject<HandCradleData[]>;
  cameraStatus: CameraStatus;
  trackerStatus: TrackerStatus;
  handCount: number;
  cameraError: string | null;
  toggleCamera: () => void;
  retryCamera: () => void;
}

function mapVideoPointToMirroredViewport(
  lm: NormalizedLandmark,
  videoWidth: number,
  videoHeight: number,
  viewWidth: number,
  viewHeight: number
): Point2D {
  if (!videoWidth || !videoHeight || !viewWidth || !viewHeight) {
    return { x: 1 - lm.x, y: lm.y };
  }
  const videoAspect = videoWidth / videoHeight;
  const viewAspect = viewWidth / viewHeight;

  let x = 1 - lm.x; // mirrored horizontally
  let y = lm.y;

  if (viewAspect > videoAspect) {
    // Video is taller than viewport -> cropped vertically
    const scale = viewAspect / videoAspect;
    y = (y - 0.5) * scale + 0.5;
  } else {
    // Video is wider than viewport -> cropped horizontally
    const scale = videoAspect / viewAspect;
    x = (x - 0.5) * scale + 0.5;
  }

  return { x, y };
}

export function useHandTracker(): HandTrackerResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handsRef = useRef<HandCradleData[]>([]);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevHandsRef = useRef<Map<number, PrevHandState>>(new Map());
  const rafRef = useRef<number>(0);
  const lastVideoTimeRef = useRef<number>(-1);
  const pausedRef = useRef<boolean>(false);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [trackerStatus, setTrackerStatus] = useState<TrackerStatus>('loading');
  const [handCount, setHandCount] = useState<number>(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraTrigger, setCameraTrigger] = useState<number>(0);

  // Initialize MediaPipe HandLandmarker once
  useEffect(() => {
    let cancelled = false;

    async function initLandmarker() {
      try {
        setTrackerStatus('loading');
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        let landmarker: HandLandmarker;
        try {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/hand_landmarker.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        } catch {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/hand_landmarker.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        }

        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setTrackerStatus('ready');
      } catch (err) {
        if (!cancelled) {
          console.error('HandLandmarker initialization failed:', err);
          setTrackerStatus('error');
        }
      }
    }

    initLandmarker();

    return () => {
      cancelled = true;
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, []);

  // Initialize Webcam stream
  useEffect(() => {
    let cancelled = false;

    async function startWebcam() {
      if (pausedRef.current) {
        setCameraStatus('paused');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('unavailable');
        setCameraError('دسترسی به دوربین در این مرورگر پشتیبانی نمی‌شود.');
        return;
      }

      setCameraStatus('initializing');
      setCameraError(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setCameraStatus('ready');
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraStatus('denied');
          setCameraError(
            'دسترسی دوربین رد شد. همچنان می‌توانید با ماوس یا تاچ‌پد طراحی و پرتاب کنید.'
          );
        } else {
          setCameraStatus('unavailable');
          setCameraError(
            'دوربینی شناسایی نشد. می‌توانید مستقیماً با ماوس یا تاچ‌پد طراحی و بازی کنید.'
          );
        }
      }
    }

    startWebcam();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [cameraTrigger]);

  // Continuous hand landmark detection loop
  useEffect(() => {
    let running = true;

    const processFrame = () => {
      if (!running) return;
      rafRef.current = requestAnimationFrame(processFrame);

      const video = videoRef.current;
      const landmarker = landmarkerRef.current;

      if (
        pausedRef.current ||
        !video ||
        !landmarker ||
        video.readyState < 2 ||
        video.paused
      ) {
        return;
      }

      if (video.currentTime === lastVideoTimeRef.current) {
        return;
      }
      lastVideoTimeRef.current = video.currentTime;

      const now = performance.now();
      let result;
      try {
        result = landmarker.detectForVideo(video, now);
      } catch {
        return;
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const rectW = window.innerWidth;
      const rectH = window.innerHeight;

      const detected = result.landmarks ?? [];
      const nextHands: HandCradleData[] = [];
      const nextPrevMap = new Map<number, PrevHandState>();

      for (let i = 0; i < detected.length; i++) {
        const rawLms = detected[i];
        if (!rawLms || rawLms.length < 21) continue;

        const mapped = rawLms.map((lm) =>
          mapVideoPointToMirroredViewport(lm, vw, vh, rectW, rectH)
        );

        const wrist = mapped[0];
        const thumbTip = mapped[4];
        const indexMcp = mapped[5];
        const indexTip = mapped[8];
        const middleMcp = mapped[9];
        const middleTip = mapped[12];
        const ringTip = mapped[16];
        const pinkyMcp = mapped[17];
        const pinkyTip = mapped[20];

        // Reference palm scale using wrist -> middle MCP distance
        const palmScale = Math.max(
          0.04,
          Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y)
        );

        const pinchDist = Math.hypot(
          indexTip.x - thumbTip.x,
          indexTip.y - thumbTip.y
        );

        // Assign stable hand slot by handedness when available
        const rawHanded = result.handednesses?.[i]?.[0]?.categoryName;
        const handedness: 'Left' | 'Right' =
          rawHanded === 'Left' ? 'Right' : 'Left'; // mirrored camera flips Left/Right
        const handId = handedness === 'Left' ? 0 : 1;
        const prev = prevHandsRef.current.get(handId);

        // Hysteresis pinch threshold prevents jittery broken strokes
        const wasPinching = prev?.isPinching ?? false;
        const isPinching = wasPinching
          ? pinchDist < palmScale * 0.48
          : pinchDist < palmScale * 0.34;

        const rawPinchPoint = {
          x: thumbTip.x * 0.35 + indexTip.x * 0.65,
          y: thumbTip.y * 0.35 + indexTip.y * 0.65,
        };

        // Palm cradle sits across the upper palm & base of fingers
        const rawPalmCenter = {
          x: (wrist.x * 0.2 + indexMcp.x * 0.25 + middleMcp.x * 0.3 + pinkyMcp.x * 0.25),
          y: (wrist.y * 0.2 + indexMcp.y * 0.25 + middleMcp.y * 0.3 + pinkyMcp.y * 0.25),
        };

        // Smooth positions to eliminate sensor jitter
        const posAlpha = 0.55;
        const pinchPoint = prev
          ? {
              x: prev.pinchPoint.x + (rawPinchPoint.x - prev.pinchPoint.x) * posAlpha,
              y: prev.pinchPoint.y + (rawPinchPoint.y - prev.pinchPoint.y) * posAlpha,
            }
          : rawPinchPoint;

        const palmCenter = prev
          ? {
              x: prev.palmCenter.x + (rawPalmCenter.x - prev.palmCenter.x) * posAlpha,
              y: prev.palmCenter.y + (rawPalmCenter.y - prev.palmCenter.y) * posAlpha,
            }
          : rawPalmCenter;

        let velocity = { x: 0, y: 0 };
        if (prev) {
          const dtSec = Math.max(0.008, (now - prev.timestamp) / 1000);
          const instVx = (palmCenter.x - prev.palmCenter.x) / dtSec;
          const instVy = (palmCenter.y - prev.palmCenter.y) / dtSec;
          const velAlpha = 0.42;
          velocity = {
            x: prev.velocity.x + (instVx - prev.velocity.x) * velAlpha,
            y: prev.velocity.y + (instVy - prev.velocity.y) * velAlpha,
          };
        }

        // Open palm detection: middle, ring, pinky tips extended away from wrist
        const middleExt = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
        const ringExt = Math.hypot(ringTip.x - wrist.x, ringTip.y - wrist.y);
        const pinkyExt = Math.hypot(pinkyTip.x - wrist.x, pinkyTip.y - wrist.y);
        const isOpenPalm =
          !isPinching &&
          middleExt > palmScale * 1.35 &&
          (ringExt > palmScale * 1.15 || pinkyExt > palmScale * 1.05);

        // Palm tilt angle across index MCP -> pinky MCP
        const palmLeft = indexMcp.x < pinkyMcp.x ? indexMcp : pinkyMcp;
        const palmRight = indexMcp.x < pinkyMcp.x ? pinkyMcp : indexMcp;
        const palmAngle = Math.atan2(
          palmRight.y - palmLeft.y,
          Math.max(0.02, palmRight.x - palmLeft.x)
        );
        const palmWidth = Math.hypot(
          palmRight.x - palmLeft.x,
          palmRight.y - palmLeft.y
        );

        nextPrevMap.set(handId, {
          pinchPoint,
          palmCenter,
          velocity,
          isPinching,
          timestamp: now,
        });

        nextHands.push({
          id: handId,
          handedness,
          isPinching,
          isOpenPalm,
          indexTip,
          thumbTip,
          pinchPoint,
          palmCenter,
          palmLeft,
          palmRight,
          palmAngle,
          palmWidth,
          velocity,
          landmarks: mapped,
        });
      }

      prevHandsRef.current = nextPrevMap;
      handsRef.current = nextHands;
      setHandCount((prevCount) =>
        prevCount === nextHands.length ? prevCount : nextHands.length
      );
    };

    rafRef.current = requestAnimationFrame(processFrame);
    return () => {
      running = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const toggleCamera = useCallback(() => {
    pausedRef.current = !pausedRef.current;
    if (pausedRef.current) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      handsRef.current = [];
      setHandCount(0);
      setCameraStatus('paused');
    } else {
      setCameraTrigger((n) => n + 1);
    }
  }, []);

  const retryCamera = useCallback(() => {
    pausedRef.current = false;
    setCameraTrigger((n) => n + 1);
  }, []);

  return {
    videoRef,
    handsRef,
    cameraStatus,
    trackerStatus,
    handCount,
    cameraError,
    toggleCamera,
    retryCamera,
  };
}
