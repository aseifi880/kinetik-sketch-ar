export type MaterialPresetId =
  | 'wood'
  | 'steel'
  | 'ceramic'
  | 'clay'
  | 'bronze'
  | 'crystal'
  | 'stone'
  | 'silicone';

export type MaterialSelection = 'auto' | MaterialPresetId;

export type AppMode = 'draw' | 'materializing' | 'play';

export interface Point2D {
  x: number; // normalized [0, 1] in mirrored viewport space
  y: number; // normalized [0, 1] in viewport space
}

export interface StrokePath {
  id: string;
  points: Point2D[];
  color: string;
  width: number; // normalized stroke width multiplier
}

export interface MaterialSpec {
  title: string;
  material: MaterialPresetId;
  baseColor: string;
  secondaryColor: string;
  accentColor: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  massKg: number;
  bounciness: number;
  friction: number;
  summary: string;
}

export interface HandCradleData {
  id: number;
  handedness: 'Left' | 'Right';
  isPinching: boolean;
  isOpenPalm: boolean;
  indexTip: Point2D;
  thumbTip: Point2D;
  pinchPoint: Point2D;
  palmCenter: Point2D;
  palmLeft: Point2D;
  palmRight: Point2D;
  palmAngle: number; // radians tilt in screen plane
  palmWidth: number; // normalized screen width
  velocity: Point2D; // normalized units/sec
  landmarks: Point2D[];
}

export interface PhysicsTelemetry {
  speed: number;
  altitude: number;
  isHeld: boolean;
  isRestingOnHand: boolean;
  bounceCount: number;
}

export interface MaterialPresetMeta {
  id: MaterialPresetId;
  label: string;
  swatch: string;
  defaultSpec: Omit<MaterialSpec, 'title' | 'summary'>;
}

export const MATERIAL_CATALOG: MaterialPresetMeta[] = [
  {
    id: 'wood',
    label: 'چوب بلوط',
    swatch: '#9c6635',
    defaultSpec: {
      material: 'wood',
      baseColor: '#a66d3b',
      secondaryColor: '#5c3618',
      accentColor: '#cfa06b',
      roughness: 0.56,
      metalness: 0.04,
      clearcoat: 0.28,
      massKg: 0.65,
      bounciness: 0.42,
      friction: 0.55,
    },
  },
  {
    id: 'steel',
    label: 'فولاد برس‌خورده',
    swatch: '#94a3b8',
    defaultSpec: {
      material: 'steel',
      baseColor: '#b8c4d0',
      secondaryColor: '#64748b',
      accentColor: '#e2e8f0',
      roughness: 0.24,
      metalness: 0.92,
      clearcoat: 0.2,
      massKg: 1.85,
      bounciness: 0.52,
      friction: 0.28,
    },
  },
  {
    id: 'ceramic',
    label: 'سرامیک لعاب‌دار',
    swatch: '#e7e5e4',
    defaultSpec: {
      material: 'ceramic',
      baseColor: '#ebe7df',
      secondaryColor: '#b8b0a2',
      accentColor: '#3b6e8c',
      roughness: 0.18,
      metalness: 0.02,
      clearcoat: 0.95,
      massKg: 0.9,
      bounciness: 0.38,
      friction: 0.34,
    },
  },
  {
    id: 'clay',
    label: 'سفال و رس',
    swatch: '#c26a4a',
    defaultSpec: {
      material: 'clay',
      baseColor: '#c46b4b',
      secondaryColor: '#87422a',
      accentColor: '#df9476',
      roughness: 0.85,
      metalness: 0.02,
      clearcoat: 0.0,
      massKg: 1.1,
      bounciness: 0.24,
      friction: 0.72,
    },
  },
  {
    id: 'bronze',
    label: 'برنز چکش‌کاری',
    swatch: '#b47b38',
    defaultSpec: {
      material: 'bronze',
      baseColor: '#c68b42',
      secondaryColor: '#593b18',
      accentColor: '#ecc078',
      roughness: 0.32,
      metalness: 0.88,
      clearcoat: 0.15,
      massKg: 2.2,
      bounciness: 0.48,
      friction: 0.35,
    },
  },
  {
    id: 'crystal',
    label: 'کریستال مات',
    swatch: '#93c5fd',
    defaultSpec: {
      material: 'crystal',
      baseColor: '#bfdbfe',
      secondaryColor: '#60a5fa',
      accentColor: '#eff6ff',
      roughness: 0.12,
      metalness: 0.08,
      clearcoat: 1.0,
      massKg: 1.05,
      bounciness: 0.45,
      friction: 0.2,
    },
  },
  {
    id: 'stone',
    label: 'سنگ گرانیت',
    swatch: '#78716c',
    defaultSpec: {
      material: 'stone',
      baseColor: '#7c7873',
      secondaryColor: '#44403c',
      accentColor: '#a8a29e',
      roughness: 0.82,
      metalness: 0.04,
      clearcoat: 0.04,
      massKg: 2.8,
      bounciness: 0.22,
      friction: 0.78,
    },
  },
  {
    id: 'silicone',
    label: 'سیلیکون ارتجاعی',
    swatch: '#f59e0b',
    defaultSpec: {
      material: 'silicone',
      baseColor: '#e67e22',
      secondaryColor: '#b3540c',
      accentColor: '#fbbf24',
      roughness: 0.62,
      metalness: 0.0,
      clearcoat: 0.12,
      massKg: 0.4,
      bounciness: 0.84,
      friction: 0.65,
    },
  },
];

export const STROKE_COLORS = [
  { id: 'amber', hex: '#f59e0b', label: 'کهربایی' },
  { id: 'ivory', hex: '#f4f4f5', label: 'عاجی' },
  { id: 'cobalt', hex: '#38bdf8', label: 'کبالت' },
  { id: 'coral', hex: '#fb7185', label: 'مرجانی' },
  { id: 'jade', hex: '#34d399', label: 'یشمی' },
];
