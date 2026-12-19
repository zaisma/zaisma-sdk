// What a player sees as a ball comes to them: the camera and the meeting ring. The camera works out one place behind the
// player from which the ball's whole flight in, the place they'll meet it and the court ahead are all in the picture
// with the player's body in none of their ways; it's there before the ball is, and holds still through the swing, so
// the eye has only the ball to follow. The meeting ring hangs where they'll meet it and closes as the ball arrives:
// swing as it shuts. The same file is in the pickleball and tennis starters; each gives its own setting (play.js).
import * as THREE from "three";
import { predictBall } from "./court.js";

/** The camera's in its place this long before the ball's moment, seconds, and takes at least this long to get there. */
const SETTLED_BEFORE_SEC = 0.35;
const QUICKEST_MOVE_SEC = 0.3;
/** After a hit or a miss it holds this long before it goes back to following, seconds. */
const HELD_AFTER_SEC = 0.18;
/** The ball's flight passes this clear of the player's middle in the picture, metres, below the top of their head. */
const BODY_CLEAR_M = 0.55;
const BODY_HEIGHT_M = 2;
/** The camera's place is looked for this far out past the meeting place, metres, a step at a time. */
const NEAREST_OUT_M = 0.2;
const FURTHEST_OUT_M = 2.2;
const OUT_STEP_M = 0.1;
/** What must be seen stays inside these shares of the picture's half width and half height (words sit along the bottom); the view widens by at most this, degrees. */
const ACROSS_IN_FRAME_SHARE_NUMBER = 0.8;
const UP_IN_FRAME_SHARE_NUMBER = 0.62;
const MOST_WIDENING_DEG = 16;
/** Held at the back wall, the camera rises this much for each metre it would have gone further back. */
const RISE_AT_BACK_PER_M = 0.45;

/** The ring closes over this long before the ball's moment, seconds, from this far round to the ball's own size, metres. */
const RING_CLOSES_OVER_SEC = 0.85;
const RING_OPEN_RADIUS_M = 0.8;
const RING_COLOR = "#e8ff6a";
/** A swing that meets the ball bursts the ring: for this long, seconds; gold when it was clean. */
const BURST_DURATION_SEC = 0.3;
const CLEAN_COLOR = "#ffe07a";
const UNCLEAN_COLOR = "#ffffff";

const headingOf = (fromM, toM) => Math.atan2(toM.x - fromM.x, -(toM.z - fromM.z));
const elevationOf = (fromM, toM) => Math.atan2(toM.y - fromM.y, Math.hypot(toM.x - fromM.x, toM.z - fromM.z));

/**
 * The camera and rings for a match's players. setting is { heightM, behindM, aheadM, aimHeightM, middleShare, fieldDeg }:
 * how high the camera stands and how far behind the meeting place, what it looks at ahead, and how wide it sees;
 * ballRadiusM the ball as it's drawn; clampXM(xM) and backZM keep it inside the walls.
 */
export function createHitView({ scene, camera, setting, ballRadiusM, clampXM, backZM }) {
  let move = null;
  let heldSec = 0;
  const aimAt = new THREE.Vector3();

  function ringMesh(innerShareNumber) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(innerShareNumber, 1, 48), new THREE.MeshBasicMaterial({ color: RING_COLOR, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    mesh.renderOrder = 20;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  }
  /** A meeting ring for each player who swings, made as they're needed. */
  const rings = [];
  const ringsOf = (playerIndex) => (rings[playerIndex] ??= { closing: ringMesh(0.9), place: ringMesh(0.8), burst: ringMesh(0.92), burstLeftSec: 0 });

  /** The camera's place and aim for a ball met as plan says: { place, aim, fieldDeg }. */
  function viewFor(plan, rally) {
    const { contactM, bodyM } = plan;
    const path = predictBall(rally.ball(), { sampleSec: 1 / 30, durationSec: Math.max(0.1, plan.contactSec - rally.nowSec()) });
    const sideSignNumber = Math.sign(contactM.x - bodyM.x) || 1;
    const wantZ = Math.max(contactM.z, bodyM.z) + setting.behindM;
    const place = { x: 0, y: setting.heightM + Math.max(0, wantZ - backZM) * RISE_AT_BACK_PER_M, z: Math.min(wantZ, backZM) };
    // The least far out from which nothing of the ball's flight passes behind the player.
    const isClearFrom = (xM) => path.every(({ positionM }) => {
      if (positionM.z >= bodyM.z) return true;
      const alongShareNumber = (bodyM.z - place.z) / (positionM.z - place.z);
      if (place.y + (positionM.y - place.y) * alongShareNumber > BODY_HEIGHT_M) return true;
      return (xM + (positionM.x - xM) * alongShareNumber - bodyM.x) * sideSignNumber >= BODY_CLEAR_M;
    });
    let outM = NEAREST_OUT_M;
    while (outM < FURTHEST_OUT_M && !isClearFrom(clampXM(contactM.x + sideSignNumber * outM))) outM += OUT_STEP_M;
    place.x = clampXM(contactM.x + sideSignNumber * outM);
    // Straight down the court, leaning to its middle; turned only as far as it takes to keep in what must be seen.
    const ahead = { x: place.x * (1 - setting.middleShare), y: setting.aimHeightM, z: contactM.z - setting.aheadM };
    const settledIndex = Math.max(0, path.length - 1 - Math.round(SETTLED_BEFORE_SEC * 30));
    const seen = [contactM, { x: bodyM.x, y: contactM.y, z: bodyM.z - 0.2 }, ...path.slice(settledIndex).map((sample) => sample.positionM), ...rally.players.filter((player) => player.side === 1).map((player) => ({ x: player.positionM.x, y: 1, z: player.positionM.z }))].filter((seenM) => seenM.z < place.z - 0.5);
    const wideDeg = camera.aspect < 1 ? setting.fieldDeg + (1 - camera.aspect) * 22 : setting.fieldDeg;
    const fit = (wantRad, anglesRad, halfRad) => {
      const lowRad = Math.min(...anglesRad);
      const highRad = Math.max(...anglesRad);
      const neededRad = Math.max(halfRad, (highRad - lowRad) / 2);
      return { rad: Math.max(highRad - neededRad, Math.min(lowRad + neededRad, wantRad)), neededRad };
    };
    const halfUpRad = (THREE.MathUtils.degToRad(wideDeg) / 2) * UP_IN_FRAME_SHARE_NUMBER;
    const halfAcrossRad = Math.atan(Math.tan(THREE.MathUtils.degToRad(wideDeg) / 2) * camera.aspect) * ACROSS_IN_FRAME_SHARE_NUMBER;
    const across = fit(headingOf(place, ahead), seen.map((seenM) => headingOf(place, seenM)), halfAcrossRad);
    const up = fit(elevationOf(place, ahead), seen.map((seenM) => elevationOf(place, seenM)), halfUpRad);
    const acrossDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.min(1.3, across.neededRad / ACROSS_IN_FRAME_SHARE_NUMBER)) / camera.aspect));
    const upDeg = THREE.MathUtils.radToDeg((2 * up.neededRad) / UP_IN_FRAME_SHARE_NUMBER);
    const flatM = 10;
    return {
      place: new THREE.Vector3(place.x, place.y, place.z),
      aim: new THREE.Vector3(place.x + Math.sin(across.rad) * flatM, place.y + Math.tan(up.rad) * flatM, place.z - Math.cos(across.rad) * flatM),
      fieldDeg: Math.min(wideDeg + MOST_WIDENING_DEG, Math.max(wideDeg, acrossDeg, upDeg)),
    };
  }

  return {
    /**
     * Moves the camera for the ball coming to player, if one is: aimedAt is the point it looks at now, and is moved with
     * it. Answers whether it held the camera this frame; when not, the camera is play.js's.
     */
    update(rally, player, aimedAt, deltaSec) {
      const nowSec = rally.nowSec();
      const plan = rally.ball() && rally.comingToSide() === player.side ? player.plan : null;
      if (plan && move?.plan !== plan) {
        // Aimed from where it looks now: both aims the same way off, so the turn between them is even.
        aimAt.copy(aimedAt).sub(camera.position).normalize().multiplyScalar(10).add(camera.position);
        move = { plan, fromSec: nowSec, toSec: Math.max(nowSec + QUICKEST_MOVE_SEC, plan.contactSec - SETTLED_BEFORE_SEC), fromPlace: camera.position.clone(), fromAim: aimAt.clone(), fromFieldDeg: camera.fov, view: viewFor(plan, rally) };
        heldSec = 0;
      }
      if (!move) return false;
      if (!plan) {
        heldSec += deltaSec;
        if (heldSec > HELD_AFTER_SEC) {
          move = null;
          return false;
        }
      }
      const shareNumber = Math.max(0, Math.min(1, (nowSec - move.fromSec) / (move.toSec - move.fromSec)));
      const easedShareNumber = shareNumber * shareNumber * shareNumber * (shareNumber * (shareNumber * 6 - 15) + 10);
      camera.position.lerpVectors(move.fromPlace, move.view.place, easedShareNumber);
      aimedAt.lerpVectors(move.fromAim, move.view.aim, easedShareNumber);
      camera.lookAt(aimedAt);
      camera.fov = move.fromFieldDeg + (move.view.fieldDeg - move.fromFieldDeg) * easedShareNumber;
      camera.updateProjectionMatrix();
      return true;
    },
    /** The meeting rings this frame: one for each player here who has a ball to swing at. */
    drawRings(rally, deltaSec) {
      const nowSec = rally?.nowSec() ?? 0;
      rally?.players.forEach((player, playerIndex) => {
        if (player.controller.kind !== "hand") return;
        const { closing, place, burst } = ringsOf(playerIndex);
        const plan = rally.ball() && rally.comingToSide() === player.side ? player.plan : null;
        const leftSec = plan ? plan.contactSec - nowSec : Infinity;
        const shownNumber = plan ? Math.max(0, Math.min(1, (RING_CLOSES_OVER_SEC - leftSec) / 0.2)) * Math.max(0, Math.min(1, 1 + leftSec / 0.2)) : 0;
        for (const mesh of [closing, place]) {
          mesh.visible = shownNumber > 0;
          if (!mesh.visible) continue;
          mesh.position.set(plan.contactM.x, plan.contactM.y, plan.contactM.z);
          mesh.quaternion.copy(camera.quaternion);
          mesh.material.opacity = shownNumber * (mesh === closing ? 0.95 : 0.45);
        }
        const smallestM = ballRadiusM * 2.2;
        place.scale.setScalar(smallestM);
        closing.scale.setScalar(smallestM + (RING_OPEN_RADIUS_M - smallestM) * Math.max(0, Math.min(1, leftSec / RING_CLOSES_OVER_SEC)));
        const { burstLeftSec } = rings[playerIndex];
        burst.visible = burstLeftSec > 0;
        if (!burst.visible) return;
        rings[playerIndex].burstLeftSec = burstLeftSec - deltaSec;
        const doneShareNumber = 1 - burstLeftSec / BURST_DURATION_SEC;
        burst.quaternion.copy(camera.quaternion);
        burst.scale.setScalar(smallestM + (1 - (1 - doneShareNumber) ** 3) * burst.userData.reachM);
        burst.material.opacity = (1 - doneShareNumber) * 0.9;
      });
    },
    /** A player's swing met the ball at positionM: the ring bursts, bigger the cleaner it was. */
    burst(playerIndex, positionM, cleanShareNumber) {
      const ring = ringsOf(playerIndex);
      ring.burst.position.set(positionM.x, positionM.y, positionM.z);
      ring.burst.material.color.set(cleanShareNumber >= 0.85 ? CLEAN_COLOR : UNCLEAN_COLOR);
      ring.burst.userData.reachM = 0.15 + cleanShareNumber * 0.45;
      ring.burstLeftSec = BURST_DURATION_SEC;
    },
    /** No match, or another: the rings gone, the camera play.js's. */
    clear() {
      move = null;
      for (const ring of rings) if (ring) for (const mesh of [ring.closing, ring.place, ring.burst]) mesh.visible = false;
    },
  };
}
