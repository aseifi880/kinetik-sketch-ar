import * as THREE from 'three';
import type { MaterialSpec, Point2D, StrokePath } from '../types/ar';
import { generateProceduralPBRMaps, type ProceduralPBRMaps } from './textureGenerator';

export interface BuiltARObject {
  group: THREE.Group;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
  boundingRadius: number;
  maps: ProceduralPBRMaps;
  dispose: () => void;
}

function resamplePoints<T>(points: T[], targetCount: number): T[] {
  if (points.length <= 2) return points;
  const out: T[] = [];
  const step = Math.max(1, Math.floor(points.length / targetCount));
  for (let i = 0; i < points.length; i += step) {
    out.push(points[i]);
  }
  const last = points[points.length - 1];
  if (out[out.length - 1] !== last) {
    out.push(last);
  }
  return out;
}

export function isClosedStroke(points: Point2D[]): boolean {
  if (points.length < 10) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 0.04) return false;
  const first = points[0];
  const last = points[points.length - 1];
  const endDist = Math.hypot(last.x - first.x, last.y - first.y);
  return endDist < diag * 0.28;
}

function normalizePlanarUVs(
  geometry: THREE.BufferGeometry,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (!pos || !uv) return;
  const spanX = Math.max(0.001, maxX - minX);
  const spanY = Math.max(0.001, maxY - minY);
  const scale = Math.max(spanX, spanY);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const u = (x - minX) / scale + z * 0.35;
    const v = (y - minY) / scale + z * 0.35;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

export function countClosedLoops(strokes: StrokePath[]): number {
  return strokes.filter((s) => isClosedStroke(s.points)).length;
}

export function buildTextured3DObject(
  strokes: StrokePath[],
  spec: MaterialSpec,
  options: { isSoftwareGl: boolean; maxAnisotropy: number }
): BuiltARObject {
  const group = new THREE.Group();
  const maps = generateProceduralPBRMaps(spec, options.maxAnisotropy);

  const isCrystal = spec.material === 'crystal';
  const bumpScale =
    spec.material === 'clay' || spec.material === 'stone'
      ? 0.038
      : spec.material === 'bronze' || spec.material === 'wood'
      ? 0.026
      : 0.014;

  const primaryMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale,
    roughnessMap: maps.roughnessMap,
    roughness: spec.roughness,
    metalness: spec.metalness,
    clearcoat: spec.clearcoat,
    clearcoatRoughness: Math.max(0.06, spec.roughness * 0.35),
    anisotropy: spec.material === 'steel' ? 0.85 : 0,
    transmission: isCrystal && !options.isSoftwareGl ? 0.72 : 0,
    thickness: isCrystal ? 0.8 : 0,
    ior: isCrystal ? 1.54 : 1.5,
    transparent: isCrystal && options.isSoftwareGl,
    opacity: isCrystal && options.isSoftwareGl ? 0.68 : 1.0,
    envMapIntensity: 1.25,
  });

  // Complementary trim/ridge material with >= 0.25 roughness delta for tactile separation
  const accentRoughness =
    spec.roughness > 0.5
      ? Math.max(0.14, spec.roughness - 0.32)
      : Math.min(0.9, spec.roughness + 0.3);

  const trimMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.accentColor),
    bumpMap: maps.bumpMap,
    bumpScale: bumpScale * 0.7,
    roughness: accentRoughness,
    metalness: Math.min(0.95, spec.metalness + (spec.metalness > 0.4 ? 0.05 : 0.12)),
    clearcoat: Math.min(1, spec.clearcoat + 0.2),
    envMapIntensity: 1.3,
  });

  // Normalize all stroke coordinates into world space centered around origin
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0.4;
    maxX = 0.6;
    minY = 0.4;
    maxY = 0.6;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const span = Math.max(0.08, maxX - minX, maxY - minY);
  const targetWorldSpan = 1.48;
  const scaleFactor = targetWorldSpan / span;

  const toWorld2D = (p: Point2D): [number, number] => [
    (p.x - cx) * scaleFactor,
    -(p.y - cy) * scaleFactor, // flip screen Y to Three.js +Y up
  ];

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [primaryMaterial, trimMaterial];

  const bodyDepth = 0.22;
  const bevelThickness = 0.055;
  let hasSolidBody = false;

  // Compute area so outer silhouette becomes primary body, inner loops become embossed badges
  const closedInfo = strokes.map((s) => {
    const closed = isClosedStroke(s.points);
    const pts = s.points.map(toWorld2D);
    let area = 0;
    if (closed && pts.length > 2) {
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        area += x1 * y2 - x2 * y1;
      }
      area = Math.abs(area) * 0.5;
    }
    return { stroke: s, closed, pts, area };
  });

  // Extrude closed shapes into thick beveled 3D bodies
  const sortedClosed = [...closedInfo]
    .filter((item) => item.closed && item.area > 0.01)
    .sort((a, b) => b.area - a.area);

  const bodyBoundsMinX = (minX - cx) * scaleFactor;
  const bodyBoundsMaxX = (maxX - cx) * scaleFactor;
  const bodyBoundsMinY = -(maxY - cy) * scaleFactor;
  const bodyBoundsMaxY = -(minY - cy) * scaleFactor;

  sortedClosed.forEach((item, idx) => {
    const sampled = resamplePoints(item.pts, 64);
    const shape = new THREE.Shape();
    const first = sampled[0];
    shape.moveTo(first[0], first[1]);
    for (let i = 1; i < sampled.length; i++) {
      shape.lineTo(sampled[i][0], sampled[i][1]);
    }
    shape.closePath();

    const depth = idx === 0 ? bodyDepth : bodyDepth * 0.45;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize: 0.045,
      bevelSegments: 5,
      curveSegments: 20,
    });
    // Center extrusion around z = 0 (offset slightly forward for nested inner loops)
    const zOffset = idx === 0 ? -depth * 0.5 : bodyDepth * 0.5 + 0.02;
    geo.translate(0, 0, zOffset);
    normalizePlanarUVs(
      geo,
      bodyBoundsMinX,
      bodyBoundsMaxX,
      bodyBoundsMinY,
      bodyBoundsMaxY
    );
    geo.computeVertexNormals();
    if (geo.attributes.uv && geo.index) {
      geo.computeTangents();
    }

    const mesh = new THREE.Mesh(geo, idx === 0 ? primaryMaterial : trimMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    geometriesToDispose.push(geo);
    hasSolidBody = true;
  });

  // Sculpted 3D tube strokes (either primary structure for open drawings, or raised relief trim)
  const capGeo = new THREE.SphereGeometry(1, 14, 12);
  geometriesToDispose.push(capGeo);

  closedInfo.forEach((item) => {
    const rawPts = item.pts;
    if (rawPts.length < 2) return;

    const sampled = resamplePoints(rawPts, 48);
    // Deduplicate adjacent identical points so CatmullRomCurve3 never gets NaN tangents
    const cleanVecs: THREE.Vector3[] = [];
    for (const [wx, wy] of sampled) {
      const prev = cleanVecs[cleanVecs.length - 1];
      if (!prev || Math.hypot(wx - prev.x, wy - prev.y) > 0.012) {
        cleanVecs.push(new THREE.Vector3(wx, wy, 0));
      }
    }
    if (cleanVecs.length < 2) return;

    const curve = new THREE.CatmullRomCurve3(cleanVecs, item.closed);
    const tubeRadius = hasSolidBody
      ? Math.max(0.024, Math.min(0.045, item.stroke.width * 0.0045))
      : Math.max(0.048, Math.min(0.085, item.stroke.width * 0.008));

    const tubularSegments = Math.min(72, Math.max(16, cleanVecs.length * 2));
    const tubeGeo = new THREE.TubeGeometry(
      curve,
      tubularSegments,
      tubeRadius,
      12,
      item.closed
    );
    normalizePlanarUVs(
      tubeGeo,
      bodyBoundsMinX,
      bodyBoundsMaxX,
      bodyBoundsMinY,
      bodyBoundsMaxY
    );
    tubeGeo.computeVertexNormals();
    geometriesToDispose.push(tubeGeo);

    if (hasSolidBody) {
      // Embossed front and back relief ribs
      const frontZ = bodyDepth * 0.5 + bevelThickness * 0.55;
      const frontTube = new THREE.Mesh(tubeGeo, trimMaterial);
      frontTube.position.z = frontZ;
      frontTube.castShadow = true;
      group.add(frontTube);

      const backTube = new THREE.Mesh(tubeGeo, trimMaterial);
      backTube.position.z = -frontZ;
      group.add(backTube);
    } else {
      // Full sculptural line object using primary textured material + spherical joint caps
      const mainTube = new THREE.Mesh(tubeGeo, primaryMaterial);
      mainTube.castShadow = true;
      mainTube.receiveShadow = true;
      group.add(mainTube);

      if (!item.closed) {
        const startCap = new THREE.Mesh(capGeo, trimMaterial);
        startCap.position.copy(cleanVecs[0]);
        startCap.scale.setScalar(tubeRadius * 1.12);
        group.add(startCap);

        const endCap = new THREE.Mesh(capGeo, trimMaterial);
        endCap.position.copy(cleanVecs[cleanVecs.length - 1]);
        endCap.scale.setScalar(tubeRadius * 1.12);
        group.add(endCap);
      }
    }
  });

  // Compute accurate bounds after assembling the composite group
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Recenter children so group origin sits cleanly at geometric center of mass
  group.children.forEach((child) => {
    child.position.sub(center);
  });

  const halfWidth = Math.max(0.25, size.x * 0.5);
  const halfHeight = Math.max(0.25, size.y * 0.5);
  const halfDepth = Math.max(0.14, size.z * 0.5);
  const boundingRadius = Math.max(0.32, Math.hypot(halfWidth, halfHeight) * 0.72);

  return {
    group,
    halfWidth,
    halfHeight,
    halfDepth,
    boundingRadius,
    maps,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
      maps.dispose();
    },
  };
}
