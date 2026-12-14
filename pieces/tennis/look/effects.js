// The streak a fast racket head leaves in the air, drawn from a plain ribbon the engine draws. The hit bursts, the
// ball's trail and the winner's confetti are the effects piece's (play.js).
import * as THREE from "three";

/** How many frames back a racket's streak reaches, and how fast its head must move for one to show, metres a second. */
const SWING_TRAIL_FRAME_COUNT = 12;
const SWING_TRAIL_SPEED_M_PER_SEC = 5;
/** From the grip, where the streak runs along the racket: from the throat to the tip of the head, metres. */
const SWING_TRAIL_INNER_M = 0.3;
const SWING_TRAIL_TIP_M = 0.62;
const SWING_TRAIL_OPACITY = 0.5;

/**
 * A racket's streak: a ribbon through where its head has been these last frames, narrowing to a point at its tail and
 * fading as the swing slows. update(pose, speedMPerSec, deltaSec) once a frame with the racket's pose (racket.js).
 */
export function createSwingTrail(color) {
  const vertexCount = SWING_TRAIL_FRAME_COUNT * 2;
  const positions = new Float32Array(vertexCount * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const indices = [];
  for (let index = 0; index < SWING_TRAIL_FRAME_COUNT - 1; index += 1) {
    const a = index * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(indices);
  const tint = new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.55);
  const material = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  /** The head's last places, newest first: { tip, inner } each [x, y, z]. */
  const history = [];
  let shownShare = 0;
  return {
    mesh,
    update(pose, speedMPerSec, deltaSec) {
      if (!pose) {
        mesh.visible = false;
        return;
      }
      const at = (lengthM) => [pose.handM.x + pose.along.x * lengthM, pose.handM.y + pose.along.y * lengthM, pose.handM.z + pose.along.z * lengthM];
      history.unshift({ tip: at(SWING_TRAIL_TIP_M), inner: at(SWING_TRAIL_INNER_M) });
      if (history.length > SWING_TRAIL_FRAME_COUNT) history.length = SWING_TRAIL_FRAME_COUNT;
      const wantShare = Math.min(1, Math.max(0, (speedMPerSec - SWING_TRAIL_SPEED_M_PER_SEC) / 6));
      shownShare += (wantShare - shownShare) * (1 - Math.exp(-deltaSec * (wantShare > shownShare ? 30 : 8)));
      material.opacity = SWING_TRAIL_OPACITY * shownShare;
      mesh.visible = shownShare > 0.02;
      if (!mesh.visible) return;
      for (let index = 0; index < SWING_TRAIL_FRAME_COUNT; index += 1) {
        const place = history[Math.min(index, history.length - 1)];
        // The ribbon narrows toward its tail: its inner edge closes in on the tip.
        const narrowShare = index / (SWING_TRAIL_FRAME_COUNT - 1);
        for (let axis = 0; axis < 3; axis += 1) {
          positions[index * 6 + axis] = place.tip[axis];
          positions[index * 6 + 3 + axis] = place.inner[axis] + (place.tip[axis] - place.inner[axis]) * narrowShare;
        }
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}
