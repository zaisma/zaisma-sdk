// A match, drawn: the stadium, the two players running and swinging where the rally says, each racket in its player's
// hand pointing where the phone points, the ball with its shadow and its trail, where it bounced, and the camera. The
// rally (rally.js) decides everything; this only shows it.
import * as THREE from "three";
import { createEngine } from "./pieces/@zaisma/engine/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { COURT } from "./court.js";
import { COURT_LOOK, ballLook, buildCourt, markLook } from "./look/court.js";
import { createPlayerLook } from "./look/players.js";

/**
 * The cameras: behind the near player, low enough to feel the court and high enough to read the far baseline; and the
 * television's, high behind the near end, for two players on one screen.
 */
const NEAR_CAMERA = { heightM: 5.6, behindM: 8.6, followShare: 0.5, lookAtZM: -2.5, fieldDeg: 46 };
const TV_CAMERA = { heightM: 10.5, behindM: 10.5, followShare: 0.15, lookAtZM: -1, fieldDeg: 44 };
/** How many places behind the ball its trail shows, and how fast it must fly for one, metres a second. */
const TRAIL_COUNT = 7;
const TRAIL_SPEED_M_PER_SEC = 9;
/** How long a bounce's mark stays, seconds. */
const MARK_DURATION_SEC = 1.6;
/** The arm: how far the upper arm leans out from hanging toward the racket's way. */
const UPPER_ARM_SHARE = 0.55;

/** A body's bone by its name, or null. */
function boneNamed(object, name) {
  let found = null;
  object.traverse((part) => {
    if (part.isBone && part.name === name && !found) found = part;
  });
  return found;
}

const arm = { from: new THREE.Vector3(), to: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Quaternion(), parentTurn: new THREE.Quaternion(), boneTurn: new THREE.Quaternion() };
/** Turns bone so the way from it to its child points along way (in the world). */
function pointBone(bone, child, way) {
  bone.updateMatrixWorld(true);
  bone.getWorldPosition(arm.from);
  child.getWorldPosition(arm.to);
  arm.way.subVectors(arm.to, arm.from).normalize();
  arm.turn.setFromUnitVectors(arm.way, way);
  bone.parent.getWorldQuaternion(arm.parentTurn);
  bone.getWorldQuaternion(arm.boneTurn);
  bone.quaternion.copy(arm.parentTurn.invert().multiply(arm.boneTurn.premultiply(arm.turn)));
  bone.updateMatrixWorld(true);
}

/** Opens the stadium in mount. Answers { showMatch(rally, looks), onRallyEvent(kind, details), whenSmooth, engine }. */
export async function startStadium({ mount }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const engine = await createEngine({ canvas });
  engine.set(COURT_LOOK);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(NEAR_CAMERA.fieldDeg, 1, 0.05, 220);
  const stadium = buildCourt({ scene });
  const { ball, shadow } = ballLook();
  ball.visible = false;
  shadow.visible = false;
  scene.add(ball, shadow);
  const trail = Array.from({ length: TRAIL_COUNT }, (_, index) => {
    const ghost = new THREE.Mesh(ball.geometry, new THREE.MeshBasicMaterial({ color: "#e8ff6a", transparent: true, opacity: 0.4 * (1 - index / TRAIL_COUNT), depthWrite: false }));
    ghost.scale.setScalar(1 - (index / TRAIL_COUNT) * 0.5);
    ghost.visible = false;
    scene.add(ghost);
    return ghost;
  });
  const trailPlaces = [];
  const mark = markLook();
  scene.add(mark);
  let markSec = 0;

  /** The match on show: the rally, and each side's drawn player. */
  let match = null;
  /** Each look, dressed once and kept, by its title. */
  const dressed = new Map();
  async function drawnFor(look) {
    if (dressed.has(look.title)) return dressed.get(look.title);
    const { body, racket } = await createPlayerLook(look);
    body.object.visible = false;
    racket.visible = false;
    scene.add(body.object, racket);
    const bones = Object.fromEntries(["right_upper_arm", "right_lower_arm", "right_hand"].map((name) => [name, boneNamed(body.object, name)]));
    const drawn = { body, racket, bones, mover: createMover({ measures: body.gaitMeasures }), facingRad: 0 };
    dressed.set(look.title, drawn);
    return drawn;
  }

  const look = { position: new THREE.Vector3(0, NEAR_CAMERA.heightM, COURT.halfLengthM + NEAR_CAMERA.behindM), target: new THREE.Vector3(0, 0.5, NEAR_CAMERA.lookAtZM), fieldDeg: NEAR_CAMERA.fieldDeg };
  camera.position.copy(look.position);
  const aimedAt = new THREE.Vector3().copy(look.target);

  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    engine.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    // A tall phone screen needs a wider view to keep both baselines.
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  const worldWay = new THREE.Vector3();
  const upperWay = new THREE.Vector3();
  const sideWay = new THREE.Vector3();
  const faceWay = new THREE.Vector3();
  const handPlace = new THREE.Vector3();
  const racketTurn = new THREE.Matrix4();
  /** One player this frame: where the rally has them, legs from their run, and the arm and racket where they point. */
  function drawPlayer(player, drawn, deltaSec) {
    const sign = player.side === 0 ? 1 : -1;
    const speedMPerSec = Math.hypot(player.velocityMPerSec.x, player.velocityMPerSec.z);
    // Facing the net, turning toward where they run when they really run.
    const netFacingRad = player.side === 0 ? Math.PI : 0;
    const runFacingRad = Math.atan2(player.velocityMPerSec.x, player.velocityMPerSec.z);
    const wantRad = speedMPerSec > 2.2 ? runFacingRad : netFacingRad;
    let turnRad = wantRad - drawn.facingRad;
    turnRad = Math.atan2(Math.sin(turnRad), Math.cos(turnRad));
    drawn.facingRad += turnRad * (1 - Math.exp(-deltaSec * 10));
    drawn.body.object.position.set(player.positionM.x, 0, player.positionM.z);
    drawn.body.object.rotation.y = drawn.facingRad;
    drawn.body.writePose(drawn.mover.update(deltaSec, { speedMPerSec: Math.min(speedMPerSec, 6), isOnGround: true }));
    drawn.body.update(deltaSec);
    drawn.body.object.updateMatrixWorld(true);
    const { right_upper_arm: upper, right_lower_arm: lower, right_hand: hand } = drawn.bones;
    if (!upper || !lower || !hand) return;
    // The racket's way in the world: the player's own frame turned to their end of the court.
    worldWay.set(player.pointing.x * sign, player.pointing.y, player.pointing.z * sign).normalize();
    // An arm never reaches across the chest further than a backhand does.
    upperWay.set(worldWay.x * UPPER_ARM_SHARE, worldWay.y * UPPER_ARM_SHARE - (1 - UPPER_ARM_SHARE), worldWay.z * UPPER_ARM_SHARE).normalize();
    pointBone(upper, lower, upperWay);
    const handChild = hand.children.find((child) => child.isBone) ?? null;
    pointBone(lower, hand, worldWay);
    if (handChild) pointBone(hand, handChild, worldWay);
    hand.getWorldPosition(handPlace);
    // The racket: its grip in the hand, its head along the way, its strings facing across the way, upright.
    sideWay.crossVectors(worldWay, new THREE.Vector3(0, 1, 0));
    if (sideWay.lengthSq() < 1e-4) sideWay.set(1, 0, 0);
    sideWay.normalize();
    faceWay.crossVectors(sideWay, worldWay).normalize();
    // Object x is the strings' face, -z the head: x = side, y = face's up, z = -way.
    racketTurn.makeBasis(sideWay, faceWay, worldWay.clone().negate());
    drawn.racket.quaternion.setFromRotationMatrix(racketTurn);
    drawn.racket.position.copy(handPlace).addScaledVector(worldWay, 0.06);
    drawn.racket.visible = true;
  }

  function drawBall(deltaSec) {
    const flying = (match?.rally.drawnBall ?? match?.rally.ball)?.() ?? null;
    ball.visible = Boolean(flying) && flying.positionM.y > -5;
    shadow.visible = ball.visible;
    if (!ball.visible) {
      trailPlaces.length = 0;
      for (const ghost of trail) ghost.visible = false;
      return;
    }
    ball.position.set(flying.positionM.x, flying.positionM.y, flying.positionM.z);
    shadow.position.set(flying.positionM.x, 0.006, flying.positionM.z);
    const heightShare = Math.min(1, flying.positionM.y / 4);
    shadow.scale.setScalar(1 + heightShare * 1.4);
    shadow.material.opacity = 0.38 * (1 - heightShare * 0.7);
    const speed = Math.hypot(flying.velocityMPerSec.x, flying.velocityMPerSec.y, flying.velocityMPerSec.z);
    trailPlaces.unshift(ball.position.clone());
    if (trailPlaces.length > TRAIL_COUNT * 2) trailPlaces.length = TRAIL_COUNT * 2;
    trail.forEach((ghost, index) => {
      const place = trailPlaces[(index + 1) * 2 - 1];
      ghost.visible = speed > TRAIL_SPEED_M_PER_SEC && Boolean(place);
      if (place) ghost.position.copy(place);
    });
    void deltaSec;
  }

  function aimCamera(deltaSec) {
    if (!match) return;
    const isTv = match.cameraKind === "tv";
    const setting = isTv ? TV_CAMERA : NEAR_CAMERA;
    const near = match.rally.players[0];
    const followX = near.positionM.x * setting.followShare;
    look.position.set(followX, setting.heightM, COURT.halfLengthM + setting.behindM);
    look.target.set(followX * 0.4, 0.4, setting.lookAtZM);
    // On a tall screen, widen the view so the whole court stays in.
    const aspect = camera.aspect;
    look.fieldDeg = aspect < 1 ? setting.fieldDeg + (1 - aspect) * 34 : setting.fieldDeg;
    const share = 1 - Math.exp(-deltaSec * 3);
    camera.position.lerp(look.position, share);
    aimedAt.lerp(look.target, share);
    camera.lookAt(aimedAt);
    if (Math.abs(camera.fov - look.fieldDeg) > 0.05) {
      camera.fov += (look.fieldDeg - camera.fov) * share;
      camera.updateProjectionMatrix();
    }
  }

  let lastMs = performance.now();
  let clockSec = 0;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    clockSec += deltaSec;
    if (match) {
      match.rally.update(deltaSec);
      match.rally.players.forEach((player, side) => drawPlayer(player, match.drawn[side], deltaSec));
    }
    drawBall(deltaSec);
    if (markSec > 0) {
      markSec -= deltaSec;
      mark.material.opacity = Math.min(1, markSec / 0.4) * 0.9;
      mark.visible = markSec > 0;
    }
    stadium.update(deltaSec, clockSec);
    aimCamera(deltaSec);
    engine.draw(scene, camera, nowMs);
  }
  requestAnimationFrame(frame);

  return {
    /**
     * Shows a match: rally is rally.js's, looks the two players' looks (look/players.js), and cameraKind "near"
     * (behind the near player) or "tv" (two players on one screen). Dresses both before it settles.
     */
    async showMatch(rally, looks, cameraKind) {
      const drawn = await Promise.all(looks.map(drawnFor));
      for (const each of dressed.values()) {
        each.body.object.visible = drawn.includes(each);
        each.racket.visible = drawn.includes(each);
      }
      match = { rally, drawn, cameraKind };
    },
    /** What the rally heard, shown: a bounce's mark, and the crowd. */
    onRallyEvent(kind, details) {
      if (kind === "bounce" && details.isIn !== undefined && match?.rally.stage() !== "called") {
        mark.position.set(details.positionM.x, 0.007, details.positionM.z);
        mark.material.color.set(details.isIn ? "#ffffff" : "#ff4d4d");
        markSec = MARK_DURATION_SEC;
        mark.visible = true;
      }
      if (kind === "call" && details.winnerSide !== null) stadium.cheer(details.call === "Winner" || details.call === "Ace" ? 100 : 55);
    },
    /** Dresses a look ahead of a match, so it starts at once. */
    dress: (look) => drawnFor(look),
    whenSmooth: () => engine.whenBuilt(),
    engine,
  };
}
