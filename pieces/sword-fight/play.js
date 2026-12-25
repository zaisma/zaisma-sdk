// The fight, drawn. Each frame a player's movement goes onto their fighter (the engine piece's character fit): the
// pose onto the body, the sword into its grip turned as the phone is, the game's walk under them while it walks the
// fighter in or back. A rival is a made-up player (rivals.js) and goes the same way. The rules (fight.js) get the
// fitted bodies and blades, never a player, and what they answer is drawn: sparks, a flash, the camera's punch, a
// slowed moment, a buzz in the hand.
//
// Between two rooms (online), a game fits only its own player, draws that fighter at once and sends the fit through
// the motion piece; the other fighter is drawn from the fit that arrives, and the rules run once for both on the
// game server, or with no server code in the host's game (online.js).
import * as THREE from "three";
import { createCharacterFitter } from "./pieces/@zaisma/engine/index.js";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createEffects } from "./pieces/@zaisma/effects/index.js";
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { createArms, createFeel, motionKind, solveArm as solveArmPoints } from "./pieces/@zaisma/motion-online/index.js";
import { createMover, poseJoints } from "./pieces/@zaisma/skeleton/gait.js";
import { FIGHT_SETTINGS, bladeOf, bodyParts, createFight, facingYawRad, offLine } from "./fight.js";
import { fightMotion } from "./moving.js";
import { EVENT_NAMES, FIGHT_EVENT_NAME, INTENT_EVENT_NAME, INTENT_GAP_MS, TOLD_GAP_MS, createFightJudge, createToldFight, readIntent, readTold } from "./online.js";
import { createRival, STANCES } from "./rivals.js";
import { createStickSword } from "./pointer.js";
import { createEdgeLeader, stancePlayer } from "./stance.js";
import { ARENA_LIGHTING, buildArena } from "./look/arena.js";
import { createFighterLook } from "./look/fighters.js";
import { CLASH_EFFECTS, CLASH_LIGHTS } from "./look/clash.js";

/** How long a player may be out of sight before their fighter goes back to the mouse, seconds. */
const PLAYER_GONE_AFTER_SEC = 2;

// Phones whose player left the remote's page (home, a notification, the lock): Zaisma's phone link says so on "motion",
// as ["away",1], and ["away",0] once it's back. That player's fighter holds a guard meanwhile instead of standing open.
const awayPhoneSeatIndexes = new Set();
let isListeningForAway = false;
function listenForAway() {
  const phoneLink = globalThis.zaismaPhoneLink;
  if (isListeningForAway || !phoneLink || typeof phoneLink.onMessage !== "function") return;
  isListeningForAway = true;
  phoneLink.onMessage((seatIndex, channelName, text) => {
    if (channelName !== "motion" || !Number.isInteger(seatIndex)) return;
    if (text === '["away",1]') awayPhoneSeatIndexes.add(seatIndex);
    else if (text === '["away",0]') awayPhoneSeatIndexes.delete(seatIndex);
  });
}
/**
 * The camera, close behind the near fighter and swung to its side, looking at the middle of the fight, so both
 * fighters and both blades show: how far behind it, to its right and up, metres; how high it
 * looks, and how far from the rival toward the near fighter (0 the rival, 1 the near fighter); its view, degrees.
 * It lives with the fight: it swings away from the side a cut comes from so the blade crosses the picture, leans
 * with the near fighter, pushes in on a wind-up, and swings round toward the side for a moment when blades meet.
 */
/** Where the player's own hand has its sword while the real one is stopped on the other's blade: a thin, flickering wisp. */
const GHOST_MATERIAL = new THREE.MeshBasicMaterial({ color: "#7fb4ff", transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
const GHOST_THIN_SHARE_NUMBER = 0.55;
const heldPlace = new THREE.Vector3();
const heldTurn = new THREE.Quaternion();
const reach = { chestM: new THREE.Vector3(), chestTurn: new THREE.Quaternion(), handGoalTurn: new THREE.Quaternion(), shoulderM: new THREE.Vector3(), elbowM: new THREE.Vector3(), wristM: new THREE.Vector3(), wristToGripM: new THREE.Vector3(), targetGripM: new THREE.Vector3(), targetWristM: new THREE.Vector3(), handTurn: new THREE.Quaternion(), bodyTurn: new THREE.Quaternion(), swordShift: new THREE.Quaternion(), elbowGoalM: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), turn: new THREE.Quaternion(), parentTurn: new THREE.Quaternion(), boneTurn: new THREE.Quaternion() };

/** Turns a bone by turn, given in the world's frame, and brings its children along. */
function turnBoneInWorld(bone, turn) {
  bone.parent.getWorldQuaternion(reach.parentTurn);
  bone.getWorldQuaternion(reach.boneTurn);
  bone.quaternion.copy(reach.parentTurn.invert().multiply(reach.boneTurn.premultiply(turn)));
  bone.updateMatrixWorld(true);
}

/**
 * Puts a fighter's sword hand on the sword where it's shown (shownPlace, shownTurn) rather than where the player's hand
 * has it (handPlace, handTurn), both in the body's own space: the hand turns with the sword, and the arm is solved to
 * reach it (solveArm). With the two the same, the arm is still solved, so it bends only as an arm can.
 */
function reachSword(drawn, handPlace, handTurn, shownPlace, shownTurn) {
  const bones = armBonesFor(drawn, drawn.handSide);
  if (!bones) return;
  const object = drawn.body.object;
  object.updateMatrixWorld(true);
  object.getWorldQuaternion(reach.bodyTurn);
  // How the sword is turned from where the hand has it, in the world's frame; the hand turns the same.
  reach.swordShift.copy(reach.bodyTurn).multiply(shownTurn).multiply(reach.turn.copy(handTurn).invert()).multiply(reach.parentTurn.copy(reach.bodyTurn).invert());
  bones[2].getWorldPosition(reach.wristM);
  bones[2].getWorldQuaternion(reach.handTurn);
  // The grip rides on the hand: turned with it, it puts the wrist where the wrist must go.
  reach.wristToGripM.copy(object.localToWorld(reach.from.copy(handPlace))).sub(reach.wristM).applyQuaternion(reach.swordShift);
  reach.targetWristM.copy(object.localToWorld(reach.to.copy(shownPlace))).sub(reach.wristToGripM);
  solveArm(drawn, drawn.handSide, reach.targetWristM, reach.handGoalTurn.copy(reach.swordShift).multiply(reach.handTurn));
}

/** A fighter's other arm, solved where it is, so it too bends only as an arm can. */
function steadyFreeArm(drawn) {
  const side = drawn.handSide === "right" ? "left" : "right";
  const bones = armBonesFor(drawn, side);
  if (!bones) return;
  drawn.body.object.updateMatrixWorld(true);
  bones[2].getWorldPosition(reach.targetWristM);
  solveArm(drawn, side, reach.targetWristM, null);
}

/**
 * Solves one arm (upper arm, lower arm, hand) to put its wrist at targetWristM, in the world, with the motion piece's
 * solveArm: a hand that would sink into the chest is put out in front of it, and the elbow bends only as an arm can,
 * never into the body. handTurn, when given, is the hand's turn in the world.
 */
function solveArm(drawn, side, targetWristM, handTurn) {
  const bones = armBonesFor(drawn, side);
  const chest = drawn.chestBone ?? (drawn.chestBone = boneNamed(drawn.body.object, "chest"));
  if (!bones || !chest) return;
  const [upper, lower, hand] = bones;
  chest.getWorldPosition(reach.chestM);
  chest.getWorldQuaternion(reach.chestTurn);
  upper.getWorldPosition(reach.shoulderM);
  lower.getWorldPosition(reach.elbowM);
  hand.getWorldPosition(reach.wristM);
  // The chest's own frame: left, up and forward are the rig's +x, +y and +z, turned with the chest.
  const frame = { chestM: reach.chestM.toArray(), left: reach.from.set(1, 0, 0).applyQuaternion(reach.chestTurn).toArray(), up: reach.from.set(0, 1, 0).applyQuaternion(reach.chestTurn).toArray(), forward: reach.from.set(0, 0, 1).applyQuaternion(reach.chestTurn).toArray() };
  const solved = solveArmPoints({ side, shoulderM: reach.shoulderM.toArray(), elbowM: reach.elbowM.toArray(), wristM: reach.wristM.toArray(), targetWristM: targetWristM.toArray(), frame });
  reach.elbowGoalM.fromArray(solved.elbowM);
  reach.targetWristM.fromArray(solved.wristM);
  turnBoneInWorld(upper, reach.turn.setFromUnitVectors(reach.from.subVectors(reach.elbowM, reach.shoulderM).normalize(), reach.to.subVectors(reach.elbowGoalM, reach.shoulderM).normalize()));
  lower.getWorldPosition(reach.elbowM);
  hand.getWorldPosition(reach.wristM);
  turnBoneInWorld(lower, reach.turn.setFromUnitVectors(reach.from.subVectors(reach.wristM, reach.elbowM).normalize(), reach.to.subVectors(reach.targetWristM, reach.elbowM).normalize()));
  if (handTurn) {
    hand.parent.getWorldQuaternion(reach.parentTurn);
    hand.quaternion.copy(reach.parentTurn.invert().multiply(handTurn));
    hand.updateMatrixWorld(true);
  }
}

/** A fighter's arm bones on side, found once. */
function armBonesFor(drawn, side) {
  drawn.armBonesBySide ??= {};
  if (drawn.armBonesBySide[side] === undefined) drawn.armBonesBySide[side] = armBonesOf(drawn.body.object, side);
  return drawn.armBonesBySide[side];
}

/** A body's bone by its name, or null. */
function boneNamed(object, name) {
  let found = null;
  object.traverse((part) => {
    if (part.isBone && part.name === name && !found) found = part;
  });
  return found;
}

/** A sword knocked out of the hand: how fast it leaves, up and away from the one who parried, how fast it spins, and
 * how hard it falls. */
const DISARM_UP_M_PER_SEC = 3.4;
const DISARM_AWAY_M_PER_SEC = 1.6;
const DISARM_SPIN_RAD_PER_SEC = 14;
const GRAVITY_M_PER_SEC_PER_SEC = 9.8;
const SWORD_LYING_HEIGHT_M = 0.03;
const flyAway = new THREE.Vector3();

/** Sends a fighter's sword flying out of its hand, away from parrierPosition. */
function launchSword(drawn, parrierPosition) {
  drawn.sword.updateWorldMatrix(true, false);
  drawn.sword.matrixWorld.decompose(drawn.flyingSword.position, drawn.flyingSword.quaternion, drawn.flyingSword.scale);
  flyAway.subVectors(drawn.flyingSword.position, parrierPosition).setY(0).normalize();
  drawn.flight = { velocity: new THREE.Vector3(flyAway.x * DISARM_AWAY_M_PER_SEC, DISARM_UP_M_PER_SEC, flyAway.z * DISARM_AWAY_M_PER_SEC), spinAxis: new THREE.Vector3(-flyAway.z, 0, flyAway.x).normalize(), isLying: false };
  drawn.flyingSword.visible = true;
}

/** Carries a flying sword on: up, turning over, down, and lying on the ground till its fighter has it back. */
function flySword(drawn, isDisarmed, deltaSec) {
  if (!isDisarmed || !drawn.flight) {
    drawn.flyingSword.visible = false;
    drawn.flight = null;
    return;
  }
  const flight = drawn.flight;
  if (flight.isLying) return;
  flight.velocity.y -= GRAVITY_M_PER_SEC_PER_SEC * deltaSec;
  drawn.flyingSword.position.addScaledVector(flight.velocity, deltaSec);
  drawn.flyingSword.rotateOnWorldAxis(flight.spinAxis, DISARM_SPIN_RAD_PER_SEC * deltaSec);
  if (drawn.flyingSword.position.y <= SWORD_LYING_HEIGHT_M && flight.velocity.y < 0) {
    // Down: it lies flat on the ground, along the way it flew.
    drawn.flyingSword.position.y = SWORD_LYING_HEIGHT_M;
    drawn.flyingSword.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(flight.velocity.x, 0, flight.velocity.z).normalize());
    flight.isLying = true;
  }
}

/** The player with its arms steadied and solved by the motion piece (one createArms a fighter): a still arm barely
 * moves, a moving one, or the phone turning, comes through at once. A fighter no camera tracks is left as it is. */
function steadyArms(drawn, player, deltaSec) {
  drawn.arms ??= createArms();
  if (!drawn.isTracked || !player?.body?.positions_m) {
    drawn.arms.reset();
    return player;
  }
  return drawn.arms.take(player, deltaSec);
}

/** How long the phone must stay in the other hand before the sword changes hands. */
const HAND_SWITCH_HOLD_SEC = 2;

/**
 * The player with the sword kept in one hand. Hands close together, or both on the grip, can make the phone seem to be
 * in the other hand for a moment; the sword stays where it was, turned by the phone, and changes hands only once the
 * phone has stayed in the other for HAND_SWITCH_HOLD_SEC.
 */
function steadyHandPlayer(drawn, player, deltaSec) {
  const heardSide = player.remote_hand_side;
  if (heardSide !== "left" && heardSide !== "right") return player;
  drawn.otherHandForSec = heardSide === drawn.handSide ? 0 : (drawn.otherHandForSec ?? 0) + deltaSec;
  if (drawn.otherHandForSec >= HAND_SWITCH_HOLD_SEC) {
    Object.assign(drawn, { handSide: heardSide, otherHandForSec: 0 });
    return player;
  }
  if (heardSide === drawn.handSide) return player;
  // The phone's turning, given to the hand that keeps the sword; where that hand is stays the camera's.
  const phoneHand = player[`${heardSide}_hand`];
  const keptKey = `${drawn.handSide}_hand`;
  const keptHand = player[keptKey];
  if (!phoneHand || !keptHand) return player;
  return { ...player, remote_hand_side: drawn.handSide, [keptKey]: { ...keptHand, source_kind: phoneHand.source_kind, rotation: phoneHand.rotation, turn_rate_rad_per_sec: phoneHand.turn_rate_rad_per_sec, rotation_confidence_pct: phoneHand.rotation_confidence_pct } };
}

/** How fast the sword's grip moves over to the tracked phone as the camera finds it, and back to the camera's hand as it loses it, a second. */
const TOOL_BLEND_RATE_PER_SEC = 8;
/** Zaisma's joint order: each side's shoulder, elbow, wrist and hand in body.positions_m, three numbers each. */
const ARM_INDEXES = { left: [4, 5, 6, 7], right: [8, 9, 10, 11] };
/**
 * The player's own arm: its upper and lower lengths are the longest the camera saw lately, coming down this slowly, metres a
 * second. An arm pointed at the camera looks short and bent to it, so its lengths are learned while it's across.
 */
const ARM_LENGTH_SETTLE_M_PER_SEC = 0.02;
/** How fast a learned length can grow, metres a second: one picture where the camera got the arm wrong moves it little. */
const ARM_LENGTH_GROW_M_PER_SEC = 0.3;
/** Shorter than this, an arm the camera measured is no arm. */
const LEAST_ARM_PART_M = 0.12;

const jointAt = (positionsM, jointIndex) => ({ x: positionsM[jointIndex * 3], y: positionsM[jointIndex * 3 + 1], z: positionsM[jointIndex * 3 + 2] });
const setJointAt = (positionsM, jointIndex, point) => {
  positionsM[jointIndex * 3] = point.x;
  positionsM[jointIndex * 3 + 1] = point.y;
  positionsM[jointIndex * 3 + 2] = point.z;
};
const vectorOf = (from, to) => ({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
const lengthOf = (vector) => Math.hypot(vector.x, vector.y, vector.z);
const scaled = (vector, number) => ({ x: vector.x * number, y: vector.y * number, z: vector.z * number });
const added = (first, second) => ({ x: first.x + second.x, y: first.y + second.y, z: first.z + second.z });

/**
 * The arm from shoulder to a wrist at target, on the player's own arm lengths: straight once the target is as far as the
 * arm reaches (a full stab is a straight arm), else bent the way the camera saw the elbow bend. Answers { elbowM, wristM }.
 */
function armTo(shoulderM, cameraElbowM, targetM, upperM, lowerM) {
  const reachM = upperM + lowerM;
  const toTarget = vectorOf(shoulderM, targetM);
  const distanceM = Math.min(Math.max(lengthOf(toTarget), Math.abs(upperM - lowerM) + 0.02), reachM * 0.999);
  const way = scaled(toTarget, 1 / (lengthOf(toTarget) || 1));
  // The elbow bends toward where the camera saw it, away from the shoulder-to-wrist line; else down.
  const toElbow = vectorOf(shoulderM, cameraElbowM);
  const elbowAlongM = toElbow.x * way.x + toElbow.y * way.y + toElbow.z * way.z;
  let bend = vectorOf(scaled(way, elbowAlongM), toElbow);
  if (lengthOf(bend) < 1e-3) bend = { x: 0, y: -1, z: 0 };
  bend = scaled(bend, 1 / lengthOf(bend));
  const alongM = (upperM * upperM - lowerM * lowerM + distanceM * distanceM) / (2 * distanceM);
  const outM = Math.sqrt(Math.max(0, upperM * upperM - alongM * alongM));
  return { elbowM: added(shoulderM, added(scaled(way, alongM), scaled(bend, outM))), wristM: added(shoulderM, scaled(way, distanceM)) };
}

/**
 * The player with the sword arm reaching where the camera sees the phone (setUp's "tracked_tool"): the phone is the
 * grip, so the hand is at its screen's middle, out at arm's length or tucked in. The fit gives the fighter the
 * direction of each of the player's bones, so the whole arm is worked out to reach the phone on the player's own arm
 * lengths, elbow included: a full stab is a straight arm on the fighter too, where the camera alone sees an arm
 * pointed at it as short and bent. The camera's own hand trembles and lags a swing; the tracked phone doesn't. Found
 * or lost, the arm glides over in a moment instead of jumping. Without a tracked phone the player is answered as it is.
 */
function toolHandPlayer(drawn, player, deltaSec) {
  const tool = player?.tool ?? null;
  const isSeen = Boolean(tool?.is_seen && tool.position_m && Number.isFinite(tool.position_m.x));
  const followShareNumber = 1 - Math.exp(-TOOL_BLEND_RATE_PER_SEC * Math.max(0, deltaSec));
  drawn.toolShare = (drawn.toolShare ?? 0) + ((isSeen ? 1 : 0) - (drawn.toolShare ?? 0)) * followShareNumber;
  if (isSeen) drawn.lastToolM = tool.position_m;
  const side = drawn.handSide;
  const handKey = `${side}_hand`;
  const hand = player?.[handKey];
  const positionsM = player?.body?.positions_m;
  if (drawn.toolShare < 0.01 || !drawn.lastToolM || !hand || !Array.isArray(positionsM) || positionsM.length < 36) return player;
  // The arm on the hand's own side of the body (x is the player's right): the camera now and then takes a person's
  // left for their right for a picture or two.
  const isSwapped = jointAt(positionsM, ARM_INDEXES.right[0]).x < jointAt(positionsM, ARM_INDEXES.left[0]).x;
  const armSide = isSwapped ? (side === "right" ? "left" : "right") : side;
  const [shoulderIndex, elbowIndex, wristIndex, handIndex] = ARM_INDEXES[armSide];
  const shoulderM = jointAt(positionsM, shoulderIndex);
  const elbowM = jointAt(positionsM, elbowIndex);
  const wristM = jointAt(positionsM, wristIndex);
  const handM = jointAt(positionsM, handIndex);
  const seenUpperM = lengthOf(vectorOf(shoulderM, elbowM));
  const seenLowerM = lengthOf(vectorOf(elbowM, wristM));
  const settleM = ARM_LENGTH_SETTLE_M_PER_SEC * Math.max(0, deltaSec);
  const growM = ARM_LENGTH_GROW_M_PER_SEC * Math.max(0, deltaSec);
  const learned = (keptM, seenM) => (keptM === undefined ? seenM : seenM > keptM ? Math.min(seenM, keptM + growM) : Math.max(seenM, keptM - settleM));
  drawn.upperArmM = learned(drawn.upperArmM, seenUpperM);
  drawn.lowerArmM = learned(drawn.lowerArmM, seenLowerM);
  if (!(drawn.upperArmM > LEAST_ARM_PART_M && drawn.lowerArmM > LEAST_ARM_PART_M)) return player;
  const share = drawn.toolShare;
  const toolPositionM = drawn.lastToolM;
  // The wrist sits behind the phone's middle by the hand's own length, along the forearm.
  const handLengthM = lengthOf(vectorOf(wristM, handM));
  const forearmWay = scaled(vectorOf(elbowM, wristM), 1 / (seenLowerM || 1));
  const solved = armTo(shoulderM, elbowM, added(toolPositionM, scaled(forearmWay, -handLengthM)), drawn.upperArmM, drawn.lowerArmM);
  const solvedForearmWay = scaled(vectorOf(solved.elbowM, solved.wristM), 1 / (drawn.lowerArmM || 1));
  const solvedHandM = added(solved.wristM, scaled(solvedForearmWay, handLengthM));
  const mix = (from, to) => added(from, scaled(vectorOf(from, to), share));
  const movedM = [...positionsM];
  setJointAt(movedM, elbowIndex, mix(elbowM, solved.elbowM));
  setJointAt(movedM, wristIndex, mix(wristM, solved.wristM));
  setJointAt(movedM, handIndex, mix(handM, solvedHandM));
  const speed = isSeen && tool.velocity_m_per_sec ? tool.velocity_m_per_sec : hand.velocity_m_per_sec;
  return { ...player, body: { ...player.body, positions_m: movedM }, [handKey]: { ...hand, position_m: mix(hand.position_m, solvedHandM), velocity_m_per_sec: speed } };
}

/** A body's upper arm, lower arm and hand bones on handSide, or null when it has none. */
function armBonesOf(object, handSide) {
  const found = {};
  object.traverse((part) => {
    if (part.isBone && !found[part.name]) found[part.name] = part;
  });
  const bones = ["upper_arm", "lower_arm", "hand"].map((name) => found[`${handSide}_${name}`]);
  return bones.every(Boolean) ? bones : null;
}
/** How long a sword freed from the other's blade takes to spring back to the hand. */
const SPRING_BACK_DURATION_SEC = 0.12;
/** A staggered fighter's sword droops, about the body's sideways axis, and sinks; how fast it droops and rises. */
const DROOP_ANGLE_RAD = 1.1;
const DROOP_AXIS = new THREE.Vector3(1, 0, 0);
const DROOP_DROP_M = 0.12;
const DROOP_RATE_PER_SEC = 8;
/** The stars over a staggered fighter's head: how many, how wide their ring, how high over the neck, how fast. */
const STAR_COUNT = 5;
const STAR_RING_M = 0.2;
const STARS_OVER_NECK_M = 0.42;
const STARS_TURN_RAD_PER_SEC = 4;
const STAR_GEOMETRY = new THREE.OctahedronGeometry(0.035);
const STAR_MATERIAL = new THREE.MeshBasicMaterial({ color: "#ffd75a" });
/** The camera never comes nearer this to its own fighter's head: no running into the hair. */
const CAMERA_HEAD_CLEARANCE_M = 0.6;
/** Where the middle of a fighter's big head is, over its head bone. */
const CAMERA_HEAD_CENTRE_OVER_BONE_M = 0.15;
/** What hides a sword from the camera: this fighter's big head (hair included) and its body below it, as balls. */
const CAMERA_HEAD_SIGHT_RADIUS_M = 0.27;
const CAMERA_BODY_UNDER_HEAD_M = 0.42;
const CAMERA_BODY_SIGHT_RADIUS_M = 0.2;
/** Where along each blade the camera keeps sight of it: the grip's end, the middle and the tip. */
const SWORD_SIGHT_ALONG_M = [0, 0.5, 1];
/** The camera's moves to clear the view, out to the side and up, metres, least first; and how fast it takes one. */
const CLEAR_VIEW_TRIES = [[0, 0], [0.25, 0], [0, 0.2], [0.25, 0.2], [0.5, 0], [0.5, 0.25], [-0.35, 0.15], [0.8, 0.2], [0.5, 0.5], [0.9, 0.45], [-0.7, 0.4], [1.2, 0.6]];
const CAMERA_CLEAR_RATE_PER_SEC = 4;
const nearBodyM = new THREE.Vector3();
const trialPlace = new THREE.Vector3();
const sightWay = new THREE.Vector3();
const sightTo = new THREE.Vector3();
/** How near the line of sight from fromM to toM comes to ballM, metres; a ball past the point hides nothing. */
function sightGapM(fromM, toM, ballM) {
  sightWay.subVectors(toM, fromM);
  const lengthSquaredNumber = sightWay.lengthSq() || 1;
  const shareNumber = Math.max(0, Math.min(1, sightTo.subVectors(ballM, fromM).dot(sightWay) / lengthSquaredNumber));
  if (shareNumber >= 1) return Infinity;
  return sightTo.copy(fromM).addScaledVector(sightWay, shareNumber).distanceTo(ballM);
}
const swordPlace = new THREE.Vector3();
const swordTurn = new THREE.Quaternion();
const droopTurn = new THREE.Quaternion();
const nearHeadM = new THREE.Vector3();
const awayFromHead = new THREE.Vector3();
export const CAMERA_PLACE = { behindM: 0.7, sideM: 0.95, upM: 1.4, lookUpM: 0.8, lookShare: 0.45, fieldDeg: 60 };
/** How far the camera swings for a cut from one side, for a clash or a hit, and pushes in on a wind-up, metres. */
const CAMERA_CUT_SIDE_M = 0.45;
const CAMERA_CLASH_SIDE_M = 0.9;
const CAMERA_WINDUP_PUSH_M = 0.22;
/** How quickly the camera follows where it wants to be, per second, and how long a clash's swing lasts. */
const CAMERA_FOLLOW_RATE_PER_SEC = 5;
const CAMERA_CLASH_DURATION_SEC = 0.7;
/** How far the camera punches in on a hit, at its strongest, metres. */
const PUNCH_DISTANCE_M = 0.2;
/** Which side each cut comes from, as the camera sees it from behind the near fighter: 1 its left, -1 its right. */
const CUT_SIDES = { from_right: 1, from_left: -1, overhead: 0, thrust: 0 };
/** How many frames a blade's trail keeps, and how fast its tip must go to show one, metres a second. */
const TRAIL_FRAME_COUNT = 10;
const TRAIL_SPEED_M_PER_SEC = 2.2;
/** How fast a fighter drawn behind where the rules have it catches up, metres a second. */
const CATCH_UP_SPEED_M_PER_SEC = 2.6;
/** The effects the fight plays from the effects piece's library; its clashes and cuts are its own (look/clash.js). */
const EFFECT_NAMES = ["hit_light", "dust_puff"];
/** A landed cut stops the world for a moment and kicks the camera, longer and harder the fuller the cut. */
const HIT_FREEZE_SEC = { least: 0.035, most: 0.11 };
const HIT_SHAKE_M = { least: 0.025, most: 0.09 };
const SHAKE_FADE_RATE_PER_SEC = 9;
/** A perfect parry slows the world to this share, for this long. */
const PERFECT_SLOW_PCT = 25;
const PERFECT_SLOW_DURATION_SEC = 0.7;
/** The screen as a window: the camera follows the player's head, this many metres for each metre it moves, at most
 * so far, at this rate; and where the head rests is learned again slowly. */
const HEAD_GAIN_NUMBER = 1.3;
const HEAD_FARTHEST_M = 0.45;
const HEAD_FOLLOW_RATE_PER_SEC = 12;
const HEAD_REST_RATE_PER_SEC = 0.4;
/** Zoom with the fight: the camera comes in this far while blades meet, and goes back this far for each metre the
 * fighters stand apart beyond reach, at most so far. */
const CAMERA_CLASH_PULL_M = 0.35;
const CAMERA_APART_BACK_PER_M = 0.9;
const CAMERA_APART_BACK_MOST_M = 1.2;

/** A blade's trail: a ribbon from the blade's last few frames, bright at the edge, fading behind. */
function createTrail(scene, color) {
  const positions = new Float32Array(TRAIL_FRAME_COUNT * 2 * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const indexes = [];
  for (let frameIndex = 0; frameIndex < TRAIL_FRAME_COUNT - 1; frameIndex += 1) {
    const [baseIndex, tipIndex, nextBaseIndex, nextTipIndex] = [frameIndex * 2, frameIndex * 2 + 1, frameIndex * 2 + 2, frameIndex * 2 + 3];
    indexes.push(baseIndex, tipIndex, nextTipIndex, baseIndex, nextTipIndex, nextBaseIndex);
  }
  geometry.setIndex(indexes);
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.userData.canCastShadow = false;
  scene.add(mesh);
  const frames = [];
  return {
    /** The blade's base and tip this frame, in the world, and how fast the tip goes. */
    add(baseM, tipM, speedMPerSec) {
      frames.unshift([baseM.clone(), tipM.clone()]);
      if (frames.length > TRAIL_FRAME_COUNT) frames.pop();
      const strengthNumber = Math.min(1, Math.max(0, (speedMPerSec - TRAIL_SPEED_M_PER_SEC) / 4));
      material.opacity += (strengthNumber * 0.75 - material.opacity) * (strengthNumber > material.opacity ? 0.6 : 0.2);
      mesh.visible = material.opacity > 0.02;
      for (let frameIndex = 0; frameIndex < TRAIL_FRAME_COUNT; frameIndex += 1) {
        const [frameBaseM, frameTipM] = frames[Math.min(frameIndex, frames.length - 1)];
        // Older frames keep only the outer part of the blade, so the trail tapers to the tip.
        const keepShareNumber = 0.35 + 0.6 * (frameIndex / (TRAIL_FRAME_COUNT - 1));
        const innerM = frameBaseM.clone().lerp(frameTipM, keepShareNumber);
        positions.set([innerM.x, innerM.y, innerM.z, frameTipM.x, frameTipM.y, frameTipM.z], frameIndex * 6);
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}

/**
 * Starts a fight in mount. players() answers zaismaMotion.players() as it is now (an empty list outside Zaisma);
 * without a player the mouse or a finger holds the near sword (pointer, from pointer.js). rival is one of RIVALS for
 * a fight on the ladder; online is { room, authorityKind } for a fight between two rooms instead: room a room the
 * game joined, authorityKind "server" with the game's game server and "host" with no server code.
 *
 * controls (controls.js) is where the near fighter's footwork, dodges and heavy button come from; null holds the
 * fighter where the rules put it.
 *
 * onChange(state) is told whenever the health, the rounds or who holds a sword changes; onEvent(event) every event
 * the rules answer.
 *
 * versus is { controls, seat, isWaiting, isLeadWaiting } for a fight between two players at one screen, controls from
 * createGuestControls, seat the guest's on the couch, and isWaiting() and isLeadWaiting() whether the guest's view or the
 * near player's has its card up: the far fighter is the guest's, its sword on their controller's look stick, and either
 * fighter holds a guard while its player waits (their controller gone, or back and not yet pressed). views(widthPx, heightPx) is called once a frame and answers
 * where each fighter's view sits on the screen, [{ fighterIndex, leftPx, topPx, widthPx, heightPx }], or null for the
 * near fighter's alone: with two, each fighter is seen over their own shoulder, and the near player's mouse sword
 * points within their own view.
 *
 * sound (sound.js) plays the fight, heard over the near fighter's shoulder; null leaves it silent.
 *
 * With isManual a frame runs only when advance(deltaSec) is called: a test's own clock. While
 * isPaused the fighters stand at their marks and the rules wait (setPaused changes it): for a title screen. With isBehind
 * its picture is drawn under what the page shows already, so the next fight readies while the last plays on, until
 * bringForward().
 *
 * Answers { currentFight, state, advance, setRival, camera, lighting, stop, whenSmooth, bringForward }.
 */
export async function startFight({ mount, players, pointer, controls = null, rival = null, versus = null, views = null, online = null, sound = null, isManual = false, isPaused = false, isBehind = false, onChange = () => {}, onEvent = () => {}, random = Math.random }) {
  listenForAway();
  const net = online ? createNet(online.room, { authorityKind: online.authorityKind ?? "server", ticksPerSec: 30 }) : null;
  const motion = net ? net.use(motionKind(fightMotion)) : null;
  const words = net ? net.use(eventsKind({ eventNames: EVENT_NAMES })) : null;
  const toldFight = net ? createToldFight() : null;
  const judge = net && net.authorityKind === "host" ? createFightJudge({ record: motion, read: fightMotion.read }) : null;
  let heardEvents = [];
  let toldMs = -Infinity;
  if (words) {
    words.on(FIGHT_EVENT_NAME, (payload, fromPlayerId) => {
      // Only whoever is the word says where the fight stands: the game server (null), or the host.
      if (fromPlayerId !== net.authorityPlayerId) return;
      const told = readTold(payload);
      if (!told) return;
      toldFight.take(told);
      heardEvents.push(...told.events);
    });
    // With no server code, the host's game is the judge, and hears what each player wants.
    words.on(INTENT_EVENT_NAME, (payload, fromPlayerId) => {
      const intent = readIntent(payload);
      if (judge && net.isAuthority && intent && fromPlayerId !== null) judge.want(fromPlayerId, intent);
    });
  }
  let sentIntentMs = -Infinity;
  let wasCharging = false;
  let wasLunging = false;
  let rivalMind = rival ? createRival(rival, { random }) : null;
  let fight = toldFight ? toldFight.fight : createFight(FIGHT_SETTINGS, { damagePcts: [100, rival?.damagePct ?? 100], healthPcts: [FIGHT_SETTINGS.healthPct, rival?.healthPct ?? FIGHT_SETTINGS.healthPct] });
  const settings = fight.settings;
  const feel = createFeel(fightMotion);

  const canvas = document.createElement("canvas");
  const CANVAS_STYLE = "display:block;width:100%;height:100%;touch-action:none";
  canvas.style.cssText = isBehind ? `${CANVAS_STYLE};position:absolute;inset:0;z-index:-1` : CANVAS_STYLE;
  mount.append(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA_PLACE.fieldDeg, 1, 0.05, 200);
  const lighting = await createLighting({ canvas, scene });
  lighting.settings.set(ARENA_LIGHTING);
  const arena = buildArena({ scene, lighting });
  lighting.giveShadows(arena.level);
  const effects = createEffects({ scene, lighting, settings: { look: "glowing" } });
  await effects.load(EFFECT_NAMES);
  for (const effectFile of CLASH_EFFECTS) effects.add(effectFile);

  const lookNames = net || versus ? ["hero", "rival_friend"] : ["hero", rival.lookName];
  /** The near player's sword on a controller, and the guest's in a fight at one screen. */
  const leadStick = controls ? createStickSword(controls.input) : null;
  const guestStick = versus ? createStickSword(versus.controls.input) : null;
  /** The far fighter's own camera, for split screen. */
  const farCamera = new THREE.PerspectiveCamera(CAMERA_PLACE.fieldDeg, 1, 0.05, 200);
  const cameras = [camera, farCamera];
  async function dressedFighter(lookName, fighterIndex) {
    const { body, sword } = await createFighterLook(lookName, { bladeStartM: settings.bladeStartM });
    body.object.add(sword);
    // Where the hand's sword is while the real one is stopped on the other's: a faint outline of it.
    const ghostSword = sword.clone();
    ghostSword.traverse((part) => {
      if (part.isMesh) part.material = GHOST_MATERIAL;
      part.castShadow = false;
    });
    ghostSword.scale.set(GHOST_THIN_SHARE_NUMBER, 1, GHOST_THIN_SHARE_NUMBER);
    ghostSword.visible = false;
    body.object.add(ghostSword);
    // Stars over the head of a staggered fighter.
    const stars = new THREE.Group();
    for (let starIndex = 0; starIndex < STAR_COUNT; starIndex += 1) {
      const star = new THREE.Mesh(STAR_GEOMETRY, STAR_MATERIAL);
      const angleRad = (starIndex / STAR_COUNT) * Math.PI * 2;
      star.position.set(Math.cos(angleRad) * STAR_RING_M, 0, Math.sin(angleRad) * STAR_RING_M);
      stars.add(star);
    }
    stars.visible = false;
    body.object.add(stars);
    // The sword knocked out of the hand, flying and lying on the ground until it's back.
    const flyingSword = sword.clone();
    flyingSword.visible = false;
    scene.add(flyingSword);
    body.object.rotation.y = facingYawRad(fighterIndex);
    scene.add(body.object);
    lighting.giveContactShadow(body.object);
    return { body, sword, ghostSword, stars, flyingSword };
  }
  const fighters = await Promise.all(lookNames.map(async (lookName, fighterIndex) => {
    const { body, sword, ghostSword, stars, flyingSword } = await dressedFighter(lookName, fighterIndex);
    return {
      body,
      sword,
      ghostSword,
      stars,
      flyingSword,
      trail: createTrail(scene, fighterIndex === 0 ? "#9cc4ff" : "#ffb38a"),
      fitter: await createCharacterFitter({ measures: body.gaitMeasures }),
      mover: createMover({ measures: body.gaitMeasures }),
      isPlayed: false,
      goneForSec: Infinity,
      lastPlayer: null,
      handSide: "right",
      seatIndex: null,
      sourceName: null,
      trustStatus: "trusted",
      joints: null,
      /** Turns the edge into each cut for a sword with no phone's turn behind it (stance.js). */
      leadEdge: createEdgeLeader(),
      /** Where it's drawn: where the rules have it, but slowed with the world after a hit. */
      shownPlaceM: settings.markDistanceM / 2,
    };
  }));
  let myFighterIndex = net ? -1 : 0;
  let isStopped = false;
  let lastTold = "";
  /** The camera's swing and push as they are, and how long a clash's swing still lasts. */
  const cameraNow = { sideM: CAMERA_PLACE.sideM, pushM: 0, clashForSec: 0, clashSide: 1, shakeM: 0, headM: [0, 0], headRestM: null, clearM: [0, 0], apartBackM: 0 };
  /** The far fighter's camera's own swing and push; a clash's swing and a hit's kick are cameraNow's, mirrored. */
  const farCameraNow = { sideM: CAMERA_PLACE.sideM, pushM: 0, headM: [0, 0], headRestM: null, clearM: [0, 0], apartBackM: 0 };
  /** The world stopped after a landed cut, and slowed after a perfect parry. */
  let freezeForSec = 0;
  let perfectSlowForSec = 0;
  /** How tall the near fighter's neck stands at rest: a crouch is measured from it. */
  let restNeckM = null;
  let widthPx = 0, heightPx = 0;
  const baseM = new THREE.Vector3();
  const tipM = new THREE.Vector3();
  const lastTipsM = fighters.map(() => null);
  const fightSound = sound?.createFightSound() ?? null;
  if (!isBehind) sound?.listenFrom(camera);

  const state = () => ({
    phaseName: fight.phaseName,
    roundNumber: fight.roundNumber,
    winnerFighterIndex: fight.winnerFighterIndex,
    isOnline: net !== null,
    myFighterIndex,
    rivalTitle: rival?.title ?? null,
    fighters: fight.fighters.map((fighter, fighterIndex) => ({ healthPct: fighter.healthPct, roundWinCount: fighter.roundWinCount, isStaggered: fighter.staggeredForSec > 0, isPlayed: fighters[fighterIndex].isPlayed, trustStatus: fighters[fighterIndex].trustStatus, placeM: fighter.placeM, sideM: fighter.sideM ?? 0, chargePct: Math.min(100, ((fighter.chargedForSec ?? 0) / settings.heavyChargeDurationSec) * 100) })),
    healthPcts: fight.healthPcts ?? [settings.healthPct, settings.healthPct],
    roundsToWinCount: settings.roundsToWinCount,
  });

  /** The near fighter's own player this frame: a phone and the camera when there are, else the mouse. */
  function myPlayer(drawn, deltaSec) {
    // The player's phone left its page: their fighter holds a guard until it's back (online too, where the other player fights on).
    if (drawn.seatIndex !== null && drawn.seatIndex !== undefined && awayPhoneSeatIndexes.has(drawn.seatIndex)) {
      drawn.isPlayed = true;
      drawn.isTracked = false;
      return stancePlayer(STANCES.guard_mid);
    }
    const real = players()[0] ?? null;
    drawn.goneForSec = real ? 0 : drawn.goneForSec + deltaSec;
    drawn.seatIndex = real ? real.seat_index ?? null : drawn.seatIndex;
    const isPlayed = real !== null || drawn.goneForSec < PLAYER_GONE_AFTER_SEC;
    const handStance = leadStick && controls.input.deviceKind === "gamepad" ? leadStick.stance(deltaSec) : pointer.stance(deltaSec);
    const player = real ?? (isPlayed && drawn.lastPlayer ? drawn.lastPlayer : stancePlayer(drawn.leadEdge(handStance, deltaSec)));
    if (real) drawn.lastPlayer = real;
    drawn.isPlayed = isPlayed;
    drawn.isTracked = player === real || player === drawn.lastPlayer;
    return player;
  }

  /** The bodies and blades the rules judged last frame, on the line: for a test to measure. */
  let lastShapes = { bodies: [], blades: [] };

  /**
   * What the rival can see: where the player's blade threatens, from its side, where the player stands and leans,
   * whether it swings, and how the round stands.
   */
  function rivalSight(bodies, blades) {
    const rivalFighter = fight.fighters[1];
    const joints = fighters[1].joints;
    let threatName = "mid";
    if (blades[0] && joints) {
      const [leftM, upM] = offLine(1, rivalFighter.placeM, blades[0].toM);
      if (upM > joints.neck.positionM[1] + 0.04) threatName = "high";
      else if (upM < joints.hips.positionM[1] - 0.02) threatName = "low";
      else if (-leftM > 0.07) threatName = "right";
      else if (-leftM < -0.07) threatName = "left";
    }
    // Where the player's chest is from straight ahead and from standing tall, in the stances' metres (stance.js
    // stands a body with its hips 0.91 up; the fitted characters are smaller).
    let aimM = [0, 0];
    const neck = bodies[0]?.find((part) => part.partName === "trunk")?.toM;
    if (neck && joints) {
      const scaleNumber = joints.hips.positionM[1] / 0.91 || 1;
      restNeckM = restNeckM === null ? neck[1] : Math.max(neck[1], restNeckM - 0.002);
      aimM = [-offLine(1, rivalFighter.placeM, neck, rivalFighter.sideM)[0] / scaleNumber, (restNeckM - neck[1]) / scaleNumber];
    }
    const isOver = fight.phaseName === "round_over" || fight.phaseName === "match_over";
    return { phaseName: fight.phaseName, threatName, playerPlaceM: fight.fighters[0].placeM, aimM, isPlayerSwinging: fight.fighters[0].tipSpeedMPerSec >= settings.hitSpeedMPerSec, isWinner: isOver && fight.winnerFighterIndex === 1, isLoser: isOver && fight.winnerFighterIndex === 0 };
  }

  /** Online, with no server code: the host's game judges from its own record and tells the room. */
  function runJudge() {
    const isSeatChanged = judge.seat(online.room.players.map((player) => player.id));
    const happened = judge.run();
    const nowMs = online.room.serverTimeMs();
    const isWaiting = judge.playerIds.includes(null);
    if (!isSeatChanged && happened.length === 0 && (isWaiting || nowMs - toldMs < TOLD_GAP_MS)) return;
    toldMs = nowMs;
    const told = judge.told(happened);
    toldFight.take(told);
    heardEvents.push(...happened);
    words.send(FIGHT_EVENT_NAME, told, happened.length > 0 || isSeatChanged ? undefined : { delivery: "latest_only" });
  }

  /** Online: a fighter's fit this frame. This game's own from its player, sent; the other's as it arrived. */
  function onlineFit(drawn, fighterIndex, fitOptions, intent) {
    const playerId = toldFight.playerIds[fighterIndex];
    const isMine = fighterIndex === myFighterIndex;
    const bytes = !isMine && playerId !== null ? motion.drawn(playerId) : null;
    const sourceName = isMine ? "mine" : bytes ? playerId : null;
    if (sourceName !== drawn.sourceName) drawn.fitter.reset();
    drawn.sourceName = sourceName;
    drawn.trustStatus = playerId !== null ? motion.status(playerId).trustStatus : "trusted";
    if (!isMine) {
      drawn.isPlayed = playerId !== null;
      drawn.seatIndex = null;
      return bytes ? drawn.fitter.unpack(bytes) : drawn.fitter.fit(stancePlayer(STANCES.guard_mid), fitOptions);
    }
    const player = toolHandPlayer(drawn, steadyHandPlayer(drawn, steadyArms(drawn, myPlayer(drawn, fitOptions.deltaSec), fitOptions.deltaSec), fitOptions.deltaSec), fitOptions.deltaSec);
    const fit = drawn.fitter.fit(player, { ...fitOptions, holdingHandSides: [drawn.handSide] });
    motion.send(drawn.fitter.pack());
    // What this player wants goes to the word on the fight: a few times a second, and at once when the heavy button changes.
    const nowMs = online.room.serverTimeMs();
    const told = { wantedPlaceM: intent.wantedPlaceM, isCharging: intent.isCharging, sideM: intent.sideM, isLunging: intent.isLunging === true };
    // A lunge starting or ending goes at once too: it's over in a moment.
    const isButtonChanged = intent.isCharging !== wasCharging || told.isLunging !== wasLunging;
    if (nowMs - sentIntentMs >= INTENT_GAP_MS || isButtonChanged) {
      sentIntentMs = nowMs;
      wasCharging = intent.isCharging;
      wasLunging = told.isLunging;
      if (judge && net.isAuthority) judge.want(net.myPlayerId, told);
      else words.send(INTENT_EVENT_NAME, told, isButtonChanged ? undefined : { delivery: "latest_only" });
    }
    return fit;
  }

  /** Where a camera-seen player's head is, across (to their right) and up, in metres; null without one. */
  function headOf(player) {
    const positionsM = player?.body?.positions_m;
    const confidences = player?.body?.confidences_pct;
    if (!Array.isArray(positionsM) || positionsM.length < 9) return null;
    if (Array.isArray(confidences) && (confidences[2] ?? 0) < 40) return null;
    return [positionsM[6], positionsM[7]];
  }

  /** The canvas's size, kept with the screen's. */
  function fitSize() {
    const nextWidthPx = mount.clientWidth, nextHeightPx = mount.clientHeight;
    if (nextWidthPx > 0 && nextHeightPx > 0 && (nextWidthPx !== widthPx || nextHeightPx !== heightPx)) {
      widthPx = nextWidthPx;
      heightPx = nextHeightPx;
      lighting.setSize(widthPx, heightPx);
    }
  }
  /** Gives a camera the shape of the view it draws. */
  function fitCamera(viewCamera, aspectNumber) {
    if (!(aspectNumber > 0) || viewCamera.aspect === aspectNumber) return;
    viewCamera.aspect = aspectNumber;
    viewCamera.updateProjectionMatrix();
  }

  /**
   * Puts camera over the shoulder of fighter nearIndex, with its own swing and push in cameraState; the clash's swing
   * and a hit's kick are cameraNow's, mirrored for the far fighter's camera.
   */
  function placeCamera(feelNow, deltaSec, camera = cameras[0], nearIndex = myFighterIndex === 1 ? 1 : 0, cameraState = cameraNow) {
    const isFarCamera = cameraState !== cameraNow;
    const seenClashSideNumber = isFarCamera ? -cameraNow.clashSide : cameraNow.clashSide;
    const nearObject = fighters[nearIndex].body.object;
    const nearX = nearObject.position.x;
    const nearZ = nearObject.position.z;
    const farX = fighters[1 - nearIndex].body.object.position.x;
    const farZ = fighters[1 - nearIndex].body.object.position.z;
    // The line from the other fighter to this one, as the sidesteps turn it: the camera rides it like a boxer's shoulder
    // circling the opponent, behind and to the right of this fighter, so a step aside never puts the fighter in the way.
    const apartM = Math.hypot(nearX - farX, nearZ - farZ) || 1;
    const behind = [(nearX - farX) / apartM, (nearZ - farZ) / apartM];
    const right = [behind[1], -behind[0]];
    const followNumber = Math.min(1, CAMERA_FOLLOW_RATE_PER_SEC * deltaSec);
    // A cut from one side swings the camera to the other, so the blade comes across the picture; a clash swings it
    // round toward the side for a moment; the near fighter's lean pulls it along.
    const cutSide = rivalMind && rivalMind.attackName && !isFarCamera ? CUT_SIDES[rivalMind.attackName] : 0;
    const clashShareNumber = cameraNow.clashForSec / CAMERA_CLASH_DURATION_SEC;
    const wantedSideM = CAMERA_PLACE.sideM + cutSide * CAMERA_CUT_SIDE_M + seenClashSideNumber * CAMERA_CLASH_SIDE_M * Math.sin(Math.PI * Math.min(1, clashShareNumber * 1.2));
    const wantedPushM = (rivalMind?.windupShare != null && !isFarCamera ? CAMERA_WINDUP_PUSH_M * rivalMind.windupShare : 0) + CAMERA_CLASH_PULL_M * Math.sin(Math.PI * Math.min(1, clashShareNumber));
    // Apart beyond reach, the camera goes back to keep both in the picture; in reach, it comes in again.
    const wantedApartBackM = Math.min(CAMERA_APART_BACK_MOST_M, Math.max(0, apartM - settings.engageDistanceM - 0.15) * CAMERA_APART_BACK_PER_M);
    cameraState.apartBackM += (wantedApartBackM - cameraState.apartBackM) * followNumber;
    // The screen as a window into the courtyard: the camera moves as the player's head does, looking at the same place.
    const headNow = isFarCamera ? null : headOf(players()[0] ?? null);
    if (headNow && myFighterIndex !== -1) {
      cameraState.headRestM ??= headNow;
      const restShareNumber = Math.min(1, HEAD_REST_RATE_PER_SEC * deltaSec);
      cameraState.headRestM = cameraState.headRestM.map((restM, axisIndex) => restM + (headNow[axisIndex] - restM) * restShareNumber);
    }
    const wantedHeadM = headNow && cameraState.headRestM ? headNow.map((headM, axisIndex) => Math.max(-HEAD_FARTHEST_M, Math.min(HEAD_FARTHEST_M, (headM - cameraState.headRestM[axisIndex]) * HEAD_GAIN_NUMBER))) : [0, 0];
    const headShareNumber = Math.min(1, HEAD_FOLLOW_RATE_PER_SEC * deltaSec);
    cameraState.headM = cameraState.headM.map((headM, axisIndex) => headM + (wantedHeadM[axisIndex] - headM) * headShareNumber);
    // A landed cut's kick.
    const shakeM = [0, 1, 2].map(() => (Math.random() * 2 - 1) * cameraNow.shakeM);
    cameraState.sideM += (wantedSideM - cameraState.sideM) * followNumber;
    cameraState.pushM += (wantedPushM - cameraState.pushM) * followNumber;
    // A tall, narrow screen steps back so both fighters and a raised blade stay in the picture.
    const backM = CAMERA_PLACE.behindM + Math.max(0, 1 - camera.aspect) * 1.1 + cameraState.apartBackM - cameraState.pushM - PUNCH_DISTANCE_M * feelNow.punchShare ** 2;
    if (camera.fov !== CAMERA_PLACE.fieldDeg) {
      camera.fov = CAMERA_PLACE.fieldDeg;
      camera.updateProjectionMatrix();
    }
    const sideM = cameraState.sideM + cameraState.headM[0];
    const upM = CAMERA_PLACE.upM + cameraState.apartBackM * 0.2 - clashShareNumber * 0.15 + cameraState.headM[1];
    const placeAt = (place, extraSideM, extraUpM) => place.set(nearX + behind[0] * backM + right[0] * (sideM + extraSideM), upM + extraUpM, nearZ + behind[1] * backM + right[1] * (sideM + extraSideM));
    // The head as drawn (its walk included), not as the fit has it.
    const nearDrawn = fighters[nearIndex];
    if (nearDrawn.headBone === undefined || nearDrawn.headBone?.parent === null) {
      nearDrawn.headBone = null;
      nearObject.traverse((part) => {
        if (part.isBone && part.name === "head" && !nearDrawn.headBone) nearDrawn.headBone = part;
      });
    }
    // Both swords in clear view: when this fighter's own head or body would hide a blade (or the other's head), the
    // camera swings out round it and rises, by the least that clears them all, and comes back once they're clear.
    let wantedClearM = [0, 0];
    if (nearDrawn.headBone) {
      nearDrawn.headBone.getWorldPosition(nearHeadM);
      nearHeadM.y += CAMERA_HEAD_CENTRE_OVER_BONE_M;
      nearBodyM.copy(nearHeadM).setY(nearHeadM.y - CAMERA_BODY_UNDER_HEAD_M);
      const sightPoints = [];
      fighters.forEach((drawn, fighterIndex) => {
        if (drawn.sword.visible) for (const alongM of SWORD_SIGHT_ALONG_M) sightPoints.push(drawn.sword.localToWorld(new THREE.Vector3(0, settings.bladeStartM + settings.bladeLengthM * alongM, 0)));
        if (fighterIndex !== nearIndex && drawn.headBone !== undefined && drawn.headBone) sightPoints.push(drawn.headBone.getWorldPosition(new THREE.Vector3()));
      });
      const isHidden = (place) => sightPoints.some((pointM) => sightGapM(place, pointM, nearHeadM) < CAMERA_HEAD_SIGHT_RADIUS_M || sightGapM(place, pointM, nearBodyM) < CAMERA_BODY_SIGHT_RADIUS_M);
      wantedClearM = CLEAR_VIEW_TRIES.find(([extraSideM, extraUpM]) => !isHidden(placeAt(trialPlace, extraSideM, extraUpM))) ?? CLEAR_VIEW_TRIES[CLEAR_VIEW_TRIES.length - 1];
    }
    const clearShareNumber = Math.min(1, CAMERA_CLEAR_RATE_PER_SEC * deltaSec);
    cameraState.clearM = cameraState.clearM.map((clearM, axisIndex) => clearM + (wantedClearM[axisIndex] - clearM) * clearShareNumber);
    placeAt(camera.position, cameraState.clearM[0], cameraState.clearM[1]).add(trialPlace.set(...shakeM));
    // Never into its own fighter's head: a camera that would come nearer is pushed out from it.
    if (nearDrawn.headBone) {
      awayFromHead.subVectors(camera.position, nearHeadM);
      const headGapM = awayFromHead.length();
      if (headGapM < CAMERA_HEAD_CLEARANCE_M) camera.position.copy(nearHeadM).addScaledVector(headGapM > 1e-6 ? awayFromHead.normalize() : awayFromHead.set(-behind[0], 0, -behind[1]).negate(), CAMERA_HEAD_CLEARANCE_M);
    }
    camera.lookAt(farX + (nearX - farX) * CAMERA_PLACE.lookShare, CAMERA_PLACE.lookUpM, farZ + (nearZ - farZ) * CAMERA_PLACE.lookShare);
  }

  function runFrame(deltaSec) {
    const feelNow = feel.step(deltaSec);
    const intent = controls ? controls.read(deltaSec, players()[0] ?? null, fight.phaseName !== "fighting") : { wantedPlaceM: null, isCharging: false, sideM: 0, isLunging: false };
    const worldDeltaSec = freezeForSec > 0 ? 0 : perfectSlowForSec > 0 ? (deltaSec * PERFECT_SLOW_PCT) / 100 : feelNow.worldDeltaSec;
    freezeForSec = Math.max(0, freezeForSec - deltaSec);
    perfectSlowForSec = Math.max(0, perfectSlowForSec - deltaSec);
    if (net) {
      net.update();
      if (judge && net.isAuthority) runJudge();
      toldFight.step(worldDeltaSec);
      myFighterIndex = toldFight.playerIds.indexOf(net.myPlayerId);
    }
    const bodies = [];
    const blades = [];
    fighters.forEach((drawn, fighterIndex) => {
      const fighter = fight.fighters[fighterIndex];
      // A rival moves in the world's time (slowed after a hit); a player's own body follows them at once.
      const ownDeltaSec = (fighterIndex === 0 || versus) && !net ? deltaSec : worldDeltaSec;
      const walkPose = drawn.mover.update(worldDeltaSec, { speedMPerSec: Math.abs(fighter.walkSpeedMPerSec), isBackward: fighter.walkSpeedMPerSec < 0, isOnGround: true });
      // A player's own fighter goes where the footwork puts it, legs and all: the fit never moves it by the player's steps
      // in the room too, which footwork already reads (controls.js). Taking turns between the two, it jumped back and
      // forth with every step. A rival stands on its own legs while it doesn't step.
      const isOwnFighter = net ? fighterIndex === myFighterIndex : fighterIndex === 0;
      const fitOptions = { walkPose, walkSharePct: isOwnFighter || fighter.walkSpeedMPerSec !== 0 ? 100 : 0, holdingHandSides: [drawn.handSide], deltaSec: ownDeltaSec };
      let fit;
      if (net) fit = onlineFit(drawn, fighterIndex, fitOptions, intent);
      else if (fighterIndex === 0) {
        const player = versus?.isLeadWaiting() ? stancePlayer(STANCES.guard_mid) : toolHandPlayer(drawn, steadyHandPlayer(drawn, steadyArms(drawn, myPlayer(drawn, deltaSec), deltaSec), deltaSec), deltaSec);
        fit = drawn.fitter.fit(player, { ...fitOptions, holdingHandSides: [drawn.handSide] });
      } else if (versus) {
        drawn.isPlayed = true;
        drawn.seatIndex = null;
        fit = drawn.fitter.fit(versus.isWaiting() ? stancePlayer(STANCES.guard_mid) : stancePlayer(drawn.leadEdge(guestStick.stance(deltaSec), deltaSec)), fitOptions);
      } else {
        drawn.isPlayed = false;
        drawn.seatIndex = null;
        fit = drawn.fitter.fit(stancePlayer(drawn.leadEdge(rivalMind.update(worldDeltaSec, rivalSight(bodies, blades)), worldDeltaSec)), fitOptions);
      }
      drawn.body.update(ownDeltaSec);
      drawn.body.writePose(fit.pose);
      drawn.joints = poseJoints(fit.pose, drawn.body.gaitMeasures);
      const held = fit.held[drawn.handSide] ?? fit.held.right ?? fit.held.left;
      const isDisarmed = (fighter.disarmedForSec ?? 0) > 0;
      drawn.sword.visible = held !== null && !isDisarmed;
      const wasFlying = drawn.flight?.isLying === false;
      flySword(drawn, isDisarmed, worldDeltaSec);
      if (wasFlying && drawn.flight?.isLying) fightSound?.swordFell(drawn.flyingSword.position);
      drawn.ghostSword.visible = false;
      if (held && !isDisarmed) {
        // The sword is where the rules have it: on the other's blade while stopped there (with the hand's own sword
        // shown faintly), springing back to the hand once free; and drooping while staggered.
        const stoppedHeld = fighter.stoppedHeld ?? null;
        const shownHeld = stoppedHeld ?? held;
        swordPlace.fromArray(shownHeld.positionM);
        swordTurn.fromArray(shownHeld.rotation);
        if (stoppedHeld) {
          drawn.ghostSword.visible = drawn.isPlayed;
          drawn.ghostSword.position.fromArray(held.positionM);
          drawn.ghostSword.quaternion.fromArray(held.rotation);
          GHOST_MATERIAL.opacity = 0.12 + 0.06 * Math.sin(performance.now() / 70);
        } else if (drawn.wasStopped) {
          drawn.springForSec = SPRING_BACK_DURATION_SEC;
          drawn.springFrom = { position: drawn.sword.position.clone(), quaternion: drawn.sword.quaternion.clone() };
        }
        drawn.wasStopped = stoppedHeld !== null;
        drawn.springForSec = Math.max(0, (drawn.springForSec ?? 0) - ownDeltaSec);
        if (drawn.springForSec > 0 && drawn.springFrom) {
          const shareNumber = 1 - drawn.springForSec / SPRING_BACK_DURATION_SEC;
          swordPlace.lerpVectors(drawn.springFrom.position, swordPlace, shareNumber);
          swordTurn.slerpQuaternions(drawn.springFrom.quaternion, swordTurn, shareNumber);
        }
        drawn.droopShare = (drawn.droopShare ?? 0) + ((fighter.staggeredForSec > 0 ? 1 : 0) - (drawn.droopShare ?? 0)) * Math.min(1, DROOP_RATE_PER_SEC * ownDeltaSec);
        if (drawn.droopShare > 0.01) {
          swordTurn.premultiply(droopTurn.setFromAxisAngle(DROOP_AXIS, DROOP_ANGLE_RAD * drawn.droopShare));
          swordPlace.y -= DROOP_DROP_M * drawn.droopShare;
        }
        drawn.sword.position.copy(swordPlace);
        drawn.sword.quaternion.copy(swordTurn);
        // The hand stays on the sword: where it's shown away from the player's own hand, the arm reaches for it.
        heldPlace.fromArray(held.positionM);
        heldTurn.fromArray(held.rotation);
        reachSword(drawn, heldPlace, heldTurn, swordPlace, swordTurn);
      }
      steadyFreeArm(drawn);
      // Stars circling over a staggered fighter's head.
      drawn.stars.visible = fighter.staggeredForSec > 0 && drawn.joints !== null;
      if (drawn.stars.visible) {
        drawn.stars.position.fromArray(drawn.joints.neck.positionM);
        drawn.stars.position.y += STARS_OVER_NECK_M;
        drawn.stars.rotation.y += STARS_TURN_RAD_PER_SEC * deltaSec;
      }
      bodies.push(bodyParts(fighterIndex, fighter.placeM, drawn.joints, fighter.sideM));
      blades.push(held ? bladeOf(fighterIndex, fighter.placeM, held, settings, fighter.sideM) : null);
    });

    // Online what happened is what this game was told; against a rival the rules run here.
    lastShapes = { bodies, blades };
    if (!net) {
      fight.setIntent(0, intent);
      fight.setIntent(1, versus ? versus.controls.read(deltaSec, fight.phaseName !== "fighting") : { wantedPlaceM: rivalMind.wantedPlaceM, isCharging: rivalMind.isCharging });
    }
    const happened = net ? heardEvents : isPaused ? [] : fight.step(deltaSec, bodies, blades);
    heardEvents = [];
    // A cut of the rival's that met nothing: dodged, or stepped away from.
    if (rivalMind?.consumeWhiff() && fight.phaseName === "fighting") happened.push({ eventKind: "whiffed", fighterIndex: 1 });
    for (const event of happened) {
      rivalMind?.heard(event, 1);
      const placeM = event.positionM ? { x: event.positionM[0], y: event.positionM[1], z: event.positionM[2] } : null;
      fightSound?.happened(event, placeM);
      if (event.eventKind === "hit" && event.strikeKind !== "cut") {
        // A slap with the flat, or a flick with no swing behind it: a thud and a buzz, no cut.
        feel.clash({ seatIndexes: [fighters[event.byFighterIndex].seatIndex, fighters[event.fighterIndex].seatIndex].filter((seatIndex) => seatIndex !== null) });
        effects.play("hit_light", { positionM: placeM });
      } else if (event.eventKind === "hit") {
        // A cut lands harder the fuller it was: the world stops, the camera kicks, and a full one bursts.
        const fullShareNumber = (event.fullPct ?? 50) / 100;
        feel.hit({ hitterSeatIndex: fighters[event.byFighterIndex].seatIndex, hitSeatIndex: fighters[event.fighterIndex].seatIndex });
        const cutShareNumber = event.isHeavy ? 1 : fullShareNumber;
        effects.play("blade_cut", { positionM: placeM, scalePct: 85 + 50 * cutShareNumber });
        const cutLight = CLASH_LIGHTS.cut;
        lighting.lights.flash({ positionM: placeM, color: cutLight.color, strengthLux: cutLight.leastStrengthLux + (cutLight.mostStrengthLux - cutLight.leastStrengthLux) * cutShareNumber, rangeM: cutLight.rangeM, durationSec: cutLight.durationSec });
        freezeForSec = HIT_FREEZE_SEC.least + (HIT_FREEZE_SEC.most - HIT_FREEZE_SEC.least) * Math.max(fullShareNumber, event.isHeavy ? 1 : 0);
        cameraNow.shakeM = HIT_SHAKE_M.least + (HIT_SHAKE_M.most - HIT_SHAKE_M.least) * Math.max(fullShareNumber, event.isHeavy ? 1 : 0);
        Object.assign(cameraNow, { clashForSec: CAMERA_CLASH_DURATION_SEC * 0.6, clashSide: event.fighterIndex === 0 ? -1 : 1 });
      }
      if (event.eventKind === "clash") {
        feel.clash({ seatIndexes: fighters.map((drawn) => drawn.seatIndex).filter((seatIndex) => seatIndex !== null) });
        // Steel on steel: a glint and sparks, a bigger spray when a guard breaks or a sword flies; a perfect parry burns gold.
        const clashLight = event.isPerfect ? CLASH_LIGHTS.perfect : CLASH_LIGHTS.clash;
        effects.play(event.isPerfect ? "blade_clash_perfect" : "blade_clash", { positionM: placeM, scalePct: event.isGuardBroken || event.isDisarm ? 130 : 100 });
        lighting.lights.flash({ positionM: placeM, ...clashLight });
        if (event.blockedFighterIndex !== null && event.blockedFighterIndex !== undefined) cameraNow.shakeM = Math.max(cameraNow.shakeM, HIT_SHAKE_M.least);
        if (event.isDisarm) launchSword(fighters[event.parriedFighterIndex], fighters[1 - event.parriedFighterIndex].body.object.position);
        if (event.isPerfect) {
          // A perfect parry: time slows, the cutter reels, and the parrying blade burns gold while the opening lasts.
          perfectSlowForSec = PERFECT_SLOW_DURATION_SEC;
          fighters[1 - event.parriedFighterIndex].openingForSec = settings.perfectStaggerDurationSec;
        }
        Object.assign(cameraNow, { clashForSec: CAMERA_CLASH_DURATION_SEC, clashSide: placeM && placeM.z < 0 ? -1 : 1 });
      }
      onEvent(event);
    }

    // Where each fighter is drawn: where the rules have it, slowed with the world after a hit.
    fighters.forEach((drawn, fighterIndex) => {
      const fighter = fight.fighters[fighterIndex];
      const behindM = fighter.placeM - drawn.shownPlaceM;
      const catchM = worldDeltaSec < deltaSec ? Math.max(settings.walkSpeedMPerSec, settings.knockBackSpeedMPerSec) * worldDeltaSec : CATCH_UP_SPEED_M_PER_SEC * deltaSec;
      drawn.shownPlaceM += Math.sign(behindM) * Math.min(Math.abs(behindM), catchM);
      drawn.body.object.position.x = fighterIndex === 0 ? -drawn.shownPlaceM : drawn.shownPlaceM;
      drawn.body.object.position.z = fighterIndex === 0 ? fighter.sideM : -fighter.sideM;
      drawn.body.object.updateMatrixWorld(true);
      // The blade's trail, and the glint of a cut gathering.
      drawn.sword.localToWorld(baseM.set(0, settings.bladeStartM + 0.1, 0));
      drawn.sword.localToWorld(tipM.set(0, settings.bladeStartM + settings.bladeLengthM, 0));
      const speedMPerSec = lastTipsM[fighterIndex] && deltaSec > 0 ? tipM.distanceTo(lastTipsM[fighterIndex]) / deltaSec : 0;
      lastTipsM[fighterIndex] = tipM.clone();
      drawn.trail.add(baseM, tipM, drawn.sword.visible ? speedMPerSec : 0);
      if (!isPaused) fightSound?.fighter(fighterIndex, { tipM: drawn.sword.visible ? tipM : null, tipSpeedMPerSec: speedMPerSec, isPressed: Boolean(fighter.stoppedHeld), placeM: drawn.body.object.position }, deltaSec);
      const edge = drawn.sword.userData.edgeMaterial;
      const windupShareNumber = fighterIndex === 1 ? rivalMind?.windupShare ?? null : null;
      const chargeShareNumber = Math.min(1, (fighter.chargedForSec ?? 0) / settings.heavyChargeDurationSec);
      drawn.openingForSec = Math.max(0, (drawn.openingForSec ?? 0) - deltaSec);
      if (drawn.openingForSec > 0 && fight.fighters[1 - fighterIndex].staggeredForSec > 0) {
        edge.emissive.set("#ffc94a");
        edge.emissiveIntensity = 4 + Math.sin(performance.now() / 50) * 1.5;
      } else if (fighter.staggeredForSec > 0) {
        edge.emissive.set("#ff4a3a");
        edge.emissiveIntensity = 1.5;
      } else if (chargeShareNumber > 0) {
        // A heavy cut charging: it burns brighter, and pulses once it's ready.
        edge.emissive.set(fighterIndex === 0 ? "#8fc8ff" : "#ff6a2a");
        edge.emissiveIntensity = chargeShareNumber < 1 ? 1 + chargeShareNumber * 4 : 5 + Math.sin(performance.now() / 60) * 1.5;
      } else if (windupShareNumber !== null) {
        edge.emissive.set("#ffe2a0");
        edge.emissiveIntensity = 0.6 + windupShareNumber * 5 + Math.sin(windupShareNumber * 40) * 0.6;
      } else edge.emissiveIntensity *= 0.8;
    });

    fitSize();
    cameraNow.clashForSec = Math.max(0, cameraNow.clashForSec - deltaSec);
    cameraNow.shakeM *= Math.exp(-SHAKE_FADE_RATE_PER_SEC * deltaSec);
    const placed = views && widthPx > 0 ? views(widthPx, heightPx) : null;
    if (placed && placed.length > 1) {
      // Split screen: each fighter over their own shoulder, in their own part of the screen, sharing the arena's light.
      const shown = placed.map(({ fighterIndex, leftPx, topPx, widthPx: viewWidthPx, heightPx: viewHeightPx }) => {
        const viewCamera = cameras[fighterIndex];
        fitCamera(viewCamera, viewWidthPx / Math.max(1, viewHeightPx));
        placeCamera(feelNow, deltaSec, viewCamera, fighterIndex, fighterIndex === 0 ? cameraNow : farCameraNow);
        return { camera: viewCamera, leftPx, topPx, widthPx: viewWidthPx, heightPx: viewHeightPx };
      });
      const nearView = placed.find((view) => view.fighterIndex === 0);
      pointer.setArea?.(nearView ? { leftPx: nearView.leftPx, topPx: nearView.topPx, widthPx: nearView.widthPx, heightPx: nearView.heightPx } : null);
      effects.update(shown[0].camera);
      lighting.renderViews(shown);
    } else {
      pointer.setArea?.(null);
      fitCamera(camera, widthPx / Math.max(1, heightPx));
      placeCamera(feelNow, deltaSec);
      effects.update(camera);
      lighting.render(camera);
    }
    // A landed cut glows in from the screen's edges for a moment (index.html): the fight in the middle stays clear.
    mount.style.setProperty("--flash-opacity", String(0.55 * feelNow.flashShare));

    const told = JSON.stringify([fight.phaseName, fight.roundNumber, fight.winnerFighterIndex, fight.fighters.map((fighter) => [fighter.healthPct, fighter.roundWinCount, fighter.stoppedHeld !== null, fighter.staggeredForSec > 0, Math.round(Math.min(1, (fighter.chargedForSec ?? 0) / settings.heavyChargeDurationSec) * 4)]), fighters.map((drawn) => [drawn.isPlayed, drawn.trustStatus]), myFighterIndex]);
    if (told !== lastTold) {
      lastTold = told;
      onChange(state());
    }
  }

  let lastFrameMs = null;
  function frame(frameMs) {
    if (isStopped) return;
    requestAnimationFrame(frame);
    const deltaSec = lastFrameMs === null ? 1 / 60 : Math.min(0.1, (frameMs - lastFrameMs) / 1000);
    lastFrameMs = frameMs;
    runFrame(deltaSec);
  }
  if (!isManual) requestAnimationFrame(frame);

  return {
    camera,
    lighting,
    state,
    /** Runs one frame deltaSec later than the last: the manual clock's only way on. */
    advance: runFrame,
    /**
     * The next rival on the ladder, or the same one again: the rival is dressed anew and the fight starts from the
     * marks. Answers once the rival stands there.
     */
    async setRival(nextRival) {
      const drawn = fighters[1];
      scene.remove(drawn.flyingSword);
      const { body, sword, ghostSword, stars, flyingSword } = await dressedFighter(nextRival.lookName, 1);
      scene.remove(drawn.body.object);
      drawn.body.dispose();
      drawn.fitter.dispose();
      Object.assign(drawn, { body, sword, ghostSword, stars, flyingSword, flight: null, armBonesBySide: undefined, chestBone: undefined, fitter: await createCharacterFitter({ measures: body.gaitMeasures }), mover: createMover({ measures: body.gaitMeasures }), shownPlaceM: settings.markDistanceM / 2, joints: null });
      fighters[0].shownPlaceM = settings.markDistanceM / 2;
      controls?.restart();
      rival = nextRival;
      rivalMind = createRival(nextRival, { random });
      fight = createFight(FIGHT_SETTINGS, { damagePcts: [100, nextRival.damagePct ?? 100], healthPcts: [FIGHT_SETTINGS.healthPct, nextRival.healthPct ?? FIGHT_SETTINGS.healthPct] });
      lastTold = "";
    },
    /** Each fighter's body's measures (the skeleton's gait measures), near first: for a test that fits without a page. */
    get measures() {
      return fighters.map((drawn) => drawn.body.gaitMeasures);
    },
    /** The bodies and blades the rules judged last frame. */
    get lastShapes() {
      return lastShapes;
    },
    /** Stands the fighters at their marks with the rules waiting, or lets the fight go on. */
    setPaused(nextIsPaused) {
      isPaused = nextIsPaused;
    },
    /** What the rival is doing: "guard", "windup", "strike", "recover", "staggered" or "flinch"; null online. */
    get rivalActName() {
      return rivalMind?.actName ?? null;
    },
    /** The fight as it stands. */
    get currentFight() {
      return fight;
    },
    /** Settles once the frames come evenly: the moment a loading screen can lift. */
    whenSmooth: () => lighting.engine.whenSmooth(),
    /** Puts a fight readied behind (isBehind) in front, once what was over it has stopped. */
    bringForward() {
      sound?.listenFrom(camera);
      canvas.style.cssText = CANVAS_STYLE;
    },
    /** Stops drawing and takes the picture out of the page, for the next fight to take its place. */
    stop() {
      isStopped = true;
      for (const drawn of fighters) {
        drawn.fitter.dispose();
        drawn.body.dispose();
      }
      effects.dispose();
      canvas.remove();
      lighting.dispose();
    },
  };
}
