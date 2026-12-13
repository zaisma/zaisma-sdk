// A game, drawn: the stadium, the two players running and swinging where the rally says, each paddle exactly where the
// rally has it (so what's seen hitting is what hits), the ball with its shadow and its trail, where it bounced, and the
// camera. The rally (rally.js) decides everything; this only shows it.
import * as THREE from "three";
import { createEngine } from "./pieces/@zaisma/engine/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { COURT, predictBall } from "./court.js";
import { COURT_LOOK, ballLook, buildCourt, crowdTopAt, markLook } from "./look/court.js";
import { BODY_SCALE, createPlayerLook } from "./look/players.js";

/**
 * The cameras: close behind the near player, low enough that the paddle and the ball read big, high enough to see the
 * far baseline; and the television's, higher behind the near end, for two players on one screen.
 */
const NEAR_CAMERA = { heightM: 2.6, behindM: 3.6, followShare: 0.85, lookAtZM: -1.2, fieldDeg: 56 };
/** The near camera stands this far to the side away from the paddle, metres, so the body never hides the paddle or the ball. */
const NEAR_CAMERA_SIDE_M = 0.7;
/**
 * Stepped far back, the near camera goes on following into the stands, but always this far above the crowd's heads, so
 * none of them is ever in front of it; for each metre it rises, it aims this share nearer the player (at most this
 * share), so their whole body stays in view below it.
 */
const NEAR_CAMERA_OVER_CROWD_M = 0.6;
const NEAR_CAMERA_AIM_NEARER_PER_M = 0.8;
const NEAR_CAMERA_AIM_NEARER_SHARE = 0.7;
const TV_CAMERA = { heightM: 6.4, behindM: 6.2, followShare: 0.2, lookAtZM: -0.4, fieldDeg: 50 };
/** How many places behind the ball its trail shows, and how fast it must fly for one, metres a second. */
const TRAIL_COUNT = 7;
const TRAIL_SPEED_M_PER_SEC = 8;
/**
 * A ball coming at the near player shows where it will bounce first: a ring on their side of the court, in the ball's
 * colour, that closes in as the ball comes down to it. Head on, it's what says how deep the ball is.
 */
const LANDING_RING_COLOR = "#e8ff6a";
const LANDING_RING_OPACITY = 0.75;
/**
 * As a ball comes to the near player, their camera moves this far closer behind them and aims this share of the way
 * to where they'll meet it, so the ball grows as it comes and the meeting is seen up close; it eases back after.
 */
const NEAR_CAMERA_IN_M = 1.1;
const NEAR_CAMERA_IN_DOWN_M = 0.35;
const NEAR_CAMERA_AIM_BALL_SHARE = 0.35;
/** How long a bounce's mark stays, seconds. */
const MARK_DURATION_SEC = 1.6;
/** A standing player's shoulder, metres: lower than this, they lean in and bend to get down to the ball. */
const STANDING_SHOULDER_HEIGHT_M = 1.36;
const TORSO_LENGTH_M = 0.36 * BODY_SCALE;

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

/** How much of your own player shows from behind, 0 to 1: enough to see them run and swing, not enough to hide the paddle. */
const OWN_PLAYER_OPACITY = 0.3;

/** Draws a dressed player see-through on see-through copies of their materials, or whole again on their own. */
function seeThrough(drawn, isSeeThrough) {
  drawn.body.object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (!isSeeThrough) {
      if (mesh.userData.wholeMaterial) mesh.material = mesh.userData.wholeMaterial;
      return;
    }
    mesh.userData.wholeMaterial ??= mesh.material;
    mesh.userData.seeThroughMaterial ??= (() => {
      const copy = (material) => {
        const made = material.clone();
        made.transparent = true;
        made.opacity = OWN_PLAYER_OPACITY;
        return made;
      };
      return Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    })();
    mesh.material = mesh.userData.seeThroughMaterial;
  });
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
  const landing = markLook();
  landing.material = landing.material.clone();
  landing.material.color.set(LANDING_RING_COLOR);
  landing.visible = false;
  scene.add(landing);
  /** Where the ball now coming to the near player will first bounce: { positionM, atSec } on the rally's clock, or null. */
  let landingAt = null;
  /** How far the near camera has moved in toward a coming ball, from 0 to 1. */
  let inShare = 0;

  /** The match on show: the rally, and each side's drawn player. */
  let match = null;
  /** Each look, dressed once and kept, by its title. */
  const dressed = new Map();
  async function drawnFor(look) {
    if (dressed.has(look.title)) return dressed.get(look.title);
    const { body, paddle } = await createPlayerLook(look);
    body.object.visible = false;
    paddle.visible = false;
    scene.add(body.object, paddle);
    const bones = Object.fromEntries(["left", "right"].flatMap((side) => ["upper_arm", "lower_arm", "hand"].map((name) => [`${side}_${name}`, boneNamed(body.object, `${side}_${name}`)])));
    const drawn = { body, paddle, bones, mover: createMover({ measures: body.gaitMeasures }), facingRad: 0 };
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
  const lowerWay = new THREE.Vector3();
  const reachWay = new THREE.Vector3();
  const bendWay = new THREE.Vector3();
  const shoulderAt = new THREE.Vector3();
  const elbowAt = new THREE.Vector3();
  const wristAt = new THREE.Vector3();
  const handAt = new THREE.Vector3();
  const faceWay = new THREE.Vector3();
  const acrossWay = new THREE.Vector3();
  const backWay = new THREE.Vector3();
  const paddleTurn = new THREE.Matrix4();
  /** One player this frame: where the rally has them, legs from their run, bent to their shoulder's height, and the arm and paddle. */
  function drawPlayer(player, drawn, deltaSec) {
    const speedMPerSec = Math.hypot(player.velocityMPerSec.x, player.velocityMPerSec.z);
    // Facing the net, turning toward where they run when they really run.
    const netFacingRad = player.side === 0 ? Math.PI : 0;
    const runFacingRad = Math.atan2(player.velocityMPerSec.x, player.velocityMPerSec.z);
    const wantRad = speedMPerSec > 2.4 ? runFacingRad : netFacingRad;
    let turnRad = wantRad - drawn.facingRad;
    turnRad = Math.atan2(Math.sin(turnRad), Math.cos(turnRad));
    drawn.facingRad += turnRad * (1 - Math.exp(-deltaSec * 10));
    // Down to a low ball: a lean in from the hips, then the knees for the rest.
    const dropM = Math.max(0, STANDING_SHOULDER_HEIGHT_M - player.shoulderHeightM);
    const leanRad = Math.min(0.55, dropM * 1.4);
    const sinkM = Math.min(0.32, Math.max(0, dropM - TORSO_LENGTH_M * (1 - Math.cos(leanRad))));
    const riseM = Math.max(0, player.shoulderHeightM - STANDING_SHOULDER_HEIGHT_M);
    drawn.body.object.position.set(player.positionM.x, riseM - sinkM, player.positionM.z);
    drawn.body.object.rotation.set(0, drawn.facingRad, 0);
    drawn.body.writePose(drawn.mover.update(deltaSec, { speedMPerSec: Math.min(speedMPerSec, 6), isOnGround: true }));
    drawn.body.update(deltaSec);
    const spine = drawn.spineBone ?? (drawn.spineBone = boneNamed(drawn.body.object, "spine"));
    if (spine) spine.rotation.x += leanRad;
    drawn.body.object.updateMatrixWorld(true);
    const pose = player.paddle.pose();
    if (!pose) return;
    const handSide = player.handSide === "left" ? "left" : "right";
    const upper = drawn.bones[`${handSide}_upper_arm`];
    const lower = drawn.bones[`${handSide}_lower_arm`];
    const hand = drawn.bones[`${handSide}_hand`];
    worldWay.set(pose.along.x, pose.along.y, pose.along.z).normalize();
    if (upper && lower && hand) {
      // The arm reaches the paddle's handle: two bones from the drawn shoulder to where the rally has the hand, the elbow
      // bending down and out, and the wrist on along the paddle.
      upper.getWorldPosition(shoulderAt);
      lower.getWorldPosition(elbowAt);
      hand.getWorldPosition(wristAt);
      const upperLengthM = shoulderAt.distanceTo(elbowAt);
      const lowerLengthM = elbowAt.distanceTo(wristAt);
      handAt.set(pose.handM.x, pose.handM.y, pose.handM.z);
      reachWay.subVectors(handAt, shoulderAt);
      const reachM = Math.min(reachWay.length(), (upperLengthM + lowerLengthM) * 0.999);
      reachWay.normalize();
      // The elbow, in the plane of the reach and a bend pointing down and out to the paddle's side.
      bendWay.set(handSide === "left" ? -0.4 : 0.4, -1, 0);
      bendWay.addScaledVector(reachWay, -bendWay.dot(reachWay)).normalize();
      const alongM = (upperLengthM * upperLengthM - lowerLengthM * lowerLengthM + reachM * reachM) / (2 * reachM);
      const outM = Math.sqrt(Math.max(0, upperLengthM * upperLengthM - alongM * alongM));
      elbowAt.copy(shoulderAt).addScaledVector(reachWay, alongM).addScaledVector(bendWay, outM);
      upperWay.subVectors(elbowAt, shoulderAt).normalize();
      pointBone(upper, lower, upperWay);
      handAt.copy(shoulderAt).addScaledVector(reachWay, reachM);
      lowerWay.subVectors(handAt, elbowAt).normalize();
      pointBone(lower, hand, lowerWay);
      const handChild = hand.children.find((child) => child.isBone) ?? null;
      if (handChild) pointBone(hand, handChild, worldWay);
    }
    // The paddle where the rally has it: its face's middle, its face looking along its normal, its length along its way.
    faceWay.set(pose.normal.x, pose.normal.y, pose.normal.z).normalize();
    backWay.copy(worldWay).negate();
    acrossWay.crossVectors(backWay, faceWay).normalize();
    paddleTurn.makeBasis(faceWay, acrossWay, backWay);
    drawn.paddle.quaternion.setFromRotationMatrix(paddleTurn);
    drawn.paddle.position.set(pose.centerM.x, pose.centerM.y, pose.centerM.z);
    drawn.paddle.visible = true;
  }

  function drawBall() {
    // Online, the ball as it's drawn: eased onto the other player's shot as it arrives (online-game.js).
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
  }

  /** The ring where the coming ball will land: worked out once per shot, shown until it bounces or is hit. */
  function drawLanding() {
    const flying = match?.rally.ball() ?? null;
    const isComing = Boolean(flying) && match.rally.comingToSide() === 0 && flying.bounceCount === 0;
    if (!isComing) {
      landingAt = null;
      landing.visible = false;
      return;
    }
    if (!landingAt) {
      const bounce = predictBall(flying, { sampleSec: 1 / 120, durationSec: 3 }).find((sample) => sample.bounceCount > 0);
      landingAt = bounce && bounce.positionM.z > 0 ? { positionM: bounce.positionM, atSec: match.rally.nowSec() + bounce.sec } : { positionM: null, atSec: 0 };
    }
    if (!landingAt.positionM) {
      landing.visible = false;
      return;
    }
    const leftSec = Math.max(0, landingAt.atSec - match.rally.nowSec());
    landing.visible = true;
    landing.position.set(landingAt.positionM.x, 0.008, landingAt.positionM.z);
    landing.scale.setScalar(1 + Math.min(1.5, leftSec * 1.6));
    landing.material.opacity = LANDING_RING_OPACITY * Math.min(1, 0.35 + (1 - Math.min(1, leftSec)) * 0.65);
  }

  const meetPlace = new THREE.Vector3();
  function aimCamera(deltaSec) {
    if (!match) return;
    const isTv = match.cameraKind === "tv";
    const setting = isTv ? TV_CAMERA : NEAR_CAMERA;
    const near = match.rally.players[0];
    if (isTv) {
      const followX = near.positionM.x * setting.followShare;
      look.position.set(followX, setting.heightM, COURT.halfLengthM + setting.behindM);
      look.target.set(followX * 0.4, 0.4, setting.lookAtZM);
    } else {
      // Over the shoulder away from the paddle, following the player up and down the court.
      const paddleSign = near.handSide === "left" ? -1 : 1;
      const followX = near.positionM.x * setting.followShare - paddleSign * NEAR_CAMERA_SIDE_M;
      const followZ = near.positionM.z + setting.behindM;
      const heightM = Math.max(setting.heightM, crowdTopAt(followZ) + NEAR_CAMERA_OVER_CROWD_M);
      const nearer = Math.min(NEAR_CAMERA_AIM_NEARER_SHARE, (heightM - setting.heightM) * NEAR_CAMERA_AIM_NEARER_PER_M);
      // A ball on its way to the near player: the camera moves in behind them, and leans toward where they'll meet it.
      const flying = match.rally.ball();
      const isComing = Boolean(flying) && match.rally.comingToSide() === 0;
      inShare += ((isComing ? 1 : 0) - inShare) * (1 - Math.exp(-deltaSec * (isComing ? 2.2 : 1.2)));
      const meetM = near.plan?.contactM ?? null;
      look.position.set(followX, heightM - inShare * NEAR_CAMERA_IN_DOWN_M, followZ - inShare * NEAR_CAMERA_IN_M);
      look.target.set(near.positionM.x * setting.followShare * 0.6 + paddleSign * 0.3, 0.7, setting.lookAtZM + (near.positionM.z - setting.lookAtZM) * nearer);
      if (meetM) look.target.lerp(meetPlace.set(meetM.x, meetM.y, meetM.z), inShare * NEAR_CAMERA_AIM_BALL_SHARE);
    }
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
    drawBall();
    drawLanding();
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
     * Shows a game: rally is rally.js's, looks the two players' looks (look/players.js), and cameraKind "near"
     * (behind the near player) or "tv" (two players on one screen). Dresses both before it settles.
     */
    async showMatch(rally, looks, cameraKind) {
      const drawn = await Promise.all(looks.map(drawnFor));
      for (const each of dressed.values()) {
        each.body.object.visible = drawn.includes(each);
        each.paddle.visible = drawn.includes(each);
      }
      // Seen from behind, your own player stands between you and the paddle: they're drawn see-through, so the paddle
      // and the ball always show. Everyone else is drawn whole.
      for (const each of dressed.values()) {
        const isOwn = cameraKind === "near" && each === drawn[0];
        seeThrough(each, isOwn);
        // Your own paddle is drawn over everything near it, as sharp as a pointer: it's what you aim with.
        each.paddle.traverse((mesh) => {
          if (!mesh.isMesh) return;
          mesh.material.depthTest = !isOwn;
          mesh.renderOrder = isOwn ? 10 : 0;
        });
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
