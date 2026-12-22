// Hands for the Zaisma skeleton: an arm that reaches for what its hand holds (a rifle's grip, a crate's side, a
// steering wheel), and a few hand shapes (open, fist, grip, point, wave) made with two bones a hand that a body
// adds after the standard's 19: the four fingers as one, and the thumb. No engine, no dependencies. MIT licensed.
//
//   import { reachArms, handShapeRotations } from "./pieces/@zaisma/skeleton/hands.js";
//
//   // both hands on a crate held in front of the chest:
//   const pose = reachArms(gaitPose, { left: { positionM: [0.2, 0.85, 0.35] }, right: { positionM: [-0.2, 0.85, 0.35] } });
//
// The body piece (@zaisma/body) does this for you: body.reachHands(...), body.setHandShape(...).

import { SkeletonError, invertRotation, multiplyRotations, rotatePoint } from "./index.js";
import { STANDARD_MEASURES, poseJoints } from "./gait.js";
import { mixRotations } from "./layers.js";
// A pose carries its hands' shapes: emotes come from here too.
export { emotePose, isEmoteOver, readEmote } from "./emotes.js";

const NO_ROTATION = Object.freeze([0, 0, 0, 1]);
const SIDES = [
  { side: "left", sideX: 1 },
  { side: "right", sideX: -1 },
];

/** The bones a hand that has shapes adds, after the standard's 19 and in this order: each side's four fingers as one, and its thumb. */
export const HAND_BONE_NAMES = Object.freeze(["left_fingers", "left_thumb", "right_fingers", "right_thumb"]);

/**
 * The hand shapes: how far the fingers curl in toward the palm from straight and the thumb folds across it,
 * degrees (below zero: bent back, spread). "relaxed" is how a hand hangs doing nothing.
 */
export const HAND_SHAPES = Object.freeze({
  relaxed: Object.freeze({ fingersCurlDeg: 28, thumbFoldDeg: 14 }),
  open: Object.freeze({ fingersCurlDeg: 0, thumbFoldDeg: -12 }),
  fist: Object.freeze({ fingersCurlDeg: 105, thumbFoldDeg: 62 }),
  grip: Object.freeze({ fingersCurlDeg: 96, thumbFoldDeg: 44 }),
  point: Object.freeze({ fingersCurlDeg: 4, thumbFoldDeg: 70 }),
  wave: Object.freeze({ fingersCurlDeg: -14, thumbFoldDeg: -24 }),
});
/** The hand shapes' names. */
export const HAND_SHAPE_NAMES = Object.freeze(Object.keys(HAND_SHAPES));

const aboutAxis = (axis, angleDeg) => {
  const halfRad = (angleDeg * Math.PI) / 360;
  return [axis[0] * Math.sin(halfRad), axis[1] * Math.sin(halfRad), axis[2] * Math.sin(halfRad), Math.cos(halfRad)];
};

/**
 * The rotations of one hand's two added bones for a shape, a name from HAND_SHAPES or { fingersCurlDeg,
 * thumbFoldDeg }: { fingers, thumb }, each [x, y, z, w] about the hand's own axes as the standard rests (the
 * arm straight out, the palm down). Throws SkeletonError "bad_hand_shape".
 */
export function handShapeRotations(side, shape) {
  const sideX = side === "left" ? 1 : side === "right" ? -1 : 0;
  if (!sideX) throw new SkeletonError("bad_hand_shape", `There's no hand "${side}".`, "side", 'Give "left" or "right".');
  const read = typeof shape === "string" ? HAND_SHAPES[shape] : shape;
  if (!read || !Number.isFinite(read.fingersCurlDeg) || !Number.isFinite(read.thumbFoldDeg)) {
    throw new SkeletonError("bad_hand_shape", `There's no hand shape ${JSON.stringify(shape)}.`, "shape", `Use one of: ${HAND_SHAPE_NAMES.join(", ")}; or give { fingersCurlDeg, thumbFoldDeg }.`);
  }
  // The fingers curl down under the palm, about the knuckles' line (forward); the thumb folds in under it, about the hand's length.
  return { fingers: aboutAxis([0, 0, 1], -sideX * read.fingersCurlDeg), thumb: aboutAxis([1, 0, 0], read.thumbFoldDeg) };
}

// ---- Reaching ----

const subtract = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const add = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const scale = (vector, number) => [vector[0] * number, vector[1] * number, vector[2] * number];
const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const lengthOf = (vector) => Math.hypot(vector[0], vector[1], vector[2]);
const normalized = (vector) => {
  const lengthNumber = lengthOf(vector) || 1;
  return [vector[0] / lengthNumber, vector[1] / lengthNumber, vector[2] / lengthNumber];
};
const held = (value, least, most) => Math.min(most, Math.max(least, value));
/** The shortest turn that takes one direction (a unit vector) to another. */
function turnBetween(from, to) {
  const cosineNumber = dot(from, to);
  if (cosineNumber < -0.9999) {
    const across = Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const axis = normalized([from[1] * across[2] - from[2] * across[1], from[2] * across[0] - from[0] * across[2], from[0] * across[1] - from[1] * across[0]]);
    return [axis[0], axis[1], axis[2], 0];
  }
  const turn = [from[1] * to[2] - from[2] * to[1], from[2] * to[0] - from[0] * to[2], from[0] * to[1] - from[1] * to[0], 1 + cosineNumber];
  const lengthNumber = Math.hypot(...turn);
  return turn.map((axisNumber) => axisNumber / lengthNumber);
}

/** How far a rotation rolls about an axis (a unit vector), radians, the short way round. */
function rollAbout(rotation, axis) {
  const alongNumber = dot(rotation, axis);
  if (Math.hypot(alongNumber, rotation[3]) < 1e-6) return 0;
  const rollRad = 2 * Math.atan2(alongNumber, rotation[3]);
  return Math.atan2(Math.sin(rollRad), Math.cos(rollRad));
}

/** Where an elbow points while its hand reaches, in the body's axes (x to its left, y up, z the way it faces): down, a little out and back. */
const ELBOW_POLE = (sideX) => normalized([0.45 * sideX, -1, -0.3]);
const REACH_KEPT_NUMBER = 0.999;
/** Past this share of its length an arm asks its shoulder to help: it comes along toward the place, up to so many degrees. */
const SHOULDER_HELPS_FROM_SHARE = 0.86;
const SHOULDER_HELP_DEG = 30;
/** How much of a hand's roll about the forearm the forearm turns with, and how much of that the upper arm: only the rest is the wrist's. */
const FOREARM_ROLL_SHARE = 0.65;
const UPPER_ARM_ROLL_SHARE = 0.3;
const REACH_FIELDS = ["positionM", "rotation", "weightPct", "elbowPole"];

function readReach(side, reach) {
  if (reach === undefined || reach === null) return null;
  if (typeof reach !== "object" || Array.isArray(reach)) throw new SkeletonError("bad_reach", `The ${side} hand's reach isn't an object.`, side, "Give { positionM, rotation, weightPct }, or leave the hand out.");
  for (const field of Object.keys(reach)) if (!REACH_FIELDS.includes(field)) throw new SkeletonError("bad_reach", `A reach has no "${field}".`, field, `Use: ${REACH_FIELDS.join(", ")}.`);
  const isPoint = (given) => Array.isArray(given) && given.length === 3 && given.every(Number.isFinite);
  if (!isPoint(reach.positionM)) throw new SkeletonError("bad_reach", `The ${side} hand's positionM isn't a place.`, "positionM", "Give [x, y, z] in metres, in the body's own axes: x to its left, y up from its feet, z the way it faces.");
  if (reach.rotation !== undefined && !(Array.isArray(reach.rotation) && reach.rotation.length === 4 && reach.rotation.every(Number.isFinite))) throw new SkeletonError("bad_reach", "rotation isn't a rotation.", "rotation", "Give [x, y, z, w]: how the hand is turned in the body's axes; or leave it out to keep the hand as the pose has it.");
  if (reach.elbowPole !== undefined && !isPoint(reach.elbowPole)) throw new SkeletonError("bad_reach", "elbowPole isn't a direction.", "elbowPole", "Give [x, y, z] in the body's axes, or leave it out for down and a little out.");
  const weightPct = reach.weightPct ?? 100;
  if (!Number.isFinite(weightPct) || weightPct < 0 || weightPct > 100) throw new SkeletonError("bad_reach", `weightPct is ${reach.weightPct}.`, "weightPct", "Give how much the hand reaches, 0 to 100.");
  return { positionM: reach.positionM, rotation: reach.rotation ?? null, elbowPole: reach.elbowPole ?? null, weightNumber: weightPct / 100 };
}

/** The joints of the pose being reached from, filled again for each. */
const reachJoints = {};
/**
 * A pose with one hand or both reaching a place: reaches is { left, right }, each { positionM (where the hand's
 * joint, the wrist, goes, in the body's axes), rotation (how the hand is turned there, in the body's axes; as the
 * pose has it when left out), weightPct (0 to 100), elbowPole (the way the elbow points; down and a little out
 * when left out) }, or left out. The upper and lower arm bend to it, a two-bone reach: the shoulder comes along toward a
 * place near the end of it, and a hand's roll is shared up the arm. A place further than that is reached toward. Answers a new pose. Throws SkeletonError "bad_reach".
 */
export function reachArms(pose, reaches = {}, measures = STANDARD_MEASURES) {
  const read = { left: readReach("left", reaches.left), right: readReach("right", reaches.right) };
  if (!read.left && !read.right) return pose;
  const joints = poseJoints(pose, measures, reachJoints);
  const rotations = { ...pose.rotations };
  for (const { side, sideX } of SIDES) {
    const reach = read[side];
    if (!reach || reach.weightNumber <= 0) continue;
    const collarJoint = joints[`${side}_shoulder`];
    const parentWorldBefore = collarJoint.rotation;
    const upperLengthM = lengthOf(measures.offsetsM[`${side}_lower_arm`]);
    const lowerLengthM = lengthOf(measures.offsetsM[`${side}_hand`]);
    // A place near the end of the arm's reach: the shoulder comes along toward it, so the elbow keeps some bend.
    const shoulderBeforeM = joints[`${side}_upper_arm`].positionM;
    const farNumber = held((lengthOf(subtract(reach.positionM, shoulderBeforeM)) / (upperLengthM + lowerLengthM) - SHOULDER_HELPS_FROM_SHARE) / (1 - SHOULDER_HELPS_FROM_SHARE), 0, 1);
    let shoulderTurn = NO_ROTATION;
    if (farNumber > 0) {
      const fullTurn = turnBetween(normalized(subtract(shoulderBeforeM, collarJoint.positionM)), normalized(subtract(reach.positionM, collarJoint.positionM)));
      const fullDeg = (2 * Math.acos(held(fullTurn[3], -1, 1)) * 180) / Math.PI;
      shoulderTurn = mixRotations(NO_ROTATION, fullTurn, fullDeg > 1e-3 ? (Math.min(fullDeg * 0.5, SHOULDER_HELP_DEG) / fullDeg) * farNumber * farNumber * (3 - 2 * farNumber) : 0);
    }
    const parentWorld = multiplyRotations(shoulderTurn, parentWorldBefore);
    const shoulderM = add(collarJoint.positionM, rotatePoint(shoulderTurn, subtract(shoulderBeforeM, collarJoint.positionM)));
    const toTarget = subtract(reach.positionM, shoulderM);
    const direction = normalized(toTarget);
    const reachM = Math.min(Math.max(lengthOf(toTarget), Math.abs(upperLengthM - lowerLengthM) + 0.001), (upperLengthM + lowerLengthM) * REACH_KEPT_NUMBER);
    const alongM = (upperLengthM ** 2 - lowerLengthM ** 2 + reachM ** 2) / (2 * reachM);
    const outM = Math.sqrt(Math.max(upperLengthM ** 2 - alongM ** 2, 0));
    const pole = reach.elbowPole ? normalized(reach.elbowPole) : ELBOW_POLE(sideX);
    let sideways = subtract(pole, scale(direction, dot(pole, direction)));
    if (lengthOf(sideways) < 1e-4) sideways = subtract([0, -1, 0], scale(direction, direction[1] * -1));
    sideways = normalized(sideways);
    const elbowM = add(shoulderM, add(scale(direction, alongM), scale(sideways, outM)));
    const wristM = add(shoulderM, scale(direction, reachM));
    // Each bone turns the shortest way from where the pose has it, so the arm keeps the twist it had.
    const upperWorldBefore = multiplyRotations(shoulderTurn, joints[`${side}_upper_arm`].rotation);
    const upperAlong = normalized(rotatePoint(upperWorldBefore, measures.offsetsM[`${side}_lower_arm`]));
    const upperWay = normalized(subtract(elbowM, shoulderM));
    let upperWorld = multiplyRotations(turnBetween(upperAlong, upperWay), upperWorldBefore);
    const lowerWorldBefore = multiplyRotations(upperWorld, pose.rotations[`${side}_lower_arm`] ?? NO_ROTATION);
    const lowerAlong = normalized(rotatePoint(lowerWorldBefore, measures.offsetsM[`${side}_hand`]));
    const lowerWay = normalized(subtract(wristM, elbowM));
    let lowerWorld = multiplyRotations(turnBetween(lowerAlong, lowerWay), lowerWorldBefore);
    const handWorld = reach.rotation ?? multiplyRotations(lowerWorld, pose.rotations[`${side}_hand`] ?? NO_ROTATION);
    if (reach.rotation) {
      // A palm turned up or in is the forearm's doing, and a little the upper arm's: the wrist only bends.
      const rollRad = rollAbout(multiplyRotations(handWorld, invertRotation(lowerWorld)), lowerWay) * FOREARM_ROLL_SHARE;
      lowerWorld = multiplyRotations(aboutAxis(lowerWay, (rollRad * 180) / Math.PI), lowerWorld);
      upperWorld = multiplyRotations(aboutAxis(upperWay, (rollRad * UPPER_ARM_ROLL_SHARE * 180) / Math.PI), upperWorld);
    }
    const reached = {
      upper: multiplyRotations(invertRotation(parentWorld), upperWorld),
      lower: multiplyRotations(invertRotation(upperWorld), lowerWorld),
      hand: multiplyRotations(invertRotation(lowerWorld), handWorld),
    };
    if (farNumber > 0) {
      const chestInverse = invertRotation(joints.chest.rotation);
      rotations[`${side}_shoulder`] = mixRotations(pose.rotations[`${side}_shoulder`] ?? NO_ROTATION, multiplyRotations(chestInverse, parentWorld), reach.weightNumber);
    }
    rotations[`${side}_upper_arm`] = mixRotations(pose.rotations[`${side}_upper_arm`] ?? NO_ROTATION, reached.upper, reach.weightNumber);
    rotations[`${side}_lower_arm`] = mixRotations(pose.rotations[`${side}_lower_arm`] ?? NO_ROTATION, reached.lower, reach.weightNumber);
    if (reach.rotation) rotations[`${side}_hand`] = mixRotations(pose.rotations[`${side}_hand`] ?? NO_ROTATION, reached.hand, reach.weightNumber);
  }
  return { ...pose, rotations };
}

// ---- Pointing ----

/** How far round an arm points by itself, degrees from straight ahead: out to its own side, and across the chest; past that the trunk turns to help. */
const [ARM_OUT_DEG, ARM_ACROSS_DEG] = [84, 24];
/** The most the trunk turns to help, and how that's shared up it. */
const TRUNK_HELP_DEG = 58;
const TRUNK_HELP_SHARES = [["spine", 0.42], ["chest", 0.58]];
/** The trunk goes a little with any point, so it's the whole body's and not one arm's. */
const TRUNK_LEAN_SHARE = 0.16;
/** How far up and down an arm points, degrees. */
const POINT_RISE_DEG = 80;
/** How straight a pointing arm is, and how far its palm is rolled in from facing down, degrees. */
const [POINT_REACH_SHARE, POINT_ROLL_DEG] = [0.985, 38];
const POINT_FIELDS = ["turnDeg", "riseDeg", "weightPct"];
const aboutUp = (turnDeg) => aboutAxis([0, 1, 0], turnDeg);

/**
 * A pose with an arm pointing a way, whatever the rest of it is doing: walking, sitting, looking about. points is
 * { left, right }, each { turnDeg (round from the way the body faces, to its left above 0), riseDeg (up above 0),
 * weightPct (0 to 100) }, or left out. The hand goes out along that way from the shoulder, and where an arm can't turn
 * far enough by itself the spine and chest turn to help. Answers a new pose. Throws SkeletonError "bad_point".
 */
export function pointArms(pose, points = {}, measures = STANDARD_MEASURES) {
  let pointed = pose;
  for (const { side, sideX } of SIDES) {
    const point = points[side];
    if (!point) continue;
    for (const field of Object.keys(point)) if (!POINT_FIELDS.includes(field)) throw new SkeletonError("bad_point", `A point has no "${field}".`, field, `Use: ${POINT_FIELDS.join(", ")}.`);
    const { turnDeg, riseDeg = 0, weightPct = 100 } = point;
    for (const [field, value] of Object.entries({ turnDeg, riseDeg, weightPct })) if (!Number.isFinite(value)) throw new SkeletonError("bad_point", `${field} is ${value}.`, field, "Give a number.");
    if (weightPct <= 0) continue;
    const weightNumber = Math.min(1, weightPct / 100);
    // Out to the arm's own side counts up from 0, across the chest down from it.
    const outDeg = held(turnDeg * sideX, -180, 180);
    const pastDeg = outDeg > ARM_OUT_DEG ? outDeg - ARM_OUT_DEG : outDeg < -ARM_ACROSS_DEG ? outDeg + ARM_ACROSS_DEG : 0;
    const helpDeg = held(pastDeg + (outDeg - pastDeg) * TRUNK_LEAN_SHARE, -TRUNK_HELP_DEG, TRUNK_HELP_DEG);
    const reachedDeg = held(outDeg, helpDeg - ARM_ACROSS_DEG - 20, helpDeg + ARM_OUT_DEG + 14);
    const rotations = { ...pointed.rotations };
    for (const [boneName, shareNumber] of TRUNK_HELP_SHARES) rotations[boneName] = multiplyRotations(aboutUp(helpDeg * sideX * shareNumber * weightNumber), rotations[boneName] ?? NO_ROTATION);
    // The head keeps looking where it did.
    rotations.neck = multiplyRotations(aboutUp(-helpDeg * sideX * weightNumber), rotations.neck ?? NO_ROTATION);
    pointed = { ...pointed, rotations };
    const [turnRad, riseRad] = [(reachedDeg * sideX * Math.PI) / 180, (held(riseDeg, -POINT_RISE_DEG, POINT_RISE_DEG) * Math.PI) / 180];
    const way = [Math.sin(turnRad) * Math.cos(riseRad), Math.sin(riseRad), Math.cos(turnRad) * Math.cos(riseRad)];
    // The hand from the T-pose (its fingers out to its side, its back up) to out along the way, its back up as the arm rises, then rolled in.
    const facing = multiplyRotations(aboutUp(reachedDeg * sideX - 90 * sideX), aboutAxis([0, 0, 1], sideX * held(riseDeg, -POINT_RISE_DEG, POINT_RISE_DEG)));
    const rotation = multiplyRotations(aboutAxis(way, sideX * POINT_ROLL_DEG), facing);
    const shoulderM = poseJoints(pointed, measures)[`${side}_upper_arm`].positionM;
    const reachM = (lengthOf(measures.offsetsM[`${side}_lower_arm`]) + lengthOf(measures.offsetsM[`${side}_hand`])) * POINT_REACH_SHARE;
    pointed = reachArms(pointed, { [side]: { positionM: add(shoulderM, scale(way, reachM)), rotation, elbowPole: [0.8 * sideX, -1, 0], weightPct: weightNumber * 100 } }, measures);
  }
  return pointed;
}

/** Which arm points a way: the one it had, until that's well over to the other's side. */
export const pointingSide = (turnDeg, keptSide = null) => (keptSide === "left" ? (turnDeg < -30 && turnDeg > -150 ? "right" : "left") : keptSide === "right" ? (turnDeg > 30 && turnDeg < 150 ? "left" : "right") : turnDeg > 12 ? "left" : "right");
