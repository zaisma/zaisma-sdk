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
  grip: Object.freeze({ fingersCurlDeg: 78, thumbFoldDeg: 44 }),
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

/** Where an elbow points while its hand reaches, in the body's axes (x to its left, y up, z the way it faces): down, a little out and back. */
const ELBOW_POLE = (sideX) => normalized([0.45 * sideX, -1, -0.3]);
const REACH_KEPT_NUMBER = 0.999;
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
 * when left out) }, or left out. The upper and lower arm bend to it, a two-bone reach; a place further than the
 * arm is long is reached toward. Answers a new pose. Throws SkeletonError "bad_reach".
 */
export function reachArms(pose, reaches = {}, measures = STANDARD_MEASURES) {
  const read = { left: readReach("left", reaches.left), right: readReach("right", reaches.right) };
  if (!read.left && !read.right) return pose;
  const joints = poseJoints(pose, measures, reachJoints);
  const rotations = { ...pose.rotations };
  for (const { side, sideX } of SIDES) {
    const reach = read[side];
    if (!reach || reach.weightNumber <= 0) continue;
    const shoulderJoint = joints[`${side}_upper_arm`];
    const parentWorld = joints[`${side}_shoulder`].rotation;
    const upperLengthM = lengthOf(measures.offsetsM[`${side}_lower_arm`]);
    const lowerLengthM = lengthOf(measures.offsetsM[`${side}_hand`]);
    const toTarget = subtract(reach.positionM, shoulderJoint.positionM);
    const direction = normalized(toTarget);
    const reachM = Math.min(Math.max(lengthOf(toTarget), Math.abs(upperLengthM - lowerLengthM) + 0.001), (upperLengthM + lowerLengthM) * REACH_KEPT_NUMBER);
    const alongM = (upperLengthM ** 2 - lowerLengthM ** 2 + reachM ** 2) / (2 * reachM);
    const outM = Math.sqrt(Math.max(upperLengthM ** 2 - alongM ** 2, 0));
    const pole = reach.elbowPole ? normalized(reach.elbowPole) : ELBOW_POLE(sideX);
    let sideways = subtract(pole, scale(direction, dot(pole, direction)));
    if (lengthOf(sideways) < 1e-4) sideways = subtract([0, -1, 0], scale(direction, direction[1] * -1));
    sideways = normalized(sideways);
    const elbowM = add(shoulderJoint.positionM, add(scale(direction, alongM), scale(sideways, outM)));
    const wristM = add(shoulderJoint.positionM, scale(direction, reachM));
    // Each bone turns the shortest way from where the pose has it, so the arm keeps the twist it had.
    const upperWorldBefore = shoulderJoint.rotation;
    const upperAlong = normalized(rotatePoint(upperWorldBefore, measures.offsetsM[`${side}_lower_arm`]));
    const upperWorld = multiplyRotations(turnBetween(upperAlong, normalized(subtract(elbowM, shoulderJoint.positionM))), upperWorldBefore);
    const lowerWorldBefore = multiplyRotations(upperWorld, pose.rotations[`${side}_lower_arm`] ?? NO_ROTATION);
    const lowerAlong = normalized(rotatePoint(lowerWorldBefore, measures.offsetsM[`${side}_hand`]));
    const lowerWorld = multiplyRotations(turnBetween(lowerAlong, normalized(subtract(wristM, elbowM))), lowerWorldBefore);
    const handWorld = reach.rotation ?? multiplyRotations(lowerWorld, pose.rotations[`${side}_hand`] ?? NO_ROTATION);
    const reached = {
      upper: multiplyRotations(invertRotation(parentWorld), upperWorld),
      lower: multiplyRotations(invertRotation(upperWorld), lowerWorld),
      hand: multiplyRotations(invertRotation(lowerWorld), handWorld),
    };
    rotations[`${side}_upper_arm`] = mixRotations(pose.rotations[`${side}_upper_arm`] ?? NO_ROTATION, reached.upper, reach.weightNumber);
    rotations[`${side}_lower_arm`] = mixRotations(pose.rotations[`${side}_lower_arm`] ?? NO_ROTATION, reached.lower, reach.weightNumber);
    if (reach.rotation) rotations[`${side}_hand`] = mixRotations(pose.rotations[`${side}_hand`] ?? NO_ROTATION, reached.hand, reach.weightNumber);
  }
  return { ...pose, rotations };
}
