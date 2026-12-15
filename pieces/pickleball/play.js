// A game, drawn: the stadium, the two players running and swinging where the rally says, each paddle exactly where the
// rally has it (so what's seen hitting is what hits), the ball with its shadow and its trail, where it bounced, and the
// camera. The rally (rally.js) decides everything; this only shows it.
import * as THREE from "three";
import { createCharacterFitter } from "./pieces/@zaisma/engine/index.js";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createParts } from "./pieces/@zaisma/parts/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { COURT, predictBall } from "./court.js";
import { CLUB_LIGHTING, FENCE_HALF_LENGTH_M, FENCE_HALF_WIDTH_M, ballLook, buildCourt, hintLooks, markLook } from "./look/court.js";
import { BODY_SCALE_NUMBER, createPlayerLook } from "./look/players.js";

/**
 * The cameras, the Zaisma Open's scaled to a pickleball court: close behind the near player, low enough that the paddle
 * and the ball read big, high enough to see the far baseline; and the television's, high behind the near end, for two
 * players on one screen.
 */
const NEAR_CAMERA = { heightM: 2.7, behindM: 3.6, lookAtZM: -4, fieldDeg: 52 };
/**
 * Serving, the camera sits behind the server on their paddle side, low, so the drop and the paddle coming up under it
 * are seen past them: this far behind, this high, this far out. It looks straight down the court, aheadM ahead at
 * aimHeightM, leaning boxShare of the way toward the box being served into.
 */
const SERVE_CAMERA = { behindM: 3.2, heightM: 1.75, sideM: 1.3, aimHeightM: 1, aheadM: 8, boxShare: 0.25 };
/** On a tall screen the view widens by this many degrees for each step the screen is taller than wide. */
const TALL_SCREEN_WIDENING_DEG = 22;
/**
 * The near camera stands this far out to one side, metres, so the body never hides the paddle or the ball: over the
 * paddle's shoulder, and over to the other side as soon as a ball is hit to the backhand, so the ball comes in past
 * the player, never through them. It goes over at this rate a second.
 */
const NEAR_CAMERA_SIDE_M = 0.75;
const CAMERA_SIDE_EASE_PER_SEC = 8;
/**
 * Across, the camera goes over to the side a ball is coming on quickly: the hitting place's step across is taken this
 * many times sooner than its step in, and the camera itself follows across at this rate a second on top of its usual
 * ease, so a ball to the backhand is seen past the player from the start of its flight, as one to the forehand is.
 */
const HIT_ACROSS_SOONER_TIMES_NUMBER = 2.5;
const CAMERA_ACROSS_EXTRA_PER_SEC = 4;
/**
 * The near player never stands between the camera and a ball coming to them: when the line from the camera to the ball
 * passes within this far of their middle, metres, below this height, the camera steps across to the ball's side until
 * it doesn't, by at most this far.
 */
const BODY_CLEAR_M = 0.8;
const BODY_CLEAR_HEIGHT_M = 1.95;
const MOST_CLEARING_STEP_M = 1.8;
/** How fast the camera steps across to clear the player, metres a second: quick, never a jump. */
const CLEARING_SPEED_M_PER_SEC = 7;
/** Once the ball's met, the step across eases back at this rate a second. */
const CLEARING_RETURN_PER_SEC = 1.5;
/**
 * Following the ball: the camera eases its aim toward the ball at this rate a second; a ball higher than this, metres,
 * tilts it up (this share of each metre higher) and lifts it (this share, at most this far), so a lob is followed into
 * the sky and back down. Across, it turns this share of the way toward the ball.
 */
const BALL_FOLLOW_PER_SEC = 4;
const BALL_HIGH_FROM_M = 2.2;
const BALL_HIGH_TILT_SHARE_NUMBER = 0.55;
const BALL_HIGH_LIFT_SHARE_NUMBER = 0.16;
const BALL_HIGH_LIFT_M = 1.8;
const BALL_PAN_SHARE_NUMBER = 0.3;
/**
 * The camera at the hit: out past where the paddle meets the ball by sideM, behindM back from it, overM above it and
 * never under lowestM; as the ball comes within fromM, it drops by dropM and closes in by inM. It looks straight down the
 * court, aheadM ahead of the meeting point at aimHeightM, middleShare of the way back toward the court's middle. On a
 * tall screen it sits tallBackM further back.
 */
const HIT_CAMERA = { sideM: 1.5, behindM: 3, overM: 1.15, lowestM: 1.3, fromM: 10, dropM: 0.25, inM: 0.6, tallBackM: 1, aheadM: 9, aimHeightM: 0.5, middleShare: 0.3 };
/** How quickly the camera eases over to the hitting place once the ball is hit to the near player: about a second, never a snap, so the eye can stay on the ball. */
const HIT_CAMERA_EASE_PER_SEC = 1.8;
/**
 * While the ball is beyond whileBeyondZM (deep in the far half), the near camera eases forwardM toward the net and upM
 * higher, at outPerSec, and back at backPerSec as the ball returns.
 */
const FORWARD_CAMERA = { whileBeyondZM: -2.2, forwardM: 1.5, upM: 0.9, outPerSec: 1.2, backPerSec: 4.5 };
/** The camera stays inside the fence by this much, metres. */
const CAMERA_FENCE_ROOM_M = 0.5;
/** Held at the back fence, the camera rises this much for each metre it would have gone further back, to keep the view. */
const RISE_AT_FENCE_PER_M = 0.7;
/** However fast the player runs back toward it, the camera keeps at least this far behind them, metres. */
const MINIMUM_BEHIND_M = 2.3;
const TV_CAMERA = { heightM: 6.4, behindM: 6.2, followShare: 0.2, lookAtZM: -0.4, fieldDeg: 50 };
/** How many places behind the ball its trail shows, and how fast it must fly for one, metres a second. */
const TRAIL_COUNT = 7;
const TRAIL_SPEED_M_PER_SEC = 8;
/**
 * A ball coming at the near player shows where it will bounce first: a ring on their side of the court, in the ball's
 * colour, that closes in as the ball comes down to it. Head on, it's what says how deep the ball is.
 */
const LANDING_RING_COLOR = "#e8ff6a";
const LANDING_RING_OPACITY_NUMBER = 0.75;
/**
 * The ball is drawn a little bigger than a real one, the same at every distance; a thin dark rim outlines it, this many
 * times its drawn size, so it stands out against the sky, the wall and the court.
 */
const BALL_DRAWN_SCALE_NUMBER = 1.2;
const BALL_RIM_SCALE_NUMBER = 1.35;

/** A shot this fast stops the play for a beat, so a put-away lands: the pace, and how long it holds. */
const HOLD_PACE_M_PER_SEC = 17;
const HOLD_DURATION_SEC = 0.075;
/** A winner or an ace plays out slowed: for how long, and at what share of the speed. */
const WINNER_SLOW_DURATION_SEC = 0.9;
const WINNER_SLOW_SHARE_NUMBER = 0.3;
/** How near the kitchen line a player counts as in it, for its glow. */
const KITCHEN_GLOW_ROOM_M = 0.25;
/**
 * The frame, the Open's: the ball stays inside this share of the picture's half height and the near player's feet
 * inside this share below; across, the player, the meeting point and the ball inside this share of the half width.
 * When they can't all fit the view widens, by at most this many degrees; the camera never looks up steeper than this,
 * radians. Whatever it does, the far baseline, where the player aims, stays inside this share of the half height above
 * the middle, so the court ahead is always in the picture.
 */
const BALL_IN_FRAME_SHARE_NUMBER = 0.78;
const FEET_IN_FRAME_SHARE_NUMBER = 0.9;
const FAR_BASELINE_IN_FRAME_SHARE_NUMBER = 0.6;
const ACROSS_IN_FRAME_SHARE_NUMBER = 0.8;
const MOST_WIDENING_DEG = 22;
const MOST_LOOK_UP_RAD = 1.1;
/** A ball further than this from where the near player will meet it is kept in the picture first, ahead of their feet. */
const BALL_FIRST_FROM_DISTANCE_M = 6;
/** How quickly the camera's turn and tilt to keep the ball, the player and the hitting place in follow what they need. */
const FRAMING_EASE_PER_SEC = 10;
/** How long a bounce's mark stays, seconds. */
const MARK_DURATION_SEC = 1.6;
/** Where the grip sits in the hand, as a share of the way from the wrist to the fingers' base. */
const PALM_SHARE_NUMBER = 0.6;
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

/**
 * A player the camera sees moves the drawn body with their own: lean, reach, duck, jump and twist as they like, while
 * the game walks them round the court to the ball. While the game walks them the legs are the walk's; standing, they're
 * the player's own. The share eases over about this long, seconds, so a step never snaps between the two.
 */
const LEGS_EASE_SEC = 0.25;
/** Faster than this, metres a second, the game is walking them. */
const WALKING_SPEED_M_PER_SEC = 0.35;

/** Opens the stadium in mount. Answers { showMatch(rally, looks), onRallyEvent(kind, details), whenSmooth, engine }. */
export async function startStadium({ mount, onFrame = () => {} }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const scene = new THREE.Scene();
  const lighting = await createLighting({ canvas, scene });
  lighting.settings.set(CLUB_LIGHTING);
  const engine = lighting.engine;
  const parts = createParts({ scene, lighting });
  const camera = new THREE.PerspectiveCamera(NEAR_CAMERA.fieldDeg, 1, 0.05, 260);
  const stadium = await buildCourt({ scene, parts });
  lighting.giveShadows(scene);
  const { ball, shadow, rim } = ballLook();
  ball.visible = false;
  shadow.visible = false;
  rim.visible = false;
  scene.add(ball, shadow, rim);
  const { kitchenLines } = hintLooks();
  scene.add(...kitchenLines);
  const trail = Array.from({ length: TRAIL_COUNT }, (_, index) => {
    const ghost = new THREE.Mesh(ball.geometry, new THREE.MeshBasicMaterial({ color: "#e8ff6a", transparent: true, opacity: 0.4 * (1 - index / TRAIL_COUNT), depthWrite: false }));
    ghost.scale.setScalar(BALL_DRAWN_SCALE_NUMBER * (1 - (index / TRAIL_COUNT) * 0.5));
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
  /** How far the near camera has moved in toward a coming ball, from 0 to 1, and to which side of the meeting point. */
  let inShareNumber = 0;
  let meetSideNumber = 1;
  /** Which side of the player the near camera stands, from -1 (left) to 1 (right), eased. */
  let cameraSideNumber = 1;
  /** How far the camera has stepped across to keep the player out of the ball's way, metres. */
  let clearingOffsetM = 0;
  /** How far the near camera has come down behind the server, and eased forward toward the net, from 0 to 1. */
  let serveShareNumber = 0;
  let forwardShareNumber = 0;
  /** Where the server stood as the serve began, held so the camera stays still under the drop. */
  let serveFromM = null;
  const hitPlace = new THREE.Vector3();
  const hitAim = new THREE.Vector3();
  const servePlace = new THREE.Vector3();
  const serveAim = new THREE.Vector3();
  const followedBall = new THREE.Vector3(0, 1, 0);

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
    lighting.giveShadows(body.object, { canMove: true });
    lighting.giveShadows(paddle, { canMove: true });
    lighting.giveContactShadow(body.object);
    const bones = Object.fromEntries(["left", "right"].flatMap((side) => ["upper_arm", "lower_arm", "hand"].map((name) => [`${side}_${name}`, boneNamed(body.object, `${side}_${name}`)])));
    bones.head = boneNamed(body.object, "head");
    const drawn = { body, paddle, bones, mover: createMover({ measures: body.gaitMeasures }), fitter: null, isFitterAsked: false, walkShare: 1, wasTracked: false, facingRad: 0 };
    dressed.set(look.title, drawn);
    return drawn;
  }

  const look = { position: new THREE.Vector3(0, NEAR_CAMERA.heightM, COURT.halfLengthM + NEAR_CAMERA.behindM), target: new THREE.Vector3(0, 0.5, NEAR_CAMERA.lookAtZM), fieldDeg: NEAR_CAMERA.fieldDeg };
  camera.position.copy(look.position);
  const aimedAt = new THREE.Vector3().copy(look.target);
  /** Where the camera would look before the framing turns it, and the framing's turn, eased. */
  const plainAim = new THREE.Vector3().copy(look.target);
  const framingShift = new THREE.Vector3();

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
  const paddleTurn = new THREE.Matrix4();
  const gripAt = new THREE.Vector3();
  const drawnCenterAt = new THREE.Vector3();
  /** One player this frame: where the rally has them, legs from their run, bent to their shoulder's height, and the arm and paddle. */
  function drawPlayer(player, drawn, deltaSec, motionPlayer) {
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
    const walkPose = drawn.mover.update(deltaSec, { speedMPerSec: Math.min(speedMPerSec, 6), isOnGround: true });
    // The fitter is made the first time the camera sees this player: only players someone moves need one.
    if (motionPlayer?.body && !drawn.isFitterAsked) {
      drawn.isFitterAsked = true;
      createCharacterFitter({ measures: drawn.body.gaitMeasures }).then((fitter) => (drawn.fitter = fitter));
    }
    const isTracked = Boolean(motionPlayer?.body) && Boolean(drawn.fitter);
    drawn.body.object.rotation.set(0, drawn.facingRad, 0);
    if (isTracked) {
      // The player's own body on the character, the game's walk under it while it walks them.
      const walkingShareNumber = speedMPerSec > WALKING_SPEED_M_PER_SEC ? 1 : 0;
      drawn.walkShare += (walkingShareNumber - drawn.walkShare) * Math.min(1, deltaSec / LEGS_EASE_SEC);
      const fit = drawn.fitter.fit(motionPlayer, { walkPose, walkSharePct: Math.round(drawn.walkShare * 100), deltaSec });
      drawn.body.object.position.set(player.positionM.x, 0, player.positionM.z);
      drawn.body.update(deltaSec);
      drawn.body.writePose(fit.pose);
    } else {
      // No camera: the game's own walk, leaning and bending down to a low ball.
      if (drawn.wasTracked) drawn.fitter?.reset();
      drawn.walkShare = 1;
      drawn.body.object.position.set(player.positionM.x, riseM - sinkM, player.positionM.z);
      drawn.body.writePose(walkPose);
      drawn.body.update(deltaSec);
      const spine = drawn.spineBone ?? (drawn.spineBone = boneNamed(drawn.body.object, "spine"));
      if (spine) spine.rotation.x += leanRad;
    }
    drawn.wasTracked = isTracked;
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
      // The wrist goes a palm's length back along the paddle from where the rally holds it, so the palm is on the grip.
      const handChild = hand.children.find((child) => child.isBone) ?? null;
      const palmM = handChild ? Math.min(0.1, wristAt.distanceTo(handChild.getWorldPosition(gripAt)) * PALM_SHARE_NUMBER) : 0.07;
      handAt.set(pose.handM.x, pose.handM.y, pose.handM.z).addScaledVector(worldWay, -palmM);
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
      if (handChild) pointBone(hand, handChild, worldWay);
      // The paddle in the hand's grip, however far the drawn arm could reach toward the rally's hand. Where the arm
      // reaches it, that's where the rally has the paddle.
      hand.updateMatrixWorld(true);
      hand.getWorldPosition(wristAt);
      gripAt.copy(wristAt).addScaledVector(worldWay, palmM);
      drawnCenterAt.set(pose.centerM.x - pose.handM.x, pose.centerM.y - pose.handM.y, pose.centerM.z - pose.handM.z).add(gripAt);
    } else drawnCenterAt.set(pose.centerM.x, pose.centerM.y, pose.centerM.z);
    // The paddle in the hand: its face's middle, its face looking along its normal, its length along its way.
    faceWay.set(pose.normal.x, pose.normal.y, pose.normal.z).normalize();
    backWay.copy(worldWay).negate();
    acrossWay.crossVectors(backWay, faceWay).normalize();
    paddleTurn.makeBasis(faceWay, acrossWay, backWay);
    drawn.paddle.quaternion.setFromRotationMatrix(paddleTurn);
    drawn.paddle.position.copy(drawnCenterAt);
    drawn.paddle.visible = true;
  }

  function drawBall() {
    // Online, the ball as it's drawn: eased onto the other player's shot as it arrives (online-game.js).
    const flying = (match?.rally.drawnBall ?? match?.rally.ball)?.() ?? null;
    ball.visible = Boolean(flying) && flying.positionM.y > -5;
    shadow.visible = ball.visible;
    rim.visible = ball.visible;
    if (!ball.visible) {
      trailPlaces.length = 0;
      for (const ghost of trail) ghost.visible = false;
      return;
    }
    ball.position.set(flying.positionM.x, flying.positionM.y, flying.positionM.z);
    ball.scale.setScalar(BALL_DRAWN_SCALE_NUMBER);
    rim.position.copy(ball.position);
    rim.quaternion.copy(camera.quaternion);
    rim.scale.setScalar(BALL_DRAWN_SCALE_NUMBER * BALL_RIM_SCALE_NUMBER);
    shadow.position.set(flying.positionM.x, 0.006, flying.positionM.z);
    const heightShareNumber = Math.min(1, flying.positionM.y / 4);
    shadow.scale.setScalar(BALL_DRAWN_SCALE_NUMBER * (1 + heightShareNumber * 1.4));
    shadow.material.opacity = 0.5 * (1 - heightShareNumber * 0.6);
    const speedMPerSec = Math.hypot(flying.velocityMPerSec.x, flying.velocityMPerSec.y, flying.velocityMPerSec.z);
    trailPlaces.unshift(ball.position.clone());
    if (trailPlaces.length > TRAIL_COUNT * 2) trailPlaces.length = TRAIL_COUNT * 2;
    trail.forEach((ghost, index) => {
      const place = trailPlaces[(index + 1) * 2 - 1];
      ghost.visible = speedMPerSec > TRAIL_SPEED_M_PER_SEC && Boolean(place);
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
    landing.material.opacity = LANDING_RING_OPACITY_NUMBER * Math.min(1, 0.35 + (1 - Math.min(1, leftSec)) * 0.65);
  }

  /** How far up from level a point is, seen from the camera, radians. */
  const elevationOf = (pointM) => Math.atan2(pointM.y - camera.position.y, Math.hypot(pointM.x - camera.position.x, pointM.z - camera.position.z));
  /**
   * Tilts the aim (aimedAt) so the ball stays inside the picture's top and the near player's feet inside its bottom;
   * answers how many degrees the view must widen when both can't fit. A ball still far off comes first: the camera
   * looks up after it, and the feet wait. Whatever it does, it never tilts down so far that the far baseline, where
   * the player aims, leaves the picture.
   */
  function frameBallAndFeet(ballM, feetM, fieldDeg, isBallFirst) {
    const halfRad = THREE.MathUtils.degToRad(fieldDeg) / 2;
    let aimRad = elevationOf(aimedAt);
    const feetRad = elevationOf(feetM);
    const lowestAimRad = isBallFirst ? Infinity : feetRad + halfRad * FEET_IN_FRAME_SHARE_NUMBER;
    let neededRad = 0;
    if (ballM) {
      const ballRad = elevationOf(ballM);
      const highestAimRad = ballRad - halfRad * BALL_IN_FRAME_SHARE_NUMBER;
      if (aimRad < highestAimRad) aimRad = Math.min(highestAimRad, lowestAimRad);
      neededRad = Math.max(0, (ballRad - feetRad) / (BALL_IN_FRAME_SHARE_NUMBER + FEET_IN_FRAME_SHARE_NUMBER) - halfRad);
    }
    if (aimRad > lowestAimRad) aimRad = lowestAimRad;
    const farRad = elevationOf({ x: aimedAt.x, y: 0, z: -COURT.halfLengthM });
    aimRad = Math.max(aimRad, farRad - halfRad * FAR_BASELINE_IN_FRAME_SHARE_NUMBER);
    aimRad = Math.min(MOST_LOOK_UP_RAD, aimRad);
    const flatM = Math.hypot(aimedAt.x - camera.position.x, aimedAt.z - camera.position.z);
    aimedAt.y = camera.position.y + Math.tan(aimRad) * flatM;
    return Math.min(MOST_WIDENING_DEG, THREE.MathUtils.radToDeg(neededRad * 2));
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
      const offRad = Math.atan2(placeM.x - camera.position.x, -(placeM.z - camera.position.z)) - forwardRad;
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
    }
    const spreadRad = rightMostRad - leftMostRad;
    if (spreadRad <= halfAcrossRad * 2) return 0;
    const neededHalfAcrossRad = spreadRad / 2 / ACROSS_IN_FRAME_SHARE_NUMBER;
    const neededFieldDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(neededHalfAcrossRad) / camera.aspect));
    return Math.min(MOST_WIDENING_DEG, Math.max(0, neededFieldDeg - fieldDeg));
  }

  /** Inside the match court's fence, by its room. */
  const clampCameraX = (xM) => Math.max(-(FENCE_HALF_WIDTH_M - CAMERA_FENCE_ROOM_M), Math.min(FENCE_HALF_WIDTH_M - CAMERA_FENCE_ROOM_M, xM));
  const fenceZ = FENCE_HALF_LENGTH_M - CAMERA_FENCE_ROOM_M;
  const easeShare = (deltaSec, perSec) => 1 - Math.exp(-deltaSec * perSec);

  /**
   * How far across the camera at cameraM must step, metres (below 0 to the left), so the line from it to the ball at
   * ballM passes clear of the player standing at bodyM; 0 when it already does. It always steps toward sideSign, the
   * side the ball is coming on, never away from it, so it never fights the camera going over to that side.
   */
  function clearingStepM(cameraM, ballM, bodyM, sideSign) {
    const toBallX = ballM.x - cameraM.x;
    const toBallZ = ballM.z - cameraM.z;
    const lengthSquaredNumber = toBallX * toBallX + toBallZ * toBallZ;
    if (lengthSquaredNumber < 0.01) return 0;
    const alongShareNumber = ((bodyM.x - cameraM.x) * toBallX + (bodyM.z - cameraM.z) * toBallZ) / lengthSquaredNumber;
    if (alongShareNumber <= 0 || alongShareNumber >= 1) return 0;
    if (cameraM.y + (ballM.y - cameraM.y) * alongShareNumber > BODY_CLEAR_HEIGHT_M) return 0;
    const offM = cameraM.x + toBallX * alongShareNumber - bodyM.x;
    if (Math.abs(offM) >= BODY_CLEAR_M) return 0;
    const missingM = BODY_CLEAR_M - offM * sideSign;
    return sideSign * Math.min(MOST_CLEARING_STEP_M, missingM / Math.max(0.2, 1 - alongShareNumber));
  }

  /** The Zaisma Open's camera, on a pickleball court. */
  function aimCamera(deltaSec) {
    if (!match) return;
    /** The nearest the camera may come to the net this frame, behind the near player; null on the TV camera. */
    let keepBehindZM = null;
    const isTv = match.cameraKind === "tv";
    const setting = isTv ? TV_CAMERA : NEAR_CAMERA;
    const near = match.rally.players[0];
    const flying = match.rally.ball();
    const meetM = !isTv && match.rally.comingToSide() === 0 ? near.plan?.contactM ?? null : null;
    if (isTv) {
      const followX = near.positionM.x * setting.followShare;
      look.position.set(followX, setting.heightM, COURT.halfLengthM + setting.behindM);
      look.target.set(followX * 0.4, 0.4, setting.lookAtZM);
    } else {
      // Behind the player, out over their paddle's shoulder, following them all over the court. Stepped far back, it
      // stays inside the back fence and rises instead, never looking through the windscreen.
      const paddleSignNumber = near.handSide === "left" ? -1 : 1;
      // The side the ball will come on, from where the player will stand to meet it, not where they are now.
      const comingSideSignNumber = meetM && near.plan?.bodyM && Math.abs(meetM.x - near.plan.bodyM.x) > 0.15 ? Math.sign(meetM.x - near.plan.bodyM.x) : paddleSignNumber;
      cameraSideNumber += (comingSideSignNumber - cameraSideNumber) * easeShare(deltaSec, CAMERA_SIDE_EASE_PER_SEC);
      const followX = clampCameraX(near.positionM.x + cameraSideNumber * NEAR_CAMERA_SIDE_M);
      const behindZM = near.positionM.z + setting.behindM;
      const pastFenceM = Math.max(0, behindZM - fenceZ);
      look.position.set(followX, setting.heightM + pastFenceM * RISE_AT_FENCE_PER_M, Math.min(fenceZ, behindZM));
      look.target.set(near.positionM.x * 0.6, 0.7, setting.lookAtZM);
      keepBehindZM = Math.min(fenceZ, near.positionM.z + MINIMUM_BEHIND_M);
      // A ball on its way: the camera goes ahead of time to where the paddle will meet it. Out past that point on its
      // own side, down near its height and close behind it, looking straight down the court: the paddle, the player
      // beside it, the ball coming in and the court to aim at, all in the picture.
      inShareNumber += ((flying && meetM ? 1 : 0) - inShareNumber) * easeShare(deltaSec, flying && meetM ? HIT_CAMERA_EASE_PER_SEC : 1.2);
      if (meetM) {
        meetSideNumber += (comingSideSignNumber - meetSideNumber) * easeShare(deltaSec, CAMERA_SIDE_EASE_PER_SEC);
        const ballToMeetM = flying ? Math.hypot(flying.positionM.x - meetM.x, flying.positionM.z - meetM.z) : 0;
        const nearShareNumber = Math.max(0, Math.min(1, 1 - ballToMeetM / HIT_CAMERA.fromM));
        // A tall screen is narrow: there the camera sits behind the gap between player and paddle, further back.
        const tallShareNumber = Math.max(0, Math.min(1, (1 - camera.aspect) / 0.5));
        const besideX = meetM.x + meetSideNumber * HIT_CAMERA.sideM;
        const betweenX = (meetM.x + near.positionM.x) / 2;
        const hitZ = meetM.z + HIT_CAMERA.behindM + tallShareNumber * HIT_CAMERA.tallBackM - nearShareNumber * HIT_CAMERA.inM;
        hitPlace.set(
          clampCameraX(besideX + (betweenX - besideX) * tallShareNumber),
          Math.max(HIT_CAMERA.lowestM, meetM.y + HIT_CAMERA.overM - nearShareNumber * HIT_CAMERA.dropM) + Math.max(0, hitZ - fenceZ) * RISE_AT_FENCE_PER_M,
          Math.min(fenceZ, hitZ),
        );
        // Aimed straight ahead down the court, leaning a little to its middle: the court you're hitting into, head on.
        hitAim.set(hitPlace.x * (1 - HIT_CAMERA.middleShare), HIT_CAMERA.aimHeightM, meetM.z - HIT_CAMERA.aheadM);
        const plainX = look.position.x;
        look.position.lerp(hitPlace, inShareNumber);
        look.position.x = plainX + (hitPlace.x - plainX) * Math.min(1, inShareNumber * HIT_ACROSS_SOONER_TIMES_NUMBER);
        look.target.lerp(hitAim, inShareNumber);
      }
      // The ball deep in the far half: the camera eases forward toward the net and up a little, so the far court and
      // the ball on it are nearer; as the ball comes back over the net it eases back for the hit.
      const isFar = Boolean(flying) && flying.positionM.z < FORWARD_CAMERA.whileBeyondZM;
      forwardShareNumber += ((isFar ? 1 : 0) - forwardShareNumber) * easeShare(deltaSec, isFar ? FORWARD_CAMERA.outPerSec : FORWARD_CAMERA.backPerSec);
      look.position.z -= forwardShareNumber * FORWARD_CAMERA.forwardM;
      look.position.y += forwardShareNumber * FORWARD_CAMERA.upM;
      // Serving: down and in behind the server, aimed over the box across the net.
      const stage = match.rally.stage();
      const isServing = near.isServing && (stage === "serve_wait" || stage === "serve_drop");
      serveShareNumber += ((isServing ? 1 : 0) - serveShareNumber) * easeShare(deltaSec, isServing ? 2.5 : 1.4);
      if (!isServing) serveFromM = null;
      if (serveShareNumber > 0.001) {
        const boxX = -Math.sign(near.positionM.x || 1) * COURT.halfWidthM * 0.5;
        // Held where the server stood as they dropped the ball, so the ball stays put in the picture.
        if (stage === "serve_wait" || !serveFromM) serveFromM = { x: near.positionM.x, z: near.positionM.z };
        servePlace.set(clampCameraX(serveFromM.x + paddleSignNumber * SERVE_CAMERA.sideM), SERVE_CAMERA.heightM, Math.min(fenceZ, serveFromM.z + SERVE_CAMERA.behindM));
        serveAim.set(servePlace.x + (boxX - servePlace.x) * SERVE_CAMERA.boxShare, SERVE_CAMERA.aimHeightM, serveFromM.z - SERVE_CAMERA.aheadM);
        look.position.lerp(servePlace, serveShareNumber);
        look.target.lerp(serveAim, serveShareNumber);
      }
      // Following the ball while it's away: across toward it, and up after it when it goes high.
      if (flying) {
        followedBall.lerp(flying.positionM, easeShare(deltaSec, BALL_FOLLOW_PER_SEC));
        const overM = Math.max(0, followedBall.y - BALL_HIGH_FROM_M) * (1 - inShareNumber);
        look.target.x += (followedBall.x - look.target.x) * BALL_PAN_SHARE_NUMBER * (1 - inShareNumber);
        look.target.y += overM * BALL_HIGH_TILT_SHARE_NUMBER;
        look.position.y += Math.min(BALL_HIGH_LIFT_M, overM * BALL_HIGH_LIFT_SHARE_NUMBER);
      }
    }
    if (!isTv) look.position.x = clampCameraX(look.position.x + clearingOffsetM);
    // On a tall screen, widen the view so the whole court stays in.
    const aspectNumber = camera.aspect;
    look.fieldDeg = aspectNumber < 1 ? setting.fieldDeg + (1 - aspectNumber) * TALL_SCREEN_WIDENING_DEG : setting.fieldDeg;
    // Quick enough to keep up with a sprint to the far corner.
    const shareNumber = easeShare(deltaSec, isTv ? 3 : 3.5);
    camera.position.lerp(look.position, shareNumber);
    if (!isTv) camera.position.x += (look.position.x - camera.position.x) * easeShare(deltaSec, CAMERA_ACROSS_EXTRA_PER_SEC);
    if (keepBehindZM !== null && camera.position.z < keepBehindZM) camera.position.z = keepBehindZM;
    // Whatever the ball does, the player is never in its way: from where the camera is now, it steps across to the
    // ball's side of them, and stays stepped across until the ball's met.
    if (!isTv && flying && match.rally.comingToSide() === 0) {
      const neededM = clearingStepM(camera.position, flying.positionM, near.positionM, Math.sign(cameraSideNumber) || 1);
      const stepM = Math.sign(neededM) * Math.min(Math.abs(neededM), CLEARING_SPEED_M_PER_SEC * deltaSec);
      const clampedX = clampCameraX(camera.position.x + stepM);
      clearingOffsetM += clampedX - camera.position.x;
      camera.position.x = clampedX;
    } else clearingOffsetM *= 1 - easeShare(deltaSec, CLEARING_RETURN_PER_SEC);
    plainAim.lerp(look.target, shareNumber);
    aimedAt.copy(plainAim);
    camera.lookAt(aimedAt);
    if (!isTv) {
      // The frame: the ball and the near player's feet both in the picture, and the far baseline always, tilting and
      // then widening if it must; then across, the player, where they'll meet the ball and the ball. The ball deep on
      // the far half is followed first: the player and where they'll meet it wait till it comes back.
      const ballMeetM = meetM ?? near.positionM;
      const isFollowingFarBall = forwardShareNumber > 0.3 && Boolean(flying) && flying.positionM.z < FORWARD_CAMERA.whileBeyondZM;
      const isBallFirst = isFollowingFarBall || (Boolean(flying) && Math.hypot(flying.positionM.x - ballMeetM.x, flying.positionM.z - ballMeetM.z) > BALL_FIRST_FROM_DISTANCE_M);
      look.fieldDeg += frameBallAndFeet(flying ? flying.positionM : null, { x: near.positionM.x, y: 0, z: near.positionM.z }, look.fieldDeg, isBallFirst);
      look.fieldDeg += frameAcross([isFollowingFarBall ? null : { x: near.positionM.x, y: 1, z: near.positionM.z }, isFollowingFarBall ? null : meetM, flying?.positionM ?? null], look.fieldDeg);
      // Never a broken frame: a place that isn't a number is dropped for where the camera was meant to be.
      if (![camera.position.x, camera.position.y, camera.position.z, aimedAt.x, aimedAt.y, aimedAt.z, look.fieldDeg].every(Number.isFinite)) {
        camera.position.copy(look.position);
        plainAim.copy(look.target);
        aimedAt.copy(look.target);
        framingShift.set(0, 0, 0);
        look.fieldDeg = setting.fieldDeg;
      }
      // The framing's turn and tilt, eased: quick enough to follow the ball, never a jump when something new must fit.
      framingShift.lerp(aimedAt.sub(plainAim), easeShare(deltaSec, FRAMING_EASE_PER_SEC));
      aimedAt.copy(plainAim).add(framingShift);
      camera.lookAt(aimedAt);
    }
    if (Math.abs(camera.fov - look.fieldDeg) > 0.05) {
      camera.fov += (look.fieldDeg - camera.fov) * easeShare(deltaSec, 5);
      camera.updateProjectionMatrix();
    }
  }

  /** What's left of a put-away's hold, and of a winner's slow motion. */
  let holdSec = 0;
  let slowSec = 0;

  /** The kitchen lines' glow, for the players someone moves. */
  function drawHints(deltaSec) {
    const rally = match?.rally;
    const flying = rally?.ball() ?? null;
    const isRally = rally?.stage() === "rally" && Boolean(flying);
    const comingSide = isRally ? rally.comingToSide() : null;
    kitchenLines.forEach((line, sideIndex) => {
      const isWarned = isRally && comingSide === sideIndex && flying.bounceCount === 0 && rally.players.some((player) => player.side === sideIndex && player.controller.kind === "hand" && Math.abs(player.positionM.z) < COURT.kitchenM + KITCHEN_GLOW_ROOM_M);
      const material = line.material;
      material.opacity += ((isWarned ? 0.85 : 0) - material.opacity) * (1 - Math.exp(-deltaSec * 12));
      line.visible = material.opacity > 0.02;
    });
  }

  let lastMs = performance.now();
  let clockSec = 0;
  /** A game played here stands still while the game menu is open; one online plays on. */
  let isPaused = false;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    clockSec += deltaSec;
    if (match) {
      // A put-away holds the play for a beat; a winner plays out slowed. Never online, where the time is the room's.
      let playDeltaSec = deltaSec;
      if (match.canBendTime && isPaused) playDeltaSec = 0;
      else if (match.canBendTime && holdSec > 0) {
        holdSec -= deltaSec;
        playDeltaSec = 0;
      } else if (match.canBendTime && slowSec > 0) {
        slowSec -= deltaSec;
        playDeltaSec = deltaSec * WINNER_SLOW_SHARE_NUMBER;
      }
      if (playDeltaSec > 0) match.rally.update(playDeltaSec);
      match.rally.players.forEach((player, index) => drawPlayer(player, match.drawn[index], playDeltaSec, match.bodiesOf?.[index]?.() ?? null));
    }
    drawBall();
    drawHints(deltaSec);
    drawLanding();
    if (markSec > 0) {
      markSec -= deltaSec;
      mark.material.opacity = Math.min(1, markSec / 0.4) * 0.9;
      mark.visible = markSec > 0;
    }
    stadium.update(deltaSec, clockSec);
    aimCamera(deltaSec);
    onFrame(deltaSec, camera);
    lighting.render(camera, nowMs);
  }
  requestAnimationFrame(frame);

  return {
    /**
     * Shows a game: rally is rally.js's, looks the two players' looks (look/players.js), and cameraKind "near"
     * (behind the near player) or "tv" (two players on one screen). Dresses both before it settles.
     */
    async showMatch(rally, looks, cameraKind, bodiesOf = [], { canBendTime = true } = {}) {
      const drawn = await Promise.all(looks.map(drawnFor));
      for (const each of dressed.values()) {
        each.body.object.visible = drawn.includes(each);
        each.paddle.visible = drawn.includes(each);
      }
      match = { rally, drawn, cameraKind, bodiesOf, canBendTime };
      holdSec = 0;
      slowSec = 0;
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
      if (kind === "hit" && details.paceMPerSec >= HOLD_PACE_M_PER_SEC && !details.isServe) holdSec = HOLD_DURATION_SEC;
      if (kind === "call" && (details.call === "Winner" || details.call === "Ace")) slowSec = WINNER_SLOW_DURATION_SEC;
    },
    /** Stops or restarts a game played here (never one online, where the time is the room's). */
    setPaused(given) {
      isPaused = given;
    },
    /** The head of the game's player at index (the rally's order), for a name tag over it; null with none. */
    headOf: (index) => match?.drawn[index]?.bones.head ?? null,
    /** Dresses a look ahead of a match, so it starts at once. */
    dress: (look) => drawnFor(look),
    whenSmooth: async () => {
      await Promise.all([engine.whenBuilt(), parts.whenPatternsDrawn()]);
      await engine.whenSmooth?.();
    },
    engine,
    /** The camera the match is seen from, for a test to read where it stands. */
    camera,
  };
}
