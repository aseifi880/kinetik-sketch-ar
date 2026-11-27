import * as THREE from 'three';
import type { MaterialPresetId, MaterialSpec } from '../types/ar';

export interface ProceduralPBRMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : 'b47b48', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

// Fast deterministic 2D value noise for repeatable procedural PBR textures
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export function generateProceduralPBRMaps(
  spec: MaterialSpec,
  maxAnisotropy = 4
): ProceduralPBRMaps {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const [r1, g1, b1] = hexToRgb(spec.baseColor);
  const [r2, g2, b2] = hexToRgb(spec.secondaryColor);
  const [r3, g3, b3] = hexToRgb(spec.accentColor);

  const mat: MaterialPresetId = spec.material;

  // Precompute hammered dimple centers for bronze
  const dimples: Array<{ x: number; y: number; r: number }> = [];
  if (mat === 'bronze') {
    for (let i = 0; i < 95; i++) {
      dimples.push({
        x: hash2(i, 1.3) * size,
        y: hash2(i, 4.7) * size,
        r: 18 + hash2(i, 9.1) * 22,
      });
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = x / size;
      const ny = y / size;

      let blend = 0.5;
      let bumpVal = 0.5;
      let roughVal = spec.roughness;
      let accentMix = 0;

      if (mat === 'wood') {
        const warp = fbm(nx * 4.5, ny * 2.5, 4) * 0.42;
        const ring = Math.sin((nx * 14 + warp * 9) * Math.PI);
        const grain = ring * 0.5 + 0.5;
        const pores = hash2(x * 0.65, y * 0.08) * 0.25;
        blend = Math.min(1, Math.max(0, grain * 0.78 + pores * 0.22));
        bumpVal = 0.4 + grain * 0.45 - pores * 0.3;
        roughVal = Math.min(1, spec.roughness + (1 - grain) * 0.22);
      } else if (mat === 'steel') {
        const streak = fbm(nx * 2.5, ny * 64, 3);
        const micro = smoothNoise(nx * 16, ny * 120);
        blend = streak * 0.7 + micro * 0.3;
        bumpVal = 0.45 + (streak - 0.5) * 0.35;
        roughVal = Math.max(0.08, Math.min(0.65, spec.roughness + (micro - 0.5) * 0.22));
      } else if (mat === 'ceramic') {
        const wheel = Math.sin(ny * 48 * Math.PI) * 0.14;
        const speckle = hash2(x * 0.8, y * 0.8) > 0.988 ? 1 : 0;
        const cloud = fbm(nx * 5, ny * 5, 3);
        blend = Math.min(1, Math.max(0, cloud * 0.35 + 0.15 + wheel * 0.2));
        accentMix = speckle * 0.65;
        bumpVal = 0.5 + wheel * 0.25 - speckle * 0.2;
        roughVal = Math.max(0.05, spec.roughness + speckle * 0.35);
      } else if (mat === 'clay') {
        const coarse = fbm(nx * 9, ny * 9, 4);
        const grit = hash2(x * 0.9, y * 0.9);
        const toolMarks = Math.sin((nx * 10 + ny * 6 + coarse * 2) * Math.PI) * 0.25;
        blend = Math.min(1, Math.max(0, coarse * 0.7 + grit * 0.2 + toolMarks * 0.25));
        bumpVal = Math.min(1, Math.max(0, 0.3 + coarse * 0.5 + toolMarks * 0.3));
        roughVal = Math.min(0.98, spec.roughness + grit * 0.12);
      } else if (mat === 'bronze') {
        // Hammered dimple field (wrapped edges via nearest tile offset)
        let minD = 999;
        for (let i = 0; i < dimples.length; i++) {
          const d = dimples[i];
          let dx = Math.abs(x - d.x);
          let dy = Math.abs(y - d.y);
          if (dx > size * 0.5) dx = size - dx;
          if (dy > size * 0.5) dy = size - dy;
          const dist = Math.sqrt(dx * dx + dy * dy) / d.r;
          if (dist < minD) minD = dist;
        }
        const cup = Math.min(1, minD);
        const patina = fbm(nx * 7, ny * 7, 3);
        blend = Math.min(1, Math.max(0, (1 - cup) * 0.55 + patina * 0.35));
        accentMix = Math.max(0, (1 - cup) * 0.35);
        bumpVal = Math.min(1, Math.max(0, cup * 0.72 + patina * 0.18));
        roughVal = Math.min(0.85, spec.roughness + (1 - cup) * 0.25);
      } else if (mat === 'crystal') {
        const facet1 = Math.abs(fbm(nx * 7, ny * 7, 3) - 0.5) * 2;
        const facet2 = Math.abs(fbm(nx * 14 + 3.1, ny * 14 - 1.7, 2) - 0.5) * 2;
        const vein = Math.pow(1 - Math.min(facet1, facet2), 3);
        blend = Math.min(1, Math.max(0, facet1 * 0.6));
        accentMix = vein * 0.7;
        bumpVal = 0.5 + (facet1 - facet2) * 0.35;
        roughVal = Math.max(0.04, spec.roughness + vein * 0.28);
      } else if (mat === 'stone') {
        const strata = fbm(nx * 6, ny * 6, 4);
        const flecks = hash2(Math.floor(x / 2), Math.floor(y / 2));
        const darkMica = flecks < 0.14 ? 1 : 0;
        const lightQuartz = flecks > 0.88 ? 1 : 0;
        blend = Math.min(1, Math.max(0, strata * 0.65 + darkMica * 0.45));
        accentMix = lightQuartz * 0.75;
        bumpVal = Math.min(1, Math.max(0, strata * 0.65 + (flecks - 0.5) * 0.35));
        roughVal = Math.min(0.98, spec.roughness + (1 - strata) * 0.15);
      } else {
        // silicone
        const stipple = smoothNoise(nx * 75, ny * 75);
        const softGrad = fbm(nx * 3, ny * 3, 2);
        blend = softGrad * 0.25 + stipple * 0.15;
        bumpVal = 0.45 + stipple * 0.16;
        roughVal = Math.min(0.95, spec.roughness + stipple * 0.1);
      }

      let cr = lerpChannel(r1, r2, blend);
      let cg = lerpChannel(g1, g2, blend);
      let cb = lerpChannel(b1, b2, blend);

      if (accentMix > 0.01) {
        cr = lerpChannel(cr, r3, accentMix);
        cg = lerpChannel(cg, g3, accentMix);
        cb = lerpChannel(cb, b3, accentMix);
      }

      cImg.data[idx] = cr;
      cImg.data[idx + 1] = cg;
      cImg.data[idx + 2] = cb;
      cImg.data[idx + 3] = 255;

      const bByte = Math.round(Math.min(1, Math.max(0, bumpVal)) * 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = Math.round(Math.min(1, Math.max(0.04, roughVal)) * 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = configureTexture(colorCanvas, true, maxAnisotropy);
  const bumpMap = configureTexture(bumpCanvas, false, maxAnisotropy);
  const roughnessMap = configureTexture(roughCanvas, false, maxAnisotropy);

  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}
