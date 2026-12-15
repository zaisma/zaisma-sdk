// The streak a fast racket head leaves in the air, drawn from a plain ribbon the engine draws. The hit bursts, the
// ball's trail and the winner's confetti are the effects piece's (play.js).
import * as THREE from "three";

/** How many frames back a racket's streak reaches, and how fast its head must move for one to show, metres a second. */
const SWING_TRAIL_FRAME_COUNT = 12;
const SWING_TRAIL_SPEED_M_PER_SEC = 5;
/** From the grip, where the streak runs along the racket: from the throat to the tip of the head, metres. */
const SWING_TRAIL_INNER_M = 0.3;
const SWING_TRAIL_TIP_M = 0.62;
const SWING_TRAIL_OPACITY_NUMBER = 0.5;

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
    const firstVertexIndex = index * 2;
    indices.push(firstVertexIndex, firstVertexIndex + 1, firstVertexIndex + 2, firstVertexIndex + 1, firstVertexIndex + 3, firstVertexIndex + 2);
  }
  geometry.setIndex(indices);
  const tint = new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.55);
  const material = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  /** The head's last places, newest first: { tip, inner } each [x, y, z]. */
  const history = [];
  let shownShareNumber = 0;
  return {
    mesh,
    update(pose, speedMPerSec, deltaSec) {
      if (!pose) {
        mesh.visible = false;
        return;
      }
      const placeAlong = (lengthM) => [pose.handM.x + pose.along.x * lengthM, pose.handM.y + pose.along.y * lengthM, pose.handM.z + pose.along.z * lengthM];
      history.unshift({ tip: placeAlong(SWING_TRAIL_TIP_M), inner: placeAlong(SWING_TRAIL_INNER_M) });
      if (history.length > SWING_TRAIL_FRAME_COUNT) history.length = SWING_TRAIL_FRAME_COUNT;
      const wantShareNumber = Math.min(1, Math.max(0, (speedMPerSec - SWING_TRAIL_SPEED_M_PER_SEC) / 6));
      shownShareNumber += (wantShareNumber - shownShareNumber) * (1 - Math.exp(-deltaSec * (wantShareNumber > shownShareNumber ? 30 : 8)));
      material.opacity = SWING_TRAIL_OPACITY_NUMBER * shownShareNumber;
      mesh.visible = shownShareNumber > 0.02;
      if (!mesh.visible) return;
      for (let index = 0; index < SWING_TRAIL_FRAME_COUNT; index += 1) {
        const place = history[Math.min(index, history.length - 1)];
        // The ribbon narrows toward its tail: its inner edge closes in on the tip.
        const narrowShareNumber = index / (SWING_TRAIL_FRAME_COUNT - 1);
        for (let axisIndex = 0; axisIndex < 3; axisIndex += 1) {
          positions[index * 6 + axisIndex] = place.tip[axisIndex];
          positions[index * 6 + 3 + axisIndex] = place.inner[axisIndex] + (place.tip[axisIndex] - place.inner[axisIndex]) * narrowShareNumber;
        }
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}
