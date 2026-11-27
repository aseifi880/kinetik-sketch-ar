import * as THREE from 'three';
import type { HandCradleData, MaterialSpec, PhysicsTelemetry } from '../types/ar';
import { soundEngine } from './sound';

export interface RigidBodyState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Euler;
  angularVelocity: THREE.Vector3;
  heldByHandId: number | null;
  heldByPointer: boolean;
  isRestingOnHand: boolean;
  bounceCount: number;
}

export interface WorldBounds {
  halfWidth: number;
  halfHeight: number;
}

export function createInitialBodyState(): RigidBodyState {
  return {
    position: new THREE.Vector3(0, 0.35, 0),
    velocity: new THREE.Vector3(0, 0.8, 0),
    rotation: new THREE.Euler(0.12, -0.18, 0),
    angularVelocity: new THREE.Vector3(0.25, 0.65, 0.1),
    heldByHandId: null,
    heldByPointer: false,
    isRestingOnHand: false,
    bounceCount: 0,
  };
}

export function screenToWorld(
  nx: number,
  ny: number,
  bounds: WorldBounds,
  out: THREE.Vector3
): THREE.Vector3 {
  out.set(
    (nx - 0.5) * 2 * bounds.halfWidth,
    -(ny - 0.5) * 2 * bounds.halfHeight,
    0
  );
  return out;
}

const _handPos = new THREE.Vector3();
const _palmPos = new THREE.Vector3();
const _leftPos = new THREE.Vector3();
const _rightPos = new THREE.Vector3();

export function stepRigidBodyPhysics(
  body: RigidBodyState,
  objectHalfHeight: number,
  objectRadius: number,
  spec: MaterialSpec,
  hands: HandCradleData[],
  bounds: WorldBounds,
  gravityScale: number,
  bouncinessOverride: number | null,
  dt: number
): PhysicsTelemetry {
  const clampedDt = Math.min(0.033, Math.max(0.001, dt));
  const restitution = bouncinessOverride ?? spec.bounciness;
  const gravity = -9.4 * gravityScale * (0.78 + spec.massKg * 0.12);

  body.isRestingOnHand = false;

  // 1. Check pinch-grab by either hand (skip if pointer is dragging)
  if (!body.heldByPointer) {
    if (body.heldByHandId !== null) {
      const grabbingHand = hands.find(
        (h) => h.id === body.heldByHandId && h.isPinching
      );
      if (grabbingHand) {
        screenToWorld(
          grabbingHand.pinchPoint.x,
          grabbingHand.pinchPoint.y,
          bounds,
          _handPos
        );
        const prevX = body.position.x;
        const prevY = body.position.y;
        const followAlpha = 1 - Math.exp(-26 * clampedDt);
        body.position.x = THREE.MathUtils.lerp(body.position.x, _handPos.x, followAlpha);
        body.position.y = THREE.MathUtils.lerp(body.position.y, _handPos.y, followAlpha);
        body.position.z = THREE.MathUtils.lerp(body.position.z, 0.28, followAlpha);

        const instVx = (body.position.x - prevX) / clampedDt;
        const instVy = (body.position.y - prevY) / clampedDt;
        body.velocity.x = THREE.MathUtils.lerp(body.velocity.x, instVx, 0.5);
        body.velocity.y = THREE.MathUtils.lerp(body.velocity.y, instVy, 0.5);
        body.velocity.z = 0;

        // Tilt subtly with hand orientation while inspecting
        body.rotation.z = THREE.MathUtils.lerp(
          body.rotation.z,
          -grabbingHand.palmAngle * 0.65,
          0.2
        );
        body.rotation.y += clampedDt * 0.6;
        body.angularVelocity.set(0.2, 0.6, -grabbingHand.velocity.x * 1.4);

        return {
          speed: body.velocity.length(),
          altitude: body.position.y + bounds.halfHeight,
          isHeld: true,
          isRestingOnHand: false,
          bounceCount: body.bounceCount,
        };
      } else {
        // Released pinch: boost release throw velocity
        body.heldByHandId = null;
        body.velocity.multiplyScalar(1.15);
        body.velocity.clampLength(0, 14);
      }
    } else {
      for (const h of hands) {
        if (!h.isPinching) continue;
        screenToWorld(h.pinchPoint.x, h.pinchPoint.y, bounds, _handPos);
        const dist = Math.hypot(
          body.position.x - _handPos.x,
          body.position.y - _handPos.y
        );
        if (dist < objectRadius * 1.35 + 0.35) {
          body.heldByHandId = h.id;
          body.velocity.set(0, 0, 0);
          return {
            speed: 0,
            altitude: body.position.y + bounds.halfHeight,
            isHeld: true,
            isRestingOnHand: false,
            bounceCount: body.bounceCount,
          };
        }
      }
    }
  }

  // If held by pointer, pointer handler manages position/velocity
  if (body.heldByPointer) {
    return {
      speed: body.velocity.length(),
      altitude: body.position.y + bounds.halfHeight,
      isHeld: true,
      isRestingOnHand: false,
      bounceCount: body.bounceCount,
    };
  }

  // 2. Integrate gravity & air drag
  body.velocity.y += gravity * clampedDt;
  const airDrag = Math.exp(-0.45 * clampedDt);
  body.velocity.x *= airDrag;
  body.velocity.z *= airDrag;

  body.position.addScaledVector(body.velocity, clampedDt);
  // Bring z back toward camera-aligned plane smoothly
  body.position.z = THREE.MathUtils.lerp(
    body.position.z,
    0,
    1 - Math.exp(-5 * clampedDt)
  );

  // Rotate with angular velocity
  body.rotation.x += body.angularVelocity.x * clampedDt;
  body.rotation.y += body.angularVelocity.y * clampedDt;
  body.rotation.z += body.angularVelocity.z * clampedDt;

  const angDrag = Math.exp(-0.65 * clampedDt);
  body.angularVelocity.multiplyScalar(angDrag);

  // 3. Hand palm cradle & tossing collisions
  const objectBottomOffset = Math.max(0.28, objectHalfHeight * 0.78);

  for (const h of hands) {
    if (h.isPinching) continue; // pinching hands grab instead of cradle

    screenToWorld(h.palmCenter.x, h.palmCenter.y, bounds, _palmPos);
    screenToWorld(h.palmLeft.x, h.palmLeft.y, bounds, _leftPos);
    screenToWorld(h.palmRight.x, h.palmRight.y, bounds, _rightPos);

    const handWorldVx = h.velocity.x * 2 * bounds.halfWidth;
    const handWorldVy = -h.velocity.y * 2 * bounds.halfHeight;

    const minHandX = Math.min(_leftPos.x, _rightPos.x) - objectRadius * 0.45;
    const maxHandX = Math.max(_leftPos.x, _rightPos.x) + objectRadius * 0.45;
    const cradleHalfWidth = Math.max(0.58, (maxHandX - minHandX) * 0.55);

    const dx = body.position.x - _palmPos.x;
    if (Math.abs(dx) <= cradleHalfWidth) {
      // Slope height along tilted palm
      const slopeOffset = Math.tan(-h.palmAngle * 0.5) * dx;
      const cradleSurfaceY = _palmPos.y + 0.16 + slopeOffset;
      const objBottomY = body.position.y - objectBottomOffset;
      const penetration = cradleSurfaceY - objBottomY;

      const relVy = body.velocity.y - handWorldVy;

      if (penetration >= -0.06 && penetration <= 0.85 && relVy <= 0.65) {
        // Place cleanly above the palm surface
        body.position.y = cradleSurfaceY + objectBottomOffset;

        const impactSpeed = Math.abs(relVy);

        if (handWorldVy > 1.25) {
          // Upward hand toss! Transfer real upward momentum + elastic launch
          const launchVy = handWorldVy * (1.18 + restitution * 0.28) + 1.6;
          body.velocity.y = Math.min(13.5, Math.max(3.2, launchVy));
          body.velocity.x += handWorldVx * 0.72 + (dx * 1.4);
          body.angularVelocity.z += -dx * 4.5 - handWorldVx * 0.4;
          body.angularVelocity.x += 2.2 + Math.random() * 1.5;
          body.angularVelocity.y += (Math.random() - 0.5) * 3.0;
          body.bounceCount += 1;
          soundEngine.playImpact(spec.material, Math.max(impactSpeed, handWorldVy));
        } else if (impactSpeed < 1.95 && Math.abs(handWorldVy) < 1.25) {
          // Steady open palm: balance / cradle smoothly above the hand!
          body.velocity.y = Math.max(0, handWorldVy);
          const carryAlpha = 1 - Math.exp(-12 * clampedDt);
          body.velocity.x = THREE.MathUtils.lerp(
            body.velocity.x,
            handWorldVx * 0.85 - dx * 2.2,
            carryAlpha
          );
          // Gentle settling upright + slight palm tilt response
          body.rotation.x = THREE.MathUtils.lerp(body.rotation.x, 0.08, 0.12);
          body.rotation.z = THREE.MathUtils.lerp(
            body.rotation.z,
            -h.palmAngle * 0.55,
            0.16
          );
          body.angularVelocity.x *= 0.85;
          body.angularVelocity.z *= 0.85;
          body.angularVelocity.y = THREE.MathUtils.lerp(
            body.angularVelocity.y,
            0.35,
            0.05
          );
          body.isRestingOnHand = true;
        } else {
          // Bouncing onto stationary/slow palm
          body.velocity.y = handWorldVy + impactSpeed * restitution;
          body.velocity.x += handWorldVx * 0.45 + dx * 1.1;
          body.angularVelocity.z += -dx * 3.2;
          body.angularVelocity.x += impactSpeed * 0.45;
          body.bounceCount += 1;
          soundEngine.playImpact(spec.material, impactSpeed);
        }
      }
    }
  }

  // 4. Viewport floor, ceiling, and side walls
  const floorY = -bounds.halfHeight + objectBottomOffset + 0.12;
  const ceilingY = bounds.halfHeight - objectBottomOffset - 0.08;
  const wallX = bounds.halfWidth - Math.max(0.35, objectRadius * 0.72);

  if (body.position.y < floorY) {
    body.position.y = floorY;
    const impactSpeed = Math.abs(body.velocity.y);
    if (impactSpeed > 1.15) {
      body.velocity.y = impactSpeed * restitution;
      body.velocity.x *= 1 - spec.friction * 0.28;
      body.angularVelocity.z = -body.velocity.x * 1.4;
      body.bounceCount += 1;
      soundEngine.playImpact(spec.material, impactSpeed);
    } else {
      body.velocity.y = 0;
      body.velocity.x *= Math.exp(-(2.5 + spec.friction * 4) * clampedDt);
      body.angularVelocity.multiplyScalar(0.88);
    }
  } else if (body.position.y > ceilingY) {
    body.position.y = ceilingY;
    if (body.velocity.y > 0) {
      const impactSpeed = body.velocity.y;
      body.velocity.y = -impactSpeed * Math.min(0.65, restitution);
      soundEngine.playImpact(spec.material, impactSpeed * 0.7);
    }
  }

  if (body.position.x < -wallX) {
    body.position.x = -wallX;
    if (body.velocity.x < 0) {
      const impactSpeed = Math.abs(body.velocity.x);
      body.velocity.x = impactSpeed * restitution;
      body.angularVelocity.z += impactSpeed * 0.8;
      if (impactSpeed > 1.0) soundEngine.playImpact(spec.material, impactSpeed);
    }
  } else if (body.position.x > wallX) {
    body.position.x = wallX;
    if (body.velocity.x > 0) {
      const impactSpeed = Math.abs(body.velocity.x);
      body.velocity.x = -impactSpeed * restitution;
      body.angularVelocity.z -= impactSpeed * 0.8;
      if (impactSpeed > 1.0) soundEngine.playImpact(spec.material, impactSpeed);
    }
  }

  return {
    speed: body.velocity.length(),
    altitude: Math.max(0, body.position.y - floorY),
    isHeld: false,
    isRestingOnHand: body.isRestingOnHand,
    bounceCount: body.bounceCount,
  };
}
