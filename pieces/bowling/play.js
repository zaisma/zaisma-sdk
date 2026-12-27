// The lane, drawn and played: one throw at a time. The bowler stands on their spot, picks the ball up, walks to the
// foul line with it and swings; their bowling arm points where the phone points (it lies along the fingers, so its
// way is the arm's), and the ball leaves the hand as the button goes. Then the camera rides behind the ball, stops short
// of the pins and watches them fall from there, and the throw ends once they've settled. Turns and the score are main.js's. On a friend's lane, another
// bowler's throw is watched: drawn from how their game says their lane looks.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createCharacterFitter } from "./pieces/@zaisma/engine/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { BALL, LANE, createLane, curvePath } from "./lane.js";
import { WIDEST_SPOT_M, createBodyReader, judgeRelease } from "./throw.js";
import { SETTEE_SEATS, buildAlley } from "./look/alley.js";
import { BODY_SCALE_NUMBER, HOUSE_SEAT_NUMBERS, REGULARS, createBowlerLook, createDressedBody, lookOf, spotMarker } from "./look/bowlers.js";

/** Where the bowler starts the walk up, and where they stop, metres from the foul line; how fast they walk. */
const APPROACH_START_M = 2.4;
const APPROACH_STOP_M = 0.42;
const APPROACH_SPEED_M_PER_SEC = 1.25;
/** The camera's places: behind the bowler while aiming, riding behind the ball, and over the deck. */
/**
 * The camera's shots. Aim: low over the bowler's shoulder, the lane running away past them. Ride: down at the ball,
 * close behind it, until it stops this far short of the pins, rises a little and watches the ball go in, for this long
 * after it hits. Deck: in front of the pins while they settle, to read what's standing. Settee: from behind the settee
 * with the friends, for a strike.
 */
const AIM_CAMERA = { behindM: 2.55, heightM: 1.28, sideM: 0.78, fieldDeg: 50 };
const RIDE_CAMERA = { behindM: 1.05, heightM: 0.36, heldHeightM: 0.55, fieldDeg: 56, holdBeforePinsM: 2.4, holdAfterImpactSec: 1.5 };
/** The slow motion starts this far before the pins, metres. */
const SLOW_FROM_PINS_M = 3.4;
const DECK_CAMERA = { zM: -14.6, heightM: 0.85, fieldDeg: 30 };
const SETTEE_CAMERA = { positionM: { x: -1.55, y: 1.8, z: 10.5 }, targetM: { x: -0.3, y: 1.05, z: -3 }, fieldDeg: 46 };
/** The moment the ball meets the pins plays slower, so the crash reads: how slow, and for how long, seconds. */
const IMPACT_TIME_SHARE_NUMBER = 0.32;
const IMPACT_DURATION_SEC = 1.6;
/** How far past the hand the ball's middle sits, along the arm, metres. */
const BALL_PAST_HAND_M = 0.085;
/** The arm while the ball is carried before the swing: the upper arm down, the forearm forward, cradling it. */
const CARRY_UPPER_WAY = new THREE.Vector3(0.32, -0.9, -0.12).normalize();
const CARRY_LOWER_WAY = new THREE.Vector3(0.05, 0.2, -1).normalize();
/** How long the legs take to hand over between the player's own (standing, seen by the camera) and the walk up, seconds. */
const LEGS_EASE_SEC = 0.25;
/** Faster than this the game is walking the bowler up the approach, metres a second. */
const WALKING_SPEED_M_PER_SEC = 0.3;
/** How much the elbow bends through the swing: the forearm's way leans this far toward the swing's front. */
const SWING_ELBOW_SHARE_NUMBER = 0.12;

/** The pinsetter lowering a rack: how long it takes, seconds, and how high it starts, metres. */
const RACK_DROP_DURATION_SEC = 0.7;
const RACK_LIFT_M = 0.55;

/** How wide a screen keeps a shot's width when it's taller than this (width over height), and the widest view a tall phone gets, degrees. */
const PORTRAIT_KEEPS_ASPECT_NUMBER = 0.95;
const MAXIMUM_FIELD_DEG = 92;
/** How far the shots behind and over the pins may open up on a tall phone, as a share of their own field of view. */
const PIT_SHOT_WIDEST_SHARE_NUMBER = 1.15;

/** Which settee seats the friends take, in order; how high the body's hips stand, before it's grown; how high a sitter's hips sit over the cushion. */
const SITTING_SEAT_INDEXES = [2, 4, 1, 5];
const STANDING_HIPS_M = 0.506;
const SITTING_HIPS_OVER_SEAT_M = 0.07;
/** A cheer: how long they're up, seconds, and how fast they bounce. */
const CHEER_DURATION_SEC = 2.4;
const CHEER_BOUNCES_PER_SEC = 2.6;

/** The aiming line: how many points it bends through, and how wide it is, metres. */
const AIM_LINE_POINT_COUNT = 40;
const AIM_LINE_WIDTH_M = 0.06;

/** A flat strip along the lane in color, the line the ball will roll; its points are set each frame by aimLineTo. */
function aimLine(color) {
  const geometry = new THREE.BufferGeometry();
  const vertexCount = AIM_LINE_POINT_COUNT * 2;
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  const indexes = [];
  for (let index = 0; index < AIM_LINE_POINT_COUNT - 1; index += 1) {
    const vertexIndex = index * 2;
    indexes.push(vertexIndex, vertexIndex + 2, vertexIndex + 1, vertexIndex + 1, vertexIndex + 2, vertexIndex + 3);
  }
  geometry.setIndex(indexes);
  const line = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  line.frustumCulled = false;
  line.renderOrder = 2;
  return line;
}

/** Lays line along the path from startXM with spinPct. */
function aimLineTo(line, startXM, spinPct) {
  const points = curvePath(startXM, spinPct, AIM_LINE_POINT_COUNT);
  const positions = line.geometry.attributes.position;
  points.forEach((point, index) => {
    const next = points[Math.min(points.length - 1, index + 1)];
    const previous = points[Math.max(0, index - 1)];
    const alongX = next.xM - previous.xM;
    const alongZ = next.zM - previous.zM;
    const lengthNumber = Math.hypot(alongX, alongZ) || 1;
    const sideX = (-alongZ / lengthNumber) * (AIM_LINE_WIDTH_M / 2);
    const sideZ = (alongX / lengthNumber) * (AIM_LINE_WIDTH_M / 2);
    positions.setXYZ(index * 2, point.xM - sideX, 0.006, point.zM - sideZ);
    positions.setXYZ(index * 2 + 1, point.xM + sideX, 0.006, point.zM + sideZ);
  });
  positions.needsUpdate = true;
}

/** A body's bone by its name, or null. */
function boneNamed(object, name) {
  let found = null;
  object.traverse((part) => {
    if (part.isBone && part.name === name && !found) found = part;
  });
  return found;
}

const arm = { from: new THREE.Vector3(), to: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Quaternion(), parentTurn: new THREE.Quaternion(), boneTurn: new THREE.Quaternion(), lower: new THREE.Vector3() };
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

/** The way the phone points, in the room: its own -z, turned. The room and the lane share their axes. */
function pointingOf(rotation, into) {
  return into.set(-2 * (rotation.x * rotation.z + rotation.w * rotation.y), -2 * (rotation.y * rotation.z - rotation.w * rotation.x), -(1 - 2 * (rotation.x * rotation.x + rotation.y * rotation.y))).normalize();
}

/**
 * Opens the alley in mount. sound is sound.js's. Answers { throwOne(bowler), setPins, ... }: throwOne plays one throw
 * by the bowler { seatNumber, hand, playerOf() } and answers how many pins fell.
 */
export async function startAlley({ mount, sound, onBuzz = () => {} }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const scene = new THREE.Scene();
  // Light that bounces, and the mirroring it brings: off by default since lighting 7.1.
  const lighting = await createLighting({ canvas, scene, settings: { bounceEnabled: true } });
  const engine = lighting.engine;
  const camera = new THREE.PerspectiveCamera(AIM_CAMERA.fieldDeg, 1, 0.05, 80);
  const alley = buildAlley({ scene, lighting });
  const lane = await createLane({ hooks: { hit: (hit) => sound.hit(hit) } });

  const pins = Array.from({ length: 10 }, () => {
    const pin = new THREE.Mesh(alley.pinLook.geometry, alley.pinLook.material);
    pin.castShadow = true;
    scene.add(pin);
    lighting.giveShadows(pin, { canMove: true });
    return pin;
  });

  /** Each seat's bowler, dressed once and kept: { body, ball, mover, bones, spot, rolling }. */
  const bowlers = new Map();
  async function bowlerFor(seatNumber) {
    if (bowlers.has(seatNumber)) return bowlers.get(seatNumber);
    const { body, ball } = await createBowlerLook(seatNumber);
    scene.add(ball);
    body.object.rotation.y = Math.PI;
    body.object.visible = false;
    scene.add(body.object);
    lighting.giveShadows(body.object, { canMove: true });
    alley.giveRoomLight(body.object);
    lighting.giveShadows(ball, { canMove: true });
    alley.giveRoomLight(ball);
    lighting.giveContactShadow(body.object);
    const spot = spotMarker(lookOf(seatNumber).color);
    spot.visible = false;
    scene.add(spot);
    const line = aimLine(lookOf(seatNumber).color);
    line.visible = false;
    scene.add(line);
    const rolling = ball.clone();
    rolling.visible = false;
    scene.add(rolling);
    lighting.giveShadows(rolling, { canMove: true });
    alley.giveRoomLight(rolling);
    const bones = Object.fromEntries(["right_upper_arm", "right_lower_arm", "right_hand", "left_hand"].map((name) => [name, boneNamed(body.object, name)]));
    const drawn = { body, ball, spot, line, rolling, bones, mover: createMover({ measures: body.gaitMeasures }), place: new THREE.Vector3(0, 0, APPROACH_START_M), armWay: new THREE.Vector3().copy(CARRY_UPPER_WAY), fitter: null, isFitterAsked: false, walkShare: 1, wasTracked: false };
    drawn.sitter = sitterOf(body);
    bowlers.set(seatNumber, drawn);
    return drawn;
  }

  /**
   * The friends on the settee: whoever's waiting their turn, with the regulars filling in for a solo bowler. Each is
   * { body, bones, mover, seat, cheerSec }; they sit, hands on their knees, and jump up with their arms high for a strike.
   */
  const regulars = [];
  let isRegularsAsked = false;
  async function askRegulars() {
    if (isRegularsAsked) return;
    isRegularsAsked = true;
    for (const look of REGULARS) {
      const body = await createDressedBody(look);
      scene.add(body.object);
      lighting.giveShadows(body.object, { canMove: true });
      alley.giveRoomLight(body.object);
      regulars.push(sitterOf(body));
    }
    seatFriends(seatedSeatNumbers);
  }
  function sitterOf(body) {
    const names = ["left_upper_leg", "left_lower_leg", "left_foot", "right_upper_leg", "right_lower_leg", "right_foot", "left_upper_arm", "left_lower_arm", "left_hand", "right_upper_arm", "right_lower_arm", "right_hand"];
    return { body, bones: Object.fromEntries(names.map((name) => [name, boneNamed(body.object, name)])), mover: createMover({ measures: body.gaitMeasures }), seat: null, cheerSec: 0, phaseRad: Math.random() * 6 };
  }
  /** Whether the regulars sit on the settee: not while they're bowling in this game themselves. */
  let isRegularsSitting = true;
  /** The seat numbers bowling in this game, or null for every bowler dressed (a friends' lane). */
  let gameSeatNumbers = null;
  /** The seat numbers of the bowlers sitting out right now. */
  let seatedSeatNumbers = [];
  const sitters = () => [...seatedSeatNumbers.map((seatNumber) => bowlers.get(seatNumber)?.sitter).filter(Boolean), ...regulars];
  /** Seats the bowlers waiting (by seat number) on the settee, and the regulars beside them while there's room. */
  function seatFriends(waitingSeatNumbers) {
    seatedSeatNumbers = waitingSeatNumbers;
    for (const regular of regulars) regular.seat = null;
    const waiting = waitingSeatNumbers.map((seatNumber) => bowlers.get(seatNumber)?.sitter).filter(Boolean);
    const fillers = waiting.length >= 2 || !isRegularsSitting ? [] : regulars.slice(0, 2 - waiting.length);
    [...waiting, ...fillers].forEach((sitter, orderIndex) => (sitter.seat = SETTEE_SEATS[SITTING_SEAT_INDEXES[orderIndex]]));
    for (const regular of regulars) regular.body.object.visible = Boolean(regular.seat);
  }
  const sitWay = { forward: new THREE.Vector3(), side: new THREE.Vector3(), upper: new THREE.Vector3(), lower: new THREE.Vector3() };
  /** One friend on the settee this frame: sitting, or up and cheering. */
  function drawSitter(sitter, deltaSec) {
    if (!sitter.seat) return;
    const { body, bones, seat } = sitter;
    body.object.visible = true;
    sitter.cheerSec = Math.max(0, sitter.cheerSec - deltaSec);
    const cheering = sitter.cheerSec > 0;
    sitter.phaseRad += deltaSec * CHEER_BOUNCES_PER_SEC * Math.PI * 2;
    const bounceM = cheering ? Math.abs(Math.sin(sitter.phaseRad)) * 0.06 + 0.04 : Math.sin(sitter.phaseRad * 0.08) * 0.004;
    body.object.position.set(seat.positionM.x, seat.positionM.y + SITTING_HIPS_OVER_SEAT_M - STANDING_HIPS_M * BODY_SCALE_NUMBER + bounceM, seat.positionM.z);
    body.object.rotation.set(0, seat.turnRad, 0);
    body.writePose(sitter.mover.update(deltaSec, { speedMPerSec: 0, isOnGround: true }));
    body.update(deltaSec);
    body.object.updateMatrixWorld(true);
    sitWay.forward.set(Math.sin(seat.turnRad), 0, Math.cos(seat.turnRad));
    sitWay.side.set(Math.cos(seat.turnRad), 0, -Math.sin(seat.turnRad));
    for (const side of ["left", "right"]) {
      const signNumber = side === "left" ? 1 : -1;
      const { [`${side}_upper_leg`]: upperLeg, [`${side}_lower_leg`]: lowerLeg, [`${side}_foot`]: foot, [`${side}_upper_arm`]: upperArm, [`${side}_lower_arm`]: lowerArm, [`${side}_hand`]: hand } = bones;
      if (upperLeg && lowerLeg && foot) {
        pointBone(upperLeg, lowerLeg, sitWay.upper.copy(sitWay.forward).addScaledVector(sitWay.side, signNumber * 0.12).setY(-0.12).normalize());
        pointBone(lowerLeg, foot, sitWay.lower.copy(sitWay.forward).multiplyScalar(0.15).setY(-1).normalize());
      }
      if (upperArm && lowerArm && hand) {
        if (cheering) {
          pointBone(upperArm, lowerArm, sitWay.upper.copy(sitWay.side).multiplyScalar(signNumber * 0.35).addScaledVector(sitWay.forward, 0.15).setY(1).normalize());
          pointBone(lowerArm, hand, sitWay.lower.copy(sitWay.side).multiplyScalar(signNumber * 0.1).setY(1).normalize());
        } else {
          pointBone(upperArm, lowerArm, sitWay.upper.copy(sitWay.forward).multiplyScalar(0.35).addScaledVector(sitWay.side, signNumber * 0.15).setY(-1).normalize());
          pointBone(lowerArm, hand, sitWay.lower.copy(sitWay.forward).addScaledVector(sitWay.side, -signNumber * 0.25).setY(-0.35).normalize());
        }
      }
    }
  }

  const look = { position: new THREE.Vector3(0, AIM_CAMERA.heightM, APPROACH_START_M + AIM_CAMERA.behindM), target: new THREE.Vector3(0, 0.3, -LANE.lengthM), fieldDeg: AIM_CAMERA.fieldDeg, shot: "aim", isCut: true, shotSec: 0, rideBall: new THREE.Vector3(0, 0, 0) };
  /** Points the camera for a shot; a change of shot between ride, impact, deck and settee is a cut, not a glide. */
  function frameShot(shot, { place = null, ball = null, deltaSec = 0 } = {}) {
    const isCut = shot !== look.shot && ["deck", "settee"].includes(shot) || (look.shot === "settee" && shot !== "settee") || (look.shot === "deck" && shot === "aim");
    if (shot !== look.shot) look.shotSec = 0;
    look.shotSec += deltaSec;
    look.shot = shot;
    if (isCut) look.isCut = true;
    if (shot === "aim" || shot === "approach") {
      look.position.set(place.x + AIM_CAMERA.sideM, AIM_CAMERA.heightM - (shot === "approach" ? 0.08 : 0), place.z + AIM_CAMERA.behindM);
      look.target.set(place.x * 0.4 + 0.45, 0.62, -LANE.lengthM);
      look.fieldDeg = AIM_CAMERA.fieldDeg;
    } else if (shot === "ride") {
      // Behind the ball down the lane; short of the pins it stops, rises a little and looks at them as the ball goes in.
      if (ball && ball.z > -LANE.lengthM) look.rideBall.set(ball.x, ball.y, ball.z);
      const held = look.rideBall;
      const holdZPositionM = -LANE.lengthM + RIDE_CAMERA.holdBeforePinsM;
      const holdShareNumber = Math.max(0, Math.min(1, (holdZPositionM + 1.5 - held.z) / 1.5));
      look.position.set(held.x * (0.85 - holdShareNumber * 0.5), RIDE_CAMERA.heightM + (RIDE_CAMERA.heldHeightM - RIDE_CAMERA.heightM) * holdShareNumber, Math.max(held.z, holdZPositionM) + RIDE_CAMERA.behindM);
      const aheadZPositionM = held.z - 8;
      look.target.set(held.x * 0.5 * (1 - holdShareNumber), 0.2 + holdShareNumber * 0.05, aheadZPositionM + (-LANE.lengthM - 0.5 - aheadZPositionM) * holdShareNumber);
      look.fieldDeg = RIDE_CAMERA.fieldDeg;
    } else if (shot === "deck") {
      look.position.set(0, DECK_CAMERA.heightM, DECK_CAMERA.zM - look.shotSec * 0.2);
      look.target.set(0, 0.15, -LANE.lengthM - 0.5);
      look.fieldDeg = DECK_CAMERA.fieldDeg;
    } else if (shot === "settee") {
      look.position.set(SETTEE_CAMERA.positionM.x + look.shotSec * 0.06, SETTEE_CAMERA.positionM.y, SETTEE_CAMERA.positionM.z - look.shotSec * 0.12);
      look.target.set(SETTEE_CAMERA.targetM.x, SETTEE_CAMERA.targetM.y, SETTEE_CAMERA.targetM.z);
      look.fieldDeg = SETTEE_CAMERA.fieldDeg;
    }
  }
  /** How long the pinsetter's lowering of the pins has left, seconds. */
  let rackDropSec = 0;
  /** Until when the settee shot holds, after a strike, ms on the page's clock. */
  let cheerUntilMs = 0;
  camera.position.copy(look.position);
  const aimedAt = new THREE.Vector3().copy(look.target);

  /**
   * A shot's field of view on this screen: on a tall phone the view opens up and down so it keeps as much width as
   * the shot has on a screen PORTRAIT_KEEPS_ASPECT_NUMBER wide, or the bowler fills the screen.
   */
  function fieldForScreen(fieldDeg) {
    if (camera.aspect >= PORTRAIT_KEEPS_ASPECT_NUMBER) return fieldDeg;
    const halfWidthTanNumber = Math.tan((fieldDeg * Math.PI) / 360) * PORTRAIT_KEEPS_ASPECT_NUMBER;
    return Math.min(MAXIMUM_FIELD_DEG, (Math.atan(halfWidthTanNumber / camera.aspect) * 360) / Math.PI);
  }
  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    lighting.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  /** The throw under way: who, what stage, and what it answers when it's done. */
  let turn = null;
  /** What the lane's monitor shows: the line planned, the ball's path this throw and the last one's, and its angle into the pins. */
  const mapState = { planPointsM: null, pathPointsM: null, lastPathPointsM: null, entryDeg: null };
  let lastMs = performance.now();
  /** The lane's own clock, which slows for the impact. */
  let laneMs = 0;
  let slowSec = 0;
  function runLane(deltaSec) {
    const timeShareNumber = slowSec > 0 ? IMPACT_TIME_SHARE_NUMBER + (1 - IMPACT_TIME_SHARE_NUMBER) * Math.max(0, 1 - slowSec / IMPACT_DURATION_SEC) ** 3 : 1;
    slowSec = Math.max(0, slowSec - deltaSec);
    laneMs += deltaSec * 1000 * timeShareNumber;
    lane.update(laneMs, deltaSec * timeShareNumber);
  }
  const ballWorld = new THREE.Vector3();

  const wanted = new THREE.Vector3();
  const lowerWay = new THREE.Vector3();
  const swingFront = new THREE.Vector3();
  /**
   * The bowler this frame: the walk's legs, and the bowling arm where the hand says. Carrying (before the swing) the
   * ball sits cradled at the waist; once the swing starts the arm points where the phone does, and the ball is at the
   * end of it.
   */
  function drawBowler(drawn, reading, deltaSec, walkSpeedMPerSec, isSwinging, heardArmWay = null) {
    drawn.body.object.position.copy(drawn.place);
    drawn.body.object.rotation.set(0, Math.PI, 0);
    const walkPose = drawn.mover.update(deltaSec, { speedMPerSec: walkSpeedMPerSec, isOnGround: true });
    // With the camera on, the player's whole body is the bowler's: the fitter is made the first time the camera sees
    // them, their legs hand over to the walk while the game walks them up, and the ball sits in the hand they hold the
    // phone in. Without it, the walk and the arm the phone points.
    const motionPlayer = !heardArmWay && reading?.player?.body ? reading.player : null;
    if (motionPlayer && !drawn.isFitterAsked) {
      drawn.isFitterAsked = true;
      createCharacterFitter({ measures: drawn.body.gaitMeasures }).then((fitter) => (drawn.fitter = fitter));
    }
    const isTracked = Boolean(motionPlayer && drawn.fitter);
    if (!isTracked && drawn.wasTracked) drawn.fitter?.reset();
    drawn.wasTracked = isTracked;
    if (isTracked) {
      drawn.walkShare += ((walkSpeedMPerSec > WALKING_SPEED_M_PER_SEC ? 1 : 0) - drawn.walkShare) * Math.min(1, deltaSec / LEGS_EASE_SEC);
      const handSide = motionPlayer.remote_hand_side === "left" ? "left" : "right";
      const fit = drawn.fitter.fit(motionPlayer, { walkPose, walkSharePct: Math.round(drawn.walkShare * 100), holdingHandSides: [handSide], deltaSec });
      // A step sideways moves the bowler's spot (stepTurn), so the hips stay over it here rather than stepping twice.
      fit.pose.hipsPositionM[0] = walkPose.hipsPositionM[0];
      fit.pose.hipsPositionM[2] = walkPose.hipsPositionM[2];
      drawn.body.update(deltaSec);
      drawn.body.writePose(fit.pose);
      drawn.body.object.updateMatrixWorld(true);
      const hand = drawn.bones[`${handSide}_hand`];
      if (hand) {
        hand.getWorldPosition(drawn.ball.position);
        drawn.ball.position.y -= BALL_PAST_HAND_M * 0.6;
      }
      // Its arm's way, for friends watching online, from the drawn shoulder to the drawn elbow.
      const { right_upper_arm: upper, right_lower_arm: lower } = drawn.bones;
      if (upper && lower) drawn.armWay.subVectors(lower.getWorldPosition(wanted), upper.getWorldPosition(lowerWay)).normalize();
      return;
    }
    drawn.walkShare = 1;
    drawn.body.writePose(walkPose);
    drawn.body.update(deltaSec);
    drawn.body.object.updateMatrixWorld(true);
    const { right_upper_arm: upper, right_lower_arm: lower, right_hand: hand } = drawn.bones;
    if (!upper || !lower || !hand) return;
    const rotation = reading?.player?.right_hand?.rotation ?? null;
    if (heardArmWay) wanted.copy(heardArmWay);
    else if (isSwinging && rotation) {
      pointingOf(rotation, wanted);
      // An arm never swings across the chest: the way is held to the bowler's own side.
      wanted.x = Math.max(-0.15, wanted.x);
      wanted.normalize();
    } else wanted.copy(CARRY_UPPER_WAY);
    drawn.armWay.lerp(wanted, 1 - Math.exp(-deltaSec * 30)).normalize();
    pointBone(upper, lower, drawn.armWay);
    if (isSwinging) {
      // The forearm follows the upper arm with a little bend toward where the swing is going.
      swingFront.set(0, drawn.armWay.z, -drawn.armWay.y).normalize();
      lowerWay.copy(drawn.armWay).addScaledVector(swingFront, SWING_ELBOW_SHARE_NUMBER).normalize();
    } else lowerWay.copy(CARRY_LOWER_WAY);
    pointBone(lower, hand, lowerWay);
    hand.getWorldPosition(drawn.ball.position);
    drawn.ball.position.addScaledVector(lowerWay, BALL_PAST_HAND_M);
  }

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.05, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    sound.frame();
    alley.update(deltaSec);
    for (const sitter of sitters()) drawSitter(sitter, deltaSec);
    if (watch) stepWatch(deltaSec);
    else {
      if (turn) stepTurn(nowMs, deltaSec);
      else runLane(deltaSec);
      for (const [pinIndex, pin] of pins.entries()) lane.physics.applyTo(pin, `pin:${pinIndex}`);
      // The pinsetter lowering the rack: the pins it set come down onto the deck instead of appearing on it.
      if (rackDropSec > 0) {
        rackDropSec = Math.max(0, rackDropSec - deltaSec);
        const dropShareNumber = rackDropSec / RACK_DROP_DURATION_SEC;
        const liftM = RACK_LIFT_M * dropShareNumber * dropShareNumber;
        for (const pinIndex of lane.standingPinIndexes()) pins[pinIndex].position.y += liftM;
      }
    }
    if (cheerUntilMs > nowMs) frameShot("settee", { deltaSec });
    else if (look.shot === "settee") frameShot(turn || watch ? look.shot : "deck", { deltaSec });
    // The camera eases toward where the throw wants it, or cuts.
    const easeShareNumber = look.isCut ? 1 : 1 - Math.exp(-deltaSec * (look.shot === "ride" ? 9 : 3.5));
    look.isCut = false;
    camera.position.lerp(look.position, easeShareNumber);
    aimedAt.lerp(look.target, easeShareNumber);
    camera.lookAt(aimedAt);
    // Behind and over the pins the view opens up less: above them is the pinsetter's dark pit.
    const fieldDeg = Math.min(fieldForScreen(look.fieldDeg), look.shot === "deck" ? look.fieldDeg * PIT_SHOT_WIDEST_SHARE_NUMBER : MAXIMUM_FIELD_DEG);
    if (Math.abs(camera.fov - fieldDeg) > 0.01) {
      camera.fov += (fieldDeg - camera.fov) * easeShareNumber;
      camera.updateProjectionMatrix();
    }
    lighting.render(camera, nowMs);
  }

  function stepTurn(nowMs, deltaSec) {
    const drawn = turn.drawn;
    const reading = turn.bowler.read(deltaSec, turn.stage === "aiming");
    // Where the camera sees the player: a step sideways moves the bowler with them, right up to the line.
    const form = turn.stage === "aiming" || turn.stage === "approach" ? turn.body.read(reading.player, turn.stage === "aiming") : turn.form;
    turn.form = form;
    const stepM = form?.stepM ?? 0;
    let walkSpeedMPerSec = 0;
    if (turn.stage === "aiming") {
      // Before the ball is picked up the bowler steps along the approach to their spot.
      turn.spotXM = (reading.spotPct / 100) * WIDEST_SPOT_M;
      const spotXPositionM = Math.max(-WIDEST_SPOT_M, Math.min(WIDEST_SPOT_M, turn.spotXM + stepM));
      drawn.place.x += (spotXPositionM - drawn.place.x) * (1 - Math.exp(-deltaSec * 8));
      drawn.place.z = APPROACH_START_M;
      drawn.spot.position.set(drawn.place.x, 0.004, APPROACH_STOP_M - 0.3);
      drawn.spot.visible = true;
      frameShot("aim", { place: drawn.place, deltaSec });
      if (reading.isGripped) {
        turn.stage = "approach";
        turn.onStage("approach");
        onBuzz(turn.bowler, 60, 30);
      }
    }
    drawn.line.visible = turn.stage === "aiming";
    if (turn.stage === "approach") {
      drawn.spot.visible = false;
      const spotXPositionM = Math.max(-WIDEST_SPOT_M, Math.min(WIDEST_SPOT_M, turn.spotXM + stepM));
      drawn.place.x += (spotXPositionM - drawn.place.x) * (1 - Math.exp(-deltaSec * 6));
      if (drawn.place.z > APPROACH_STOP_M) {
        walkSpeedMPerSec = APPROACH_SPEED_M_PER_SEC;
        drawn.place.z = Math.max(APPROACH_STOP_M, drawn.place.z - APPROACH_SPEED_M_PER_SEC * deltaSec);
      }
      frameShot("approach", { place: drawn.place, deltaSec });
      if (reading.released) {
        const handSide = reading.player?.remote_hand_side === "left" ? "left" : "right";
        const thrown = reading.released.isFumble ? reading.released : judgeRelease(reading.released, { handSide, form });
        if (thrown.isFumble) {
          // Let go with no swing: the bowler keeps the ball and goes back to their spot.
          turn.stage = "aiming";
          turn.onStage("fumble");
        } else {
          ballWorld.copy(drawn.ball.position);
          drawn.ball.visible = false;
          drawn.rolling.visible = true;
          lane.throwBall({ placeM: { x: Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, ballWorld.x)), y: BALL.radiusM, z: Math.min(-0.05, ballWorld.z - 0.4) }, speedMPerSec: thrown.speedMPerSec, angleDeg: thrown.angleDeg, spinPct: thrown.spinPct });
          sound.drop();
          onBuzz(turn.bowler, 90, 70);
          turn.stage = "rolling";
          turn.thrown = thrown;
          // The speed the ball really leaves at, as the lane holds it, for the speed box.
          turn.onStage("rolling", { ...thrown, speedMPerSec: Math.max(BALL.slowestSpeedMPerSec, Math.min(BALL.fastestSpeedMPerSec, thrown.speedMPerSec)) });
        }
      }
    }
    if (turn.stage === "approach" || turn.stage === "aiming") lane.holdBall({ x: drawn.place.x, y: -2, z: drawn.place.z });
    turn.walkSpeedMPerSec = walkSpeedMPerSec;
    turn.isSwinging = Boolean(reading.isGripped) || turn.stage === "rolling" || turn.stage === "settling";
    turn.curvePct = reading.curvePct ?? 0;
    drawBowler(drawn, reading, deltaSec, walkSpeedMPerSec, turn.isSwinging);
    if (drawn.line.visible) aimLineTo(drawn.line, Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, drawn.ball.position.x)), reading.curvePct ?? 0);
    if (turn.stage === "aiming" || turn.stage === "approach") {
      if (turn.stage === "aiming") mapState.planPointsM = curvePath(Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, drawn.ball.position.x)), turn.curvePct, 24);
      mapState.pathPointsM = null;
      mapState.entryDeg = null;
    }
    if (turn.stage === "approach" || turn.stage === "aiming") {
      drawn.ball.visible = true;
      drawn.rolling.visible = false;
    }

    if (turn.stage === "rolling" || turn.stage === "settling") {
      runLane(deltaSec);
      const ball = lane.ball();
      lane.physics.applyTo(drawn.rolling, "ball");
      const path = lane.path();
      if (path) {
        mapState.pathPointsM = path.pointsM;
        mapState.entryDeg = path.entryDeg;
      }
      const ballSpeedMPerSec = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.z);
      sound.roll(ball.positionM.z > -LANE.lengthM - 0.5 && ball.positionM.y > -0.2 ? ballSpeedMPerSec : 0, ball.isInGutter);
      if (ball.isInGutter && !turn.isGutterHeard) {
        turn.isGutterHeard = true;
        sound.gutter();
      }
      turn.rumbleSec -= deltaSec;
      if (turn.rumbleSec <= 0 && turn.stage === "rolling") {
        // The ball's roll, felt in the hand as it goes.
        onBuzz(turn.bowler, 120, Math.min(40, ballSpeedMPerSec * 4));
        turn.rumbleSec = 0.3;
      }
      if (turn.stage === "rolling") {
        const isNearPins = ball.positionM.z < -LANE.lengthM + SLOW_FROM_PINS_M;
        if (isNearPins && !turn.isSlowed && !ball.isInGutter) {
          slowSec = IMPACT_DURATION_SEC;
          turn.isSlowed = true;
        }
        frameShot("ride", { ball: ball.positionM, deltaSec });
        if (lane.isAtPins()) {
          turn.stage = "settling";
          turn.onStage("settling");
          if (!ball.isInGutter) onBuzz(turn.bowler, 280, 90);
        }
      }
      if (turn.stage === "settling") {
        frameShot(turn.settleSec < RIDE_CAMERA.holdAfterImpactSec ? "ride" : "deck", { deltaSec });
        turn.settleSec += deltaSec;
        if (lane.isSettled()) {
          mapState.lastPathPointsM = mapState.pathPointsM;
          sound.roll(0, false);
          sound.ballReturn();
          const knockedCount = lane.knockedPinIndexes().length;
          const finished = turn;
          turn = null;
          finished.resolve({ knockedCount, thrown: finished.thrown });
        }
      }
    }
  }
  /** Another bowler's throw, watched: { drawn, read(), stage, pinPlaces } where read answers their game's look. */
  let watch = null;
  const heard = { place: new THREE.Vector3(), later: new THREE.Vector3(), turn: new THREE.Quaternion(), laterTurn: new THREE.Quaternion(), armWay: new THREE.Vector3() };
  /** Places a mesh between two heard { positionM, turn } by share. */
  function placeBetween(mesh, earlierPlace, earlierTurn, laterPlace, laterTurn, share) {
    heard.place.set(earlierPlace.x, earlierPlace.y, earlierPlace.z);
    heard.later.set(laterPlace.x, laterPlace.y, laterPlace.z);
    mesh.position.lerpVectors(heard.place, heard.later, share);
    heard.turn.set(earlierTurn.x, earlierTurn.y, earlierTurn.z, earlierTurn.w);
    heard.laterTurn.set(laterTurn.x, laterTurn.y, laterTurn.z, laterTurn.w);
    mesh.quaternion.slerpQuaternions(heard.turn, heard.laterTurn, share);
  }

  function stepWatch(deltaSec) {
    const drawn = watch.drawn;
    const seen = watch.read();
    if (!seen) {
      drawBowler(drawn, null, deltaSec, 0, false);
      return;
    }
    const { earlier, later, share } = seen;
    const mix = (from, to) => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: from.z + (to.z - from.z) * share });
    const stage = later.stage;
    if (stage !== watch.stage) {
      if (stage === "rolling") sound.drop();
      if (stage === "settling") slowSec = 0;
      watch.stage = stage;
      watch.stageSec = 0;
    }
    watch.stageSec = (watch.stageSec ?? 0) + deltaSec;
    const bowlerM = mix(earlier.bowlerM, later.bowlerM);
    drawn.place.set(bowlerM.x, 0, bowlerM.z);
    heard.armWay.set(later.armWay.x, later.armWay.y, later.armWay.z);
    drawBowler(drawn, null, deltaSec, later.walkSpeedMPerSec, later.isSwinging, later.isSwinging ? heard.armWay : null);
    // The ball: in the hand while carried, rolling once it's let go.
    const ballMesh = later.isBallRolling ? drawn.rolling : drawn.ball;
    drawn.ball.visible = !later.isBallRolling;
    drawn.rolling.visible = later.isBallRolling;
    if (later.isBallRolling) placeBetween(ballMesh, earlier.isBallRolling ? earlier.ballM : later.ballM, earlier.isBallRolling ? earlier.ballTurn : later.ballTurn, later.ballM, later.ballTurn, share);
    for (const [pinIndex, pin] of pins.entries()) {
      const before = earlier.pins[pinIndex];
      const after = later.pins[pinIndex];
      placeBetween(pin, before.positionM, before.turn, after.positionM, after.turn, share);
      // A pin that moves fast was knocked: the clatter is made here from how it moved.
      const movedM = Math.hypot(after.positionM.x - before.positionM.x, after.positionM.y - before.positionM.y, after.positionM.z - before.positionM.z);
      const gapSec = Math.max(0.03, (later.atMs - earlier.atMs) / 1000);
      if (later !== watch.knockedLook && movedM / gapSec > 0.6) sound.hit({ speedMPerSec: movedM / gapSec, surfaceName: "pin", otherSurfaceName: pinIndex % 3 === 0 ? "ball" : "pin" });
    }
    watch.knockedLook = later;
    const ballSpeedMPerSec = later.isBallRolling && earlier.isBallRolling ? Math.hypot(later.ballM.x - earlier.ballM.x, later.ballM.z - earlier.ballM.z) / Math.max(0.03, (later.atMs - earlier.atMs) / 1000) : 0;
    sound.roll(stage === "rolling" && later.ballM.y > -0.2 ? ballSpeedMPerSec : 0, later.isInGutter);
    drawn.line.visible = stage === "aiming";
    if (drawn.line.visible) aimLineTo(drawn.line, Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, drawn.ball.position.x)), later.curvePct);
    drawn.spot.visible = stage === "aiming";
    drawn.spot.position.set(drawn.place.x, 0.004, APPROACH_STOP_M - 0.3);
    // The camera as the bowler's own: behind them while they aim and walk up, riding the ball, then over the deck.
    if (cheerUntilMs > performance.now()) return;
    if (stage === "aiming" || stage === "approach") frameShot(stage === "aiming" ? "aim" : "approach", { place: drawn.place, deltaSec });
    else if (stage === "rolling") {
      frameShot("ride", { ball: drawn.rolling.position, deltaSec });
    } else frameShot(look.shot === "ride" && watch.stageSec < RIDE_CAMERA.holdAfterImpactSec ? "ride" : "deck", { deltaSec });
  }

  function showOnly(seatNumber) {
    askRegulars();
    const waiting = (gameSeatNumbers ?? [...bowlers.keys()]).filter((each) => each !== seatNumber && bowlers.has(each));
    for (const drawn of bowlers.values()) drawn.sitter.seat = null;
    seatFriends(waiting);
    for (const [each, drawn] of bowlers) {
      drawn.body.object.visible = each === seatNumber || Boolean(drawn.sitter.seat);
      drawn.ball.visible = each === seatNumber;
      drawn.rolling.visible = false;
      drawn.line.visible = false;
      drawn.spot.visible = false;
    }
  }

  requestAnimationFrame(frame);

  return {
    /**
     * One throw. bowler is { seatNumber, read(deltaSec) } where read answers throw.js's reading for this bowler;
     * onStage(stageName) hears "approach", "rolling", "settling" and "fumble". Answers { knockedCount, thrown }.
     */
    async throwOne(bowler, onStage = () => {}) {
      watch = null;
      showOnly(bowler.seatNumber);
      const drawn = await bowlerFor(bowler.seatNumber);
      drawn.body.object.visible = true;
      drawn.place.set(drawn.place.x, 0, APPROACH_START_M);
      drawn.rolling.visible = false;
      return new Promise((resolve) => {
        turn = { bowler, drawn, stage: "aiming", onStage, resolve, settleSec: 0, rumbleSec: 0, thrown: null, walkSpeedMPerSec: 0, isSwinging: false, curvePct: 0, body: createBodyReader(), form: null, spotXM: 0, isSlowed: false };
      });
    },
    /**
     * How the lane looks during this game's own throw, for others to watch: the stage, the bowler, the ball and the
     * pins as they're drawn. null between throws.
     */
    lookNow() {
      if (!turn) return null;
      const drawn = turn.drawn;
      const isBallRolling = turn.stage === "rolling" || turn.stage === "settling";
      const ballMesh = isBallRolling ? drawn.rolling : drawn.ball;
      const place = (vector) => ({ x: vector.x, y: vector.y, z: vector.z });
      const turnOf = (quaternion) => ({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
      return {
        stage: turn.stage,
        bowlerM: place(drawn.place),
        armWay: place(drawn.armWay),
        walkSpeedMPerSec: turn.walkSpeedMPerSec,
        isSwinging: turn.isSwinging,
        curvePct: Math.max(-100, Math.min(100, turn.curvePct)),
        ballM: place(ballMesh.position),
        ballTurn: turnOf(ballMesh.quaternion),
        isBallRolling,
        isInGutter: lane.ball()?.isInGutter ?? false,
        pins: pins.map((pin) => ({ positionM: place(pin.position), turn: turnOf(pin.quaternion) })),
      };
    },
    /**
     * Watches another bowler's throw at seatNumber until stopWatching: read() answers how their lane looked a moment ago
     * ({ earlier, later, share }, online-game.js), or null before it's come.
     */
    async watchOne(seatNumber, read) {
      showOnly(seatNumber);
      const drawn = await bowlerFor(seatNumber);
      showOnly(seatNumber);
      drawn.place.set(drawn.place.x, 0, APPROACH_START_M);
      watch = { drawn, read, stage: null, knockedLook: null };
    },
    stopWatching() {
      if (!watch) return;
      sound.roll(0, false);
      watch = null;
    },
    /** Sets the pins for the next throw: all ten, or the ones left standing. */
    setPins: ({ isFreshRack }) => {
      lane.setPins({ isFreshRack });
      rackDropSec = RACK_DROP_DURATION_SEC;
      sound.rack();
    },
    /** The seat numbers bowling in this game: the others leave, and the regulars sit out only when they bowl themselves. */
    setGameSeats(seatNumbers) {
      gameSeatNumbers = [...seatNumbers];
      isRegularsSitting = !seatNumbers.some((seatNumber) => HOUSE_SEAT_NUMBERS.includes(seatNumber));
      seatFriends(seatedSeatNumbers.filter((seatNumber) => gameSeatNumbers.includes(seatNumber)));
    },
    /** Dresses a bowler before their first turn, so a turn starts at once. */
    dress: (seatNumber) => bowlerFor(seatNumber),
    /** The pins standing right now, for the throw that's coming. */
    standingPinCount: () => lane.standingPinIndexes().length,
    /** Settles once the first picture is ready to show. */
    whenSmooth: async () => {
      await engine.whenBuilt();
      await engine.whenSmooth?.();
    },
    /** Cuts to the friends on the settee for durationMs, for a strike. */
    cheer(durationMs = 2200) {
      cheerUntilMs = performance.now() + durationMs;
      for (const sitter of sitters()) sitter.cheerSec = CHEER_DURATION_SEC * (0.8 + Math.random() * 0.3);
    },
    /**
     * What the lane's monitor draws, from above: the planned line, the ball's path and the last throw's ({ xM, zM }
     * points), the ball, its angle into the pins, and each pin's place and whether it stands.
     */
    laneMap() {
      const standing = new Set(lane.standingPinIndexes());
      const ball = turn && (turn.stage === "rolling" || turn.stage === "settling") ? lane.ball() : null;
      return {
        ...mapState,
        ballM: ball && ball.positionM.y > -0.2 ? { xM: ball.positionM.x, zM: ball.positionM.z } : null,
        pins: pins.map((pin, pinIndex) => ({ xM: pin.position.x, zM: pin.position.z, isStanding: watch ? Math.abs(pin.quaternion.x) + Math.abs(pin.quaternion.z) < 0.25 && pin.position.y > -0.5 : standing.has(pinIndex), isOnDeck: pin.position.y > -0.5 })),
      };
    },
    /** A new game on a freshly dressed lane. */
    newGame() {
      lane.newGame();
      mapState.lastPathPointsM = null;
    },
    /** Mixes the league night (0) into the cosmic session (1). */
    setNight: (share) => alley.setNight(share),
    monitor: alley.monitor,
    /** The scene, for a speed check to look inside. */
    scene,
    engine,
    lighting,
    lane,
  };
}
