// A match, drawn: the stadium, the two players running and swinging where the rally says, each racket exactly where
// the rally has it (so what's seen hitting is what hits), the ball with its shadow and its trail, where it bounced, and
// the camera. The rally (rally.js) decides everything; this only shows it.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { BALL, COURT, predictBall } from "./court.js";
import { BACK_WALL_M, COURT_LIGHTING, SIDE_WALL_M, ballLook, buildCourt, crowdTopAt, markLook } from "./look/court.js";
import { BODY_SCALE_NUMBER, createPlayerLook } from "./look/players.js";
import { createSwingTrail } from "./look/effects.js";
import { createEffects } from "./pieces/@zaisma/effects/index.js";

/**
 * The cameras: close behind the near player, low enough that the racket and the ball read big, high enough to see the
 * far baseline; and the television's, high behind the near end, for two players on one screen.
 */
const NEAR_CAMERA = { heightM: 3.3, behindM: 4.6, followShare: 0.85, lookAtZM: -5, fieldDeg: 52 };
/**
 * Serving, the camera sits behind the server on their racket side, level with the toss so their head never covers it:
 * this far behind, this high, this far out. It looks straight down the court, aheadM ahead at aimHeightM, leaning
 * boxShare of the way toward the box being served into: the toss, the racket swinging over and the box, all in.
 */
const SERVE_CAMERA = { behindM: 4.4, heightM: 1.95, sideM: 2, aimHeightM: 1.7, aheadM: 10, boxShare: 0.25 };
/** On a tall screen the view widens by this many degrees for each step the screen is taller than wide. */
const TALL_SCREEN_WIDENING_DEG = 22;
/**
 * The near camera stands this far to the side away from the racket, metres, and high, so the player stands low and to
 * one side of the picture and the racket and the ball are always seen past them, never through them.
 */
const NEAR_CAMERA_SIDE_M = 1.05;
/**
 * Following the ball: the camera eases its aim toward the ball at this rate a second; a ball higher than this, metres,
 * tilts it up (this share of each metre higher) and lifts it (this share, at most this far), so a lob is followed into
 * the sky and back down. Whatever it does, the ball stays inside this share of the picture's half height, and the near
 * player's feet inside this share below; when both can't, the view widens, by at most this many degrees.
 */
const BALL_FOLLOW_PER_SEC = 4;
const BALL_HIGH_FROM_M = 2.4;
const BALL_HIGH_TILT_SHARE_NUMBER = 0.55;
const BALL_HIGH_LIFT_SHARE_NUMBER = 0.16;
const BALL_HIGH_LIFT_M = 2.4;
const BALL_IN_FRAME_SHARE_NUMBER = 0.78;
const FEET_IN_FRAME_SHARE_NUMBER = 0.9;
const MOST_WIDENING_DEG = 26;
/** Across the court, the near camera turns this share of the way toward the ball, so a wide ball never leaves the picture. */
const BALL_PAN_SHARE_NUMBER = 0.3;
/**
 * Stepped far back, the near camera goes on following into the stands, but always this far above the crowd's heads, so
 * none of them is ever in front of it; for each metre it rises, it aims this share nearer the player (at most this
 * share), so their whole body stays in view below it.
 */
const NEAR_CAMERA_OVER_CROWD_M = 0.6;
const NEAR_CAMERA_AIM_NEARER_PER_M = 0.8;
const NEAR_CAMERA_AIM_NEARER_SHARE_NUMBER = 0.7;
const TV_CAMERA = { heightM: 10.5, behindM: 10.5, followShare: 0.15, lookAtZM: -1, fieldDeg: 44 };
/** How many places behind the ball its trail shows, and how fast it must fly for one, metres a second. */
const TRAIL_COUNT = 6;
const TRAIL_SPEED_M_PER_SEC = 6;
/**
 * The ball is drawn a little bigger than a real one, the same at every distance; a thin dark rim outlines it, this many
 * times its drawn size, so it stands out against the sky, the crowd and the court.
 */
const BALL_DRAWN_SCALE_NUMBER = 1.4;
const BALL_GLOW_SCALE_NUMBER = 1.35;
/**
 * A ball coming at the near player shows where it will bounce first: a ring on their side of the court, in the ball's
 * colour, that closes in as the ball comes down to it. Head on, it's what says how deep the ball is.
 */
const LANDING_RING_COLOR = "#e8ff6a";
const LANDING_RING_OPACITY_NUMBER = 0.75;
/**
 * The camera at the hit: out past where the racket meets the ball by sideM, behindM back from it, overM above it and
 * never under lowestM; as the ball comes within fromM, it drops by dropM and closes in by inM. It looks straight down the
 * court, aheadM ahead of the meeting point at aimHeightM, middleShare of the way back toward the court's middle. On a
 * tall screen it sits tallBackM further back.
 */
const HIT_CAMERA = { sideM: 2.3, behindM: 4.2, overM: 1.35, lowestM: 1.35, fromM: 16, dropM: 0.35, inM: 0.9, tallBackM: 1.4, aheadM: 14, aimHeightM: 0.6, middleShare: 0.3 };
/** A ball further than this from where the near player will meet it is kept in the picture first, ahead of their feet. */
const BALL_FIRST_FROM_DISTANCE_M = 9;
/** The steepest the camera looks up, radians. */
const MOST_LOOK_UP_RAD = 1.1;
/** How quickly the camera eases over to the hitting place once the ball is hit to the near player: about a second, never a snap, so the eye can stay on the ball. */
const HIT_CAMERA_EASE_PER_SEC = 1.8;
/** How quickly the camera's turn and tilt to keep the ball, the player and the hitting place in follow what they need. */
const FRAMING_EASE_PER_SEC = 10;
/**
 * While the ball is beyond whileBeyondZM (over the far half), the near camera eases forwardM toward the net and upM
 * higher, at outPerSec, and back at backPerSec as the ball returns.
 */
const FORWARD_CAMERA = { whileBeyondZM: -3, forwardM: 2.4, upM: 1.5, outPerSec: 1.2, backPerSec: 4.5 };
/** The camera's room: inside the side walls and the back wall, by this much. */
const CAMERA_WALL_ROOM_M = 1;
/** How far toward the picture's sides the player and the ball may sit: this share of the half-width. */
const ACROSS_IN_FRAME_SHARE_NUMBER = 0.8;
/** A ball flying faster than this, metres a second, trails hot: a big serve or a flat winner. */
const HOT_TRAIL_SPEED_M_PER_SEC = 30;
const HOT_TRAIL_COLOR = "#f4ffb8";
/**
 * The camera's kick as the near player hits: up to this far, metres, for a clean full swing, settling at this rate a
 * second; a winner or an ace kicks it harder.
 */
const CAMERA_KICK_M = 0.09;
/** The effects the match plays, from the effects piece's library. */
const EFFECT_NAMES = ["hit_light", "hit_critical", "dust_puff", "confetti", "firework_burst"];
const CAMERA_KICK_SETTLE_PER_SEC = 9;
/** A winner or an ace, played alone: the ball flies on at this share of its speed for this long, seconds, then speeds back up. */
const WINNER_SLOW_SHARE_NUMBER = 0.3;
const WINNER_SLOW_DURATION_SEC = 1.1;
/**
 * Before a match the camera flies in over the stadium: from this far out and high, metres, sweeping this far round,
 * radians, down to behind the near player.
 */
const INTRO_FROM_DISTANCE_M = 26;
const INTRO_FROM_HEIGHT_M = 21;
const INTRO_SWEEP_RAD = 2.5;
/** With no match on, the camera circles the stadium this far out and high, metres, this many radians a second. */
const IDLE_ORBIT_DISTANCE_M = 24;
const IDLE_ORBIT_HEIGHT_M = 8.5;
const IDLE_ORBIT_RAD_PER_SEC = 0.045;
/** Circling, the camera keeps this share of its distance across the court, so it stays inside the stands either side. */
const ORBIT_ACROSS_SHARE_NUMBER = 0.6;
/** The match's winner, shown: the camera circles them this far out and high, metres. */
const WINNER_ORBIT_DISTANCE_M = 5;
const WINNER_ORBIT_HEIGHT_M = 1.5;
/** How long a bounce's mark stays, seconds. */
const MARK_DURATION_SEC = 1.6;
/** A standing player's shoulder, metres: lower than this, they lean in and bend to get down to the ball. */
const STANDING_SHOULDER_HEIGHT_M = 1.36;
const TORSO_LENGTH_M = 0.36 * BODY_SCALE_NUMBER;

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
  const scene = new THREE.Scene();
  // The sun, the sky and the shadows: a summer afternoon (look/court.js), drawn by the engine the lighting makes.
  const lighting = await createLighting({ canvas, scene });
  lighting.settings.set(COURT_LIGHTING);
  const engine = lighting.engine;
  const camera = new THREE.PerspectiveCamera(NEAR_CAMERA.fieldDeg, 1, 0.05, 220);
  const stadium = buildCourt({ scene, lighting });
  const { ball, shadow, glow } = ballLook();
  ball.visible = false;
  shadow.visible = false;
  glow.visible = false;
  scene.add(ball, shadow, glow);
  const trail = Array.from({ length: TRAIL_COUNT }, (_, index) => {
    const ghost = new THREE.Mesh(ball.geometry, new THREE.MeshBasicMaterial({ color: "#e8ff6a", transparent: true, opacity: 0.5 * (1 - index / TRAIL_COUNT), depthWrite: false, toneMapped: false }));
    ghost.userData.shrinkShare = 1 - (index / TRAIL_COUNT) * 0.6;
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
  // The effects piece's: a burst where the strings meet the ball, a puff where it lands,
  // and confetti and fireworks for the winner.
  const effects = createEffects({ scene, lighting, settings: { look: "glowing" } });
  await effects.load(EFFECT_NAMES);
  /** What celebrates the winner while it plays. */
  let celebrations = [];
  const stopCelebrations = () => {
    for (const each of celebrations) each.stop();
    celebrations = [];
  };
  const shake = { leftM: 0, offset: new THREE.Vector3() };
  /** How fast the match's time runs against the clock's: slowed for a winner's last flight. */
  let timeShareNumber = 1;
  let slowLeftSec = 0;
  /** The flight in before a match: { leftSec, totalSec, resolve }, or null. */
  let intro = null;
  /** The match's winner, while they're shown: their side, or null. */
  let celebratedSide = null;
  /** Where the ball now coming to the near player will first bounce: { positionM, atSec } on the rally's clock, or null. */
  let landingAt = null;
  /** How far the near camera has moved in toward a coming ball, from 0 to 1. */
  let inShareNumber = 0;
  /** Which side of the near player the ball will be met: -1 left, 1 right, eased between. */
  let meetSideNumber = 1;
  const hitPlace = new THREE.Vector3();
  const hitAim = new THREE.Vector3();
  /** How far the near camera has come down behind the server, from 0 to 1. */
  let serveShareNumber = 0;
  /** How far the near camera has eased forward toward the net, from 0 to 1. */
  let forwardShareNumber = 0;
  /** Where the near player stood serving, as they tossed: the serve camera's place, or null. */
  let serveFromM = null;
  const servePlace = new THREE.Vector3();
  const serveAim = new THREE.Vector3();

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
    lighting.giveShadows(body.object, { canMove: true });
    lighting.giveShadows(racket, { canMove: true });
    lighting.giveContactShadow(body.object);
    const bones = Object.fromEntries(["left", "right"].flatMap((side) => ["upper_arm", "lower_arm", "hand"].map((name) => [`${side}_${name}`, boneNamed(body.object, `${side}_${name}`)])));
    const trail = createSwingTrail(look.racket ?? look.color);
    scene.add(trail.mesh);
    const drawn = { body, racket, bones, mover: createMover({ measures: body.gaitMeasures }), facingRad: 0, trail, color: look.color };
    dressed.set(look.title, drawn);
    return drawn;
  }

  const look = { position: new THREE.Vector3(0, NEAR_CAMERA.heightM, COURT.halfLengthM + NEAR_CAMERA.behindM), target: new THREE.Vector3(0, 0.5, NEAR_CAMERA.lookAtZM), fieldDeg: NEAR_CAMERA.fieldDeg };
  camera.position.copy(look.position);
  const aimedAt = new THREE.Vector3().copy(look.target);
  /** The near camera's aim before framing, and the framing's turn and tilt from it, eased so a new thing to keep in never jerks it. */
  const plainAim = new THREE.Vector3().copy(look.target);
  const framingShift = new THREE.Vector3();
  let wasFraming = false;

  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    lighting.setSize(widthPx, heightPx);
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
  const racketTurn = new THREE.Matrix4();
  /** One player this frame: where the rally has them, legs from their run, bent to their shoulder's height, and the arm and racket. */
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
    let pose = player.racket.pose();
    if (!pose) return;
    // The match's winner holds their racket up high, shaking it at the crowd.
    if (celebratedSide === player.side) {
      const swayM = Math.sin(clockSec * 7) * 0.12;
      const handSignNumber = player.handSide === "left" ? -1 : 1;
      const along = { x: handSignNumber * 0.15 + swayM, y: 0.97, z: 0.1 };
      pose = { ...pose, handM: { x: pose.shoulderM.x + handSignNumber * 0.08, y: pose.shoulderM.y + 0.6, z: pose.shoulderM.z }, along, normal: { x: 0, y: 0, z: player.side === 0 ? -1 : 1 } };
    }
    const handSide = player.handSide === "left" ? "left" : "right";
    const upper = drawn.bones[`${handSide}_upper_arm`];
    const lower = drawn.bones[`${handSide}_lower_arm`];
    const hand = drawn.bones[`${handSide}_hand`];
    worldWay.set(pose.along.x, pose.along.y, pose.along.z).normalize();
    if (upper && lower && hand) {
      // The arm reaches the racket's grip: two bones from the drawn shoulder to where the rally has the hand, the elbow
      // bending down and out, and the wrist on along the racket.
      upper.getWorldPosition(shoulderAt);
      lower.getWorldPosition(elbowAt);
      hand.getWorldPosition(wristAt);
      const upperLengthM = shoulderAt.distanceTo(elbowAt);
      const lowerLengthM = elbowAt.distanceTo(wristAt);
      handAt.set(pose.handM.x, pose.handM.y, pose.handM.z);
      reachWay.subVectors(handAt, shoulderAt);
      const reachM = Math.min(reachWay.length(), (upperLengthM + lowerLengthM) * 0.999);
      reachWay.normalize();
      // The elbow, in the plane of the reach and a bend pointing down and out to the racket's side.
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
    // The racket where the rally has it: its grip in the hand, its strings facing along its normal, its head along its way.
    faceWay.set(pose.normal.x, pose.normal.y, pose.normal.z).normalize();
    backWay.copy(worldWay).negate();
    acrossWay.crossVectors(backWay, faceWay).normalize();
    racketTurn.makeBasis(faceWay, acrossWay, backWay);
    drawn.racket.quaternion.setFromRotationMatrix(racketTurn);
    drawn.racket.position.set(pose.handM.x, pose.handM.y, pose.handM.z);
    drawn.racket.visible = true;
    drawn.trail.update(pose, player.racket.speedMPerSec(), deltaSec);
  }

  function drawBall() {
    // Online, the ball as it's drawn: eased onto the other player's shot as it arrives (online-game.js).
    const flying = (match?.rally.drawnBall ?? match?.rally.ball)?.() ?? null;
    ball.visible = Boolean(flying) && flying.positionM.y > -5;
    shadow.visible = ball.visible;
    glow.visible = ball.visible;
    if (!ball.visible) {
      trailPlaces.length = 0;
      for (const ghost of trail) ghost.visible = false;
      return;
    }
    ball.position.set(flying.positionM.x, flying.positionM.y, flying.positionM.z);
    const ballScaleNumber = BALL_DRAWN_SCALE_NUMBER;
    ball.scale.setScalar(ballScaleNumber);
    glow.position.copy(ball.position);
    glow.quaternion.copy(camera.quaternion);
    glow.scale.setScalar(ballScaleNumber * BALL_GLOW_SCALE_NUMBER);
    shadow.position.set(flying.positionM.x, 0.006, flying.positionM.z);
    const heightShareNumber = Math.min(1, flying.positionM.y / 4);
    shadow.scale.setScalar(ballScaleNumber * (1 + heightShareNumber * 1.4));
    shadow.material.opacity = 0.5 * (1 - heightShareNumber * 0.6);
    const speedMPerSec = Math.hypot(flying.velocityMPerSec.x, flying.velocityMPerSec.y, flying.velocityMPerSec.z);
    const isHot = speedMPerSec > HOT_TRAIL_SPEED_M_PER_SEC;
    if (trail[0].userData.isHot !== isHot) {
      for (const ghost of trail) {
        ghost.material.color.set(isHot ? HOT_TRAIL_COLOR : "#e8ff6a");
        ghost.userData.isHot = isHot;
      }
    }
    trailPlaces.unshift(ball.position.clone());
    if (trailPlaces.length > TRAIL_COUNT * 2) trailPlaces.length = TRAIL_COUNT * 2;
    trail.forEach((ghost, index) => {
      const place = trailPlaces[(index + 1) * 2 - 1];
      ghost.visible = speedMPerSec > TRAIL_SPEED_M_PER_SEC && Boolean(place);
      if (place) ghost.position.copy(place);
      ghost.scale.setScalar(ballScaleNumber * ghost.userData.shrinkShare);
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
    landing.material.opacity = LANDING_RING_OPACITY_NUMBER * Math.min(1, 0.35 + (1 - Math.min(1, leftSec)) * 0.65);
  }

  const followedBall = new THREE.Vector3(0, 1, 0);
  /** How far up from level a point is, seen from the camera, radians. */
  const elevationOf = (pointM) => Math.atan2(pointM.y - camera.position.y, Math.hypot(pointM.x - camera.position.x, pointM.z - camera.position.z));
  /**
   * Tilts the aim (aimedAt) so the ball stays inside the picture's top and the near player's feet inside its bottom;
   * answers how many degrees the view must widen when both can't fit.
   */
  function frameBallAndFeet(ballM, feetM, fieldDeg, isBallFirst = false) {
    const halfRad = THREE.MathUtils.degToRad(fieldDeg) / 2;
    let aimRad = elevationOf(aimedAt);
    const feetRad = elevationOf(feetM);
    // A ball still far off comes first: the camera looks up after it, and the feet wait.
    const lowestAimRad = isBallFirst ? Infinity : feetRad + halfRad * FEET_IN_FRAME_SHARE_NUMBER;
    let neededRad = 0;
    if (ballM) {
      const ballRad = elevationOf(ballM);
      const highestAimRad = ballRad - halfRad * BALL_IN_FRAME_SHARE_NUMBER;
      if (aimRad < highestAimRad) aimRad = Math.min(highestAimRad, lowestAimRad);
      // Ball above and feet below more than the picture holds: widen to hold both.
      neededRad = Math.max(0, (ballRad - feetRad) / (BALL_IN_FRAME_SHARE_NUMBER + FEET_IN_FRAME_SHARE_NUMBER) - halfRad);
    }
    if (aimRad > lowestAimRad) aimRad = lowestAimRad;
    aimRad = Math.min(MOST_LOOK_UP_RAD, aimRad);
    const flatM = Math.hypot(aimedAt.x - camera.position.x, aimedAt.z - camera.position.z);
    aimedAt.y = camera.position.y + Math.tan(aimRad) * flatM;
    return Math.min(MOST_WIDENING_DEG, THREE.MathUtils.radToDeg(neededRad * 2));
  }

  function clampCameraX(xM) {
    const mostM = SIDE_WALL_M - CAMERA_WALL_ROOM_M;
    return Math.max(-mostM, Math.min(mostM, xM));
  }

  function clampCameraZ(zM) {
    return Math.min(BACK_WALL_M - CAMERA_WALL_ROOM_M, zM);
  }

  /**
   * Across the picture: turns the aim so every place given (the player, where they'll meet the ball, the ball) is in,
   * and widens the view if they don't all fit. Answers the widening in degrees.
   */
  function frameAcross(placesM, fieldDeg) {
    const halfAcrossRad = Math.atan(Math.tan(THREE.MathUtils.degToRad(fieldDeg) / 2) * camera.aspect) * ACROSS_IN_FRAME_SHARE_NUMBER;
    const forwardRad = Math.atan2(aimedAt.x - camera.position.x, -(aimedAt.z - camera.position.z));
    let leftMostRad = 0;
    let rightMostRad = 0;
    for (const placeM of placesM) {
      if (!placeM || placeM.z > camera.position.z - 0.5) continue;
      let offRad = Math.atan2(placeM.x - camera.position.x, -(placeM.z - camera.position.z)) - forwardRad;
      leftMostRad = Math.min(leftMostRad, offRad);
      rightMostRad = Math.max(rightMostRad, offRad);
    }
    // Turn toward whichever side spills, as far as the other side allows.
    let turnRad = 0;
    if (rightMostRad > halfAcrossRad) turnRad = Math.min(rightMostRad - halfAcrossRad, halfAcrossRad + leftMostRad);
    else if (leftMostRad < -halfAcrossRad) turnRad = Math.max(leftMostRad + halfAcrossRad, rightMostRad - halfAcrossRad);
    if (turnRad !== 0) {
      const flatM = Math.hypot(aimedAt.x - camera.position.x, aimedAt.z - camera.position.z);
      const headingRad = forwardRad + turnRad;
      aimedAt.x = camera.position.x + Math.sin(headingRad) * flatM;
      aimedAt.z = camera.position.z - Math.cos(headingRad) * flatM;
      camera.lookAt(aimedAt);
    }
    const spreadRad = rightMostRad - leftMostRad;
    if (spreadRad <= halfAcrossRad * 2) return 0;
    const neededHalfAcrossRad = spreadRad / 2 / ACROSS_IN_FRAME_SHARE_NUMBER;
    const neededFieldDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(neededHalfAcrossRad) / camera.aspect));
    return Math.min(MOST_WIDENING_DEG, Math.max(0, neededFieldDeg - fieldDeg));
  }

  function aimCamera(deltaSec, realDeltaSec = deltaSec) {
    camera.position.sub(shake.offset);
    shake.offset.set(0, 0, 0);
    if (intro || !match) {
      // The stadium from above: circling it with no match on, or flying in to behind the near player before one.
      let angleRad = clockSec * IDLE_ORBIT_RAD_PER_SEC;
      let distanceM = IDLE_ORBIT_DISTANCE_M;
      let heightM = IDLE_ORBIT_HEIGHT_M;
      const target = look.target.set(0, 0.6, 0);
      if (intro) {
        // On the real clock, so a slow frame never draws the flight out.
        intro.leftSec -= realDeltaSec;
        const doneShareNumber = 1 - Math.max(0, intro.leftSec) / intro.totalSec;
        const easedShareNumber = doneShareNumber * doneShareNumber * (3 - 2 * doneShareNumber);
        angleRad = (1 - easedShareNumber) * INTRO_SWEEP_RAD;
        const endZ = COURT.halfLengthM + NEAR_CAMERA.behindM;
        distanceM = INTRO_FROM_DISTANCE_M + (endZ - INTRO_FROM_DISTANCE_M) * easedShareNumber;
        // It comes down late, so it stays above the stands until it's behind the near baseline.
        heightM = INTRO_FROM_HEIGHT_M + (NEAR_CAMERA.heightM - INTRO_FROM_HEIGHT_M) * easedShareNumber ** 3;
        target.set(0, 0.6, NEAR_CAMERA.lookAtZM * easedShareNumber);
        if (intro.leftSec <= 0) {
          intro.resolve();
          intro = null;
        }
      }
      const acrossShareNumber = intro ? ORBIT_ACROSS_SHARE_NUMBER + (1 - ORBIT_ACROSS_SHARE_NUMBER) * (1 - Math.max(0, intro.leftSec) / intro.totalSec) : ORBIT_ACROSS_SHARE_NUMBER;
      camera.position.set(Math.sin(angleRad) * distanceM * acrossShareNumber, heightM, Math.cos(angleRad) * distanceM);
      aimedAt.copy(target);
      camera.lookAt(aimedAt);
      wasFraming = false;
      const fieldDeg = camera.aspect < 1 ? NEAR_CAMERA.fieldDeg + (1 - camera.aspect) * TALL_SCREEN_WIDENING_DEG : NEAR_CAMERA.fieldDeg;
      if (Math.abs(camera.fov - fieldDeg) > 0.05) {
        camera.fov = fieldDeg;
        camera.updateProjectionMatrix();
      }
      return;
    }
    if (celebratedSide !== null) {
      // The winner, circled slowly, with the crowd behind them.
      const winner = match.rally.players[celebratedSide];
      const angleRad = (celebratedSide === 0 ? 0 : Math.PI) + Math.PI + Math.sin(clockSec * 0.25) * 0.9;
      look.position.set(winner.positionM.x + Math.sin(angleRad) * WINNER_ORBIT_DISTANCE_M, WINNER_ORBIT_HEIGHT_M, winner.positionM.z + Math.cos(angleRad) * WINNER_ORBIT_DISTANCE_M);
      // Aimed below their middle, so they stand high in the picture, clear of the result below.
      look.target.set(winner.positionM.x, 0.35, winner.positionM.z);
      const followShareNumber = 1 - Math.exp(-deltaSec * 1.6);
      camera.position.lerp(look.position, followShareNumber);
      aimedAt.lerp(look.target, followShareNumber);
      camera.lookAt(aimedAt);
      wasFraming = false;
      return;
    }
    const isTv = match.cameraKind === "tv";
    const setting = isTv ? TV_CAMERA : NEAR_CAMERA;
    const near = match.rally.players[0];
    if (isTv) {
      const followX = near.positionM.x * setting.followShare;
      look.position.set(followX, setting.heightM, COURT.halfLengthM + setting.behindM);
      look.target.set(followX * 0.4, 0.4, setting.lookAtZM);
    } else {
      // Behind the player, a little to their racket side, following them all over the court.
      const racketSignNumber = near.handSide === "left" ? -1 : 1;
      const followX = clampCameraX(near.positionM.x + racketSignNumber * NEAR_CAMERA_SIDE_M);
      const followZ = clampCameraZ(near.positionM.z + setting.behindM);
      const heightM = Math.max(setting.heightM, crowdTopAt(followZ) + NEAR_CAMERA_OVER_CROWD_M);
      const nearerShareNumber = Math.min(NEAR_CAMERA_AIM_NEARER_SHARE_NUMBER, (heightM - setting.heightM) * NEAR_CAMERA_AIM_NEARER_PER_M);
      look.position.set(followX, heightM, followZ);
      look.target.set(near.positionM.x * 0.6, 0.7, setting.lookAtZM + (near.positionM.z - setting.lookAtZM) * nearerShareNumber);
      // A ball on its way: the camera goes ahead of time to where the racket will meet it. Out past that point on its
      // own side, down near its height and close behind it, looking straight down the court: the strings, the player
      // beside them, the ball coming in and the court to aim at, all in the picture.
      const flying = match.rally.ball();
      const meetM = match.rally.comingToSide() === 0 ? near.plan?.contactM ?? null : null;
      inShareNumber += ((flying && meetM ? 1 : 0) - inShareNumber) * (1 - Math.exp(-deltaSec * (flying && meetM ? HIT_CAMERA_EASE_PER_SEC : 1.2)));
      if (meetM) {
        const acrossM = meetM.x - near.positionM.x;
        const meetSideSignNumber = Math.abs(acrossM) > 0.25 ? Math.sign(acrossM) : racketSignNumber;
        meetSideNumber += (meetSideSignNumber - meetSideNumber) * (1 - Math.exp(-deltaSec * HIT_CAMERA_EASE_PER_SEC));
        const ballToMeetM = flying ? Math.hypot(flying.positionM.x - meetM.x, flying.positionM.z - meetM.z) : 0;
        const nearShareNumber = Math.max(0, Math.min(1, 1 - ballToMeetM / HIT_CAMERA.fromM));
        // A tall screen is narrow: there the camera sits behind the gap between player and strings, further back.
        const tallShareNumber = Math.max(0, Math.min(1, (1 - camera.aspect) / 0.5));
        const besideX = meetM.x + meetSideNumber * HIT_CAMERA.sideM;
        const betweenX = (meetM.x + near.positionM.x) / 2;
        hitPlace.set(
          clampCameraX(besideX + (betweenX - besideX) * tallShareNumber),
          Math.max(HIT_CAMERA.lowestM, meetM.y + HIT_CAMERA.overM - nearShareNumber * HIT_CAMERA.dropM),
          clampCameraZ(meetM.z + HIT_CAMERA.behindM + tallShareNumber * HIT_CAMERA.tallBackM - nearShareNumber * HIT_CAMERA.inM),
        );
        // Aimed straight ahead down the court, leaning a little to its middle: the court you're hitting into, head on.
        // The meeting point and the player are held in the picture by the framing below.
        hitAim.set(hitPlace.x * (1 - HIT_CAMERA.middleShare), HIT_CAMERA.aimHeightM, meetM.z - HIT_CAMERA.aheadM);
        look.position.lerp(hitPlace, inShareNumber);
        look.target.lerp(hitAim, inShareNumber);
      }
      // The ball over on the far half: the camera eases forward toward the net and up a little, so the far court and
      // the ball on it are nearer; as the ball comes back over the net it eases back for the hit.
      const isFar = Boolean(flying) && flying.positionM.z < FORWARD_CAMERA.whileBeyondZM;
      forwardShareNumber += ((isFar ? 1 : 0) - forwardShareNumber) * (1 - Math.exp(-deltaSec * (isFar ? FORWARD_CAMERA.outPerSec : FORWARD_CAMERA.backPerSec)));
      look.position.z -= forwardShareNumber * FORWARD_CAMERA.forwardM;
      look.position.y += forwardShareNumber * FORWARD_CAMERA.upM;
      // Serving: down and in behind the server, aimed over the box across the net.
      const stage = match.rally.stage();
      const isServing = near.isServing && (stage === "serve_wait" || stage === "serve_toss");
      serveShareNumber += ((isServing ? 1 : 0) - serveShareNumber) * (1 - Math.exp(-deltaSec * (isServing ? 2.5 : 1.4)));
      if (!isServing) serveFromM = null;
      if (serveShareNumber > 0.001) {
        const boxX = -Math.sign(near.positionM.x || 1) * COURT.halfWidthM * 0.45;
        // Held where the server stood as they tossed: their step across under the ball moves them, never the camera,
        // so the ball stays put in the picture.
        if (stage === "serve_wait" || !serveFromM) serveFromM = { x: near.positionM.x, z: near.positionM.z };
        servePlace.set(clampCameraX(serveFromM.x + racketSignNumber * SERVE_CAMERA.sideM), SERVE_CAMERA.heightM, clampCameraZ(serveFromM.z + SERVE_CAMERA.behindM));
        serveAim.set(servePlace.x + (boxX - servePlace.x) * SERVE_CAMERA.boxShare, SERVE_CAMERA.aimHeightM, serveFromM.z - SERVE_CAMERA.aheadM);
        look.position.lerp(servePlace, serveShareNumber);
        look.target.lerp(serveAim, serveShareNumber);
      }
      // Following the ball while it's away: across toward it, and up after it when it goes high.
      if (flying) {
        followedBall.lerp(flying.positionM, 1 - Math.exp(-deltaSec * BALL_FOLLOW_PER_SEC));
        const overM = Math.max(0, followedBall.y - BALL_HIGH_FROM_M) * (1 - inShareNumber);
        look.target.x += (followedBall.x - look.target.x) * BALL_PAN_SHARE_NUMBER * (1 - inShareNumber);
        look.target.y += overM * BALL_HIGH_TILT_SHARE_NUMBER;
        look.position.y += Math.min(BALL_HIGH_LIFT_M, overM * BALL_HIGH_LIFT_SHARE_NUMBER);
      }
    }
    // On a tall screen, widen the view so the whole court stays in.
    const aspectNumber = camera.aspect;
    look.fieldDeg = aspectNumber < 1 ? setting.fieldDeg + (1 - aspectNumber) * TALL_SCREEN_WIDENING_DEG : setting.fieldDeg;
    // Quick enough to keep up with a sprint to the far corner.
    const followShareNumber = 1 - Math.exp(-deltaSec * (isTv ? 3 : 3.5));
    camera.position.lerp(look.position, followShareNumber);
    if (!wasFraming) {
      plainAim.copy(aimedAt);
      framingShift.set(0, 0, 0);
      wasFraming = true;
    }
    plainAim.lerp(look.target, followShareNumber);
    aimedAt.copy(plainAim);
    camera.lookAt(aimedAt);
    // The frame: the ball and the near player's feet both in the picture, tilting and then widening if it must.
    const flying = match.rally.ball();
    const ballMeetM = match.rally.comingToSide() === 0 ? near.plan?.contactM ?? near.positionM : near.positionM;
    // Eased forward, the camera looks at the far court and the ball, not down at the player's feet below it.
    const isBallFirst = (!isTv && forwardShareNumber > 0.3 && Boolean(flying) && flying.positionM.z < FORWARD_CAMERA.whileBeyondZM) || Boolean(flying) && Math.hypot(flying.positionM.x - ballMeetM.x, flying.positionM.z - ballMeetM.z) > BALL_FIRST_FROM_DISTANCE_M;
    look.fieldDeg += frameBallAndFeet(flying ? flying.positionM : null, { x: near.positionM.x, y: 0, z: near.positionM.z }, look.fieldDeg, isBallFirst);
    // Never a broken frame: a place that isn't a number is dropped for where the camera was.
    if (![camera.position.x, camera.position.y, camera.position.z, aimedAt.x, aimedAt.y, aimedAt.z, look.fieldDeg].every(Number.isFinite)) {
      camera.position.copy(look.position);
      aimedAt.copy(look.target);
      look.fieldDeg = setting.fieldDeg;
    }
    camera.lookAt(aimedAt);
    // The ball over on the far half is followed first: the player and where they'll meet it wait till it comes back.
    const isFollowingFarBall = forwardShareNumber > 0.3 && Boolean(flying) && flying.positionM.z < FORWARD_CAMERA.whileBeyondZM;
    if (!isTv) look.fieldDeg += frameAcross([isFollowingFarBall ? null : { x: near.positionM.x, y: 1, z: near.positionM.z }, !isFollowingFarBall && match.rally.comingToSide() === 0 ? near.plan?.contactM ?? null : null, flying?.positionM ?? null], look.fieldDeg);
    // The framing's turn and tilt, eased: quick enough to follow the ball, never a jump when something new must fit.
    framingShift.lerp(aimedAt.sub(plainAim), 1 - Math.exp(-deltaSec * FRAMING_EASE_PER_SEC));
    aimedAt.copy(plainAim).add(framingShift);
    camera.lookAt(aimedAt);
    if (Math.abs(camera.fov - look.fieldDeg) > 0.05) {
      camera.fov += (look.fieldDeg - camera.fov) * (1 - Math.exp(-deltaSec * 5));
      camera.updateProjectionMatrix();
    }
    // A kick: the camera knocked a little off its place, settling back.
    if (shake.leftM > 0.001) {
      shake.offset.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).multiplyScalar(shake.leftM);
      camera.position.add(shake.offset);
      shake.leftM *= Math.exp(-deltaSec * CAMERA_KICK_SETTLE_PER_SEC);
    }
  }

  let lastMs = performance.now();
  let clockSec = 0;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const realDeltaSec = Math.min(0.5, Math.max(0, (nowMs - lastMs) / 1000));
    const deltaSec = Math.min(0.05, realDeltaSec);
    lastMs = nowMs;
    clockSec += deltaSec;
    if (slowLeftSec > 0) {
      slowLeftSec -= deltaSec;
      timeShareNumber += ((slowLeftSec > 0.25 ? WINNER_SLOW_SHARE_NUMBER : 1) - timeShareNumber) * (1 - Math.exp(-deltaSec * 12));
    } else timeShareNumber = 1;
    const matchDeltaSec = deltaSec * timeShareNumber;
    if (match) {
      match.rally.update(matchDeltaSec);
      match.rally.players.forEach((player, side) => drawPlayer(player, match.drawn[side], matchDeltaSec));
    }
    drawBall();
    drawLanding();
    if (markSec > 0) {
      markSec -= deltaSec;
      mark.material.opacity = Math.min(1, markSec / 0.4) * 0.9;
      mark.visible = markSec > 0;
    }
    stadium.update(deltaSec, clockSec);
    aimCamera(deltaSec, realDeltaSec);
    effects.update(camera, nowMs);
    lighting.render(camera, nowMs);
  }
  requestAnimationFrame(frame);

  return {
    /**
     * Shows a match: rally is rally.js's, looks the two players' looks (look/players.js), and cameraKind "near"
     * (behind the near player) or "tv" (two players on one screen). Dresses both before it settles.
     */
    async showMatch(rally, looks, cameraKind, { isTimeBent = false } = {}) {
      const drawn = await Promise.all(looks.map(drawnFor));
      for (const each of dressed.values()) {
        each.body.object.visible = drawn.includes(each);
        each.racket.visible = drawn.includes(each);
        if (!drawn.includes(each)) each.trail.mesh.visible = false;
      }
      match = { rally, drawn, cameraKind, isTimeBent };
      celebratedSide = null;
      stopCelebrations();
      slowLeftSec = 0;
    },
    /** Flies the camera in over the stadium to behind the near player, over durationSec; settles when it's there. */
    flyIn(durationSec) {
      return new Promise((resolve) => {
        intro = { leftSec: durationSec, totalSec: durationSec, resolve };
      });
    },
    /** Shows the match's winner: the camera circles them, and confetti falls. */
    celebrate(side) {
      if (!match) return;
      celebratedSide = side;
      const winnerPositionM = match.rally.players[side].positionM;
      const color = match.drawn[side].color.toLowerCase();
      celebrations = [
        effects.play("confetti", { positionM: { x: winnerPositionM.x, y: 3.5, z: winnerPositionM.z }, scalePct: 140 }),
        effects.play("firework_burst", { positionM: { x: -9, y: 16, z: -6 }, color, scalePct: 160 }),
        effects.play("firework_burst", { positionM: { x: 9, y: 18, z: -10 }, scalePct: 160 }),
      ];
      setTimeout(() => celebratedSide === side && celebrations.push(effects.play("firework_burst", { positionM: { x: 0, y: 20, z: -16 }, color, scalePct: 200 })), 700);
      stadium.cheer(100);
    },
    /** Back to the stadium with no match on: the camera circles it. */
    leaveMatch() {
      match = null;
      celebratedSide = null;
      stopCelebrations();
      for (const each of dressed.values()) {
        each.body.object.visible = false;
        each.racket.visible = false;
        each.trail.mesh.visible = false;
      }
    },
    /** What the rally heard, shown: a bounce's mark, and the crowd. */
    onRallyEvent(kind, details) {
      if (kind === "hit" && match) {
        const cleanShare = details.sweetShare ?? 1;
        const strengthShareNumber = Math.min(1, details.paceMPerSec / 32) * (0.35 + 0.65 * cleanShare);
        const color = (match.drawn[details.side]?.color ?? "#ffffff").toLowerCase();
        effects.play(strengthShareNumber > 0.7 ? "hit_critical" : "hit_light", { positionM: details.positionM, direction: details.velocityMPerSec, color, scalePct: 30 + strengthShareNumber * 45, strengthPct: 60 + strengthShareNumber * 90 });

        if (details.side === 0 && match.cameraKind === "near") shake.leftM = Math.max(shake.leftM, CAMERA_KICK_M * strengthShareNumber);
      }
      if (kind === "call" && (details.call === "Winner" || details.call === "Ace") && match) {
        if (match.cameraKind === "near") shake.leftM = Math.max(shake.leftM, CAMERA_KICK_M * 1.2);
        if (match.isTimeBent) slowLeftSec = WINNER_SLOW_DURATION_SEC;
      }
      // A puff of the court where the ball lands, so the eye catches where it bounced.
      if (kind === "bounce" && match) effects.play("dust_puff", { positionM: details.positionM, normal: { x: 0, y: 1, z: 0 }, color: "#dde6ff", scalePct: 22, strengthPct: 70 });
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
    whenSmooth: () => engine.whenSmooth(),
    /** The big screens over each end: { rows, bannerText } (stadium.js). */
    showScreen: (shown) => stadium.showScreen(shown),
    /** The crowd's wave, for a long rally. */
    wave: () => stadium.wave(),
    engine,
    camera,
    isCelebrating: () => celebratedSide !== null,
  };
}
