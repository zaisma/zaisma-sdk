// The Zaisma gait: how a character on the skeleton stands, walks, jogs, runs, jumps, falls and lands, worked out
// from a few settings instead of recorded. Give it how fast the character moves and it answers a pose: the feet
// are placed where they touch the ground and the legs solved from them, so a planted foot never slides, at any
// speed and on legs of any length. No engine, no dependencies. MIT licensed.
//
//   import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
//
//   const mover = createMover();
//   // each frame:
//   const pose = mover.update(deltaSec, { speedMPerSec, isOnGround, riseSpeedMPerSec });
//   // pose.hipsPositionM, pose.rotations.left_upper_leg, ...: set them on your rig's bones
//
// The body piece (@zaisma/body) does this for you: body.playMovement(...).

import { BONES, BONE_NAMES, IDLE_ARM_OUT_DEG, STANCE_FOOT_ACROSS_M, STANCE_FOOT_FORWARD_M, STANCE_TOE_OUT_DEG, SkeletonError, invertRotation, multiplyRotations, rotatePoint } from "./index.js";
import { GIRL_GAIT_VALUES, STANDARD_GAIT_VALUES } from "./gait-standard.js";
import { CLIMB_CYCLE_M, LADDER_FIRST_RUNG_M, LADDER_RUNG_SPACING_M, climbCycleM, climbPose } from "./climb.js";
import { createCarryOver } from "./layers.js";
import { createStance, turnedBack } from "./stance.js";
import { createFaller } from "./freefall.js";
import { SWIM_STROKE_NAMES, createSwimmer, mixPoses, strokePose } from "./swim.js";
import { createBracing } from "./surroundings.js";

/** The strokes a body swims: swim.js. */
export { SWIM_STROKE_NAMES };
/** How a body climbs: climb.js. */
export { CLIMB_CYCLE_M, LADDER_FIRST_RUNG_M, LADDER_RUNG_SPACING_M, climbPose };

// ---- Small maths ----

const NO_ROTATION = [0, 0, 0, 1];
const degrees = (angleDeg) => (angleDeg * Math.PI) / 180;
const aboutX = (angleRad) => [Math.sin(angleRad / 2), 0, 0, Math.cos(angleRad / 2)];
const aboutY = (angleRad) => [0, Math.sin(angleRad / 2), 0, Math.cos(angleRad / 2)];
const aboutZ = (angleRad) => [0, 0, Math.sin(angleRad / 2), Math.cos(angleRad / 2)];
/** Rotations one after another, as multiplyRotations takes them pairwise from the first: written out, since a pose asks for hundreds a frame. */
function turned() {
  let rotation = arguments[0];
  for (let index = 1; index < arguments.length; index += 1) rotation = multiplyRotations(rotation, arguments[index]);
  return rotation;
}
const add = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const subtract = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const scale = (vector, factor) => [vector[0] * factor, vector[1] * factor, vector[2] * factor];
const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const cross = (first, second) => [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
const lengthOf = (vector) => Math.hypot(vector[0], vector[1], vector[2]);
const normalized = (vector) => scale(vector, 1 / lengthOf(vector));
const mix = (from, to, amount) => from + (to - from) * amount;
const mixPoints = (from, to, amount) => [mix(from[0], to[0], amount), mix(from[1], to[1], amount), mix(from[2], to[2], amount)];
const clamp = (given, lowest, highest) => Math.min(Math.max(given, lowest), highest);
/** From 0 to 1 as amount goes from 0 to 1, starting and ending gently; 0 before and 1 after. */
const smooth = (amount) => {
  const boundedNumber = clamp(amount, 0, 1);
  return boundedNumber * boundedNumber * (3 - 2 * boundedNumber);
};
const wave = (turns) => Math.sin(turns * 2 * Math.PI);
const cycle = (turns) => Math.cos(turns * 2 * Math.PI);
/** An amount, or nothing below zero, with a soft corner between. */
const softAbove = (amount) => 0.5 * (amount + Math.sqrt(amount * amount + 0.000016));
/** An amount, or no more than a most: exactly the amount up to a width short of the most, exactly the most from a width past it, and a smooth bend between. */
const softBelow = (amount, most, width) => (amount <= most - width ? amount : amount >= most + width ? most : most - (most + width - amount) ** 2 / (4 * width));

/** The rotation whose axes are the three given directions (each a unit vector, at right angles). */
function rotationFromAxes(xAxis, yAxis, zAxis) {
  const m00 = xAxis[0], m10 = xAxis[1], m20 = xAxis[2];
  const m01 = yAxis[0], m11 = yAxis[1], m21 = yAxis[2];
  const m02 = zAxis[0], m12 = zAxis[1], m22 = zAxis[2];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const rootNumber = Math.sqrt(trace + 1) * 2;
    return [(m21 - m12) / rootNumber, (m02 - m20) / rootNumber, (m10 - m01) / rootNumber, rootNumber / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const rootNumber = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [rootNumber / 4, (m01 + m10) / rootNumber, (m02 + m20) / rootNumber, (m21 - m12) / rootNumber];
  }
  if (m11 > m22) {
    const rootNumber = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / rootNumber, rootNumber / 4, (m12 + m21) / rootNumber, (m02 - m20) / rootNumber];
  }
  const rootNumber = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / rootNumber, (m12 + m21) / rootNumber, rootNumber / 4, (m10 - m01) / rootNumber];
}

/** The turn whose down is a direction and whose sideways is the hinge the leg folds on. */
function frameOnHinge(direction, hingeAxis) {
  const yAxis = scale(direction, -1);
  const xAxis = normalized(subtract(hingeAxis, scale(yAxis, dot(hingeAxis, yAxis))));
  return rotationFromAxes(xAxis, yAxis, cross(xAxis, yAxis));
}

/**
 * A leg bone turned from the way it lies at rest to point along a direction, folding on the leg's hinge. The
 * thigh and the shin share the hinge, which stays square to both however far the knee bends, so the leg never
 * twists on its way from one pose to the next.
 */
function legBoneRotation(restDirection, direction, hingeAxis) {
  return multiplyRotations(frameOnHinge(direction, hingeAxis), invertRotation(frameOnHinge(restDirection, [1, 0, 0])));
}

// ---- The settings ----

/**
 * Every setting of the gait: its name, how far it may go, and what it is. The walk's and the run's settings
 * come in pairs; between the two speeds the body jogs on a mix of both. STANDARD_GAIT holds the standard's
 * value for each.
 */
export const GAIT_SETTINGS = [
  { name: "walkSpeedMPerSec", minimum: 1, maximum: 1.7, about: "How fast the walk moves." },
  { name: "walkStepLengthM", minimum: 0.28, maximum: 0.42, about: "How far each step of the walk carries, on the default body's legs: longer steps are fewer and slower, shorter ones quicker." },
  { name: "walkGroundSharePct", minimum: 52, maximum: 66, about: "How much of the walk's cycle each foot spends on the ground." },
  { name: "walkBouncePct", minimum: 0, maximum: 100, about: "How much the hips rise over the standing leg in the walk: 0 glides level." },
  { name: "walkArmSwingDeg", minimum: 0, maximum: 36, about: "How far the arms swing forward and back in the walk." },
  { name: "walkLeanDeg", minimum: 0, maximum: 12, about: "How far the body leans forward in the walk." },
  { name: "walkFootLiftM", minimum: 0.02, maximum: 0.1, about: "How high a foot lifts as it comes through in the walk." },
  { name: "walkHeelStrikeDeg", minimum: 0, maximum: 25, about: "How far the toes point up as the heel lands in the walk." },
  { name: "walkPushOffDeg", minimum: 5, maximum: 40, about: "How far the heel rises as the foot pushes off in the walk." },
  { name: "walkHipsDropM", minimum: 0, maximum: 0.05, about: "How much lower than standing the hips ride in the walk: more bends the knees." },
  { name: "walkHipTurnDeg", minimum: 0, maximum: 12, about: "How far the hips turn with each step of the walk." },
  { name: "walkHipTiltDeg", minimum: 0, maximum: 8, about: "How far the hips tilt, the standing leg's side up, in the walk." },
  { name: "walkHipSwayM", minimum: 0, maximum: 0.03, about: "How far the hips shift over the standing foot in the walk." },
  { name: "walkShoulderTurnDeg", minimum: 0, maximum: 14, about: "How far the shoulders turn against the hips in the walk." },
  { name: "walkShoulderRollDeg", minimum: 0, maximum: 8, about: "How far the shoulders rock in the walk, the one coming forward rising: a carriage that rolls with the step." },
  { name: "walkElbowBendDeg", minimum: 0, maximum: 45, about: "How bent the elbows are carried in the walk." },
  { name: "walkStepWidthPct", minimum: -100, maximum: 100, about: "How far apart the feet step in the walk: 0 under the hip joints, 100 as far apart as it stands, -100 in one line." },
  { name: "runSpeedMPerSec", minimum: 2.2, maximum: 3.6, about: "How fast the run moves." },
  { name: "runStepLengthM", minimum: 0.55, maximum: 0.85, about: "How far each step of the run carries, on the default body's legs." },
  { name: "runGroundSharePct", minimum: 22, maximum: 42, about: "How much of the run's cycle each foot spends on the ground: less is more time in the air." },
  { name: "runBouncePct", minimum: 0, maximum: 100, about: "How much the hips rise between the run's steps: 0 runs level." },
  { name: "runArmSwingDeg", minimum: 10, maximum: 60, about: "How far the arms swing forward and back in the run." },
  { name: "runLeanDeg", minimum: 0, maximum: 20, about: "How far the body leans forward in the run." },
  { name: "runFootLiftM", minimum: 0.05, maximum: 0.25, about: "How high the heel kicks up behind in the run." },
  { name: "runHeelStrikeDeg", minimum: 0, maximum: 20, about: "How far the toes point up as the foot lands in the run." },
  { name: "runPushOffDeg", minimum: 10, maximum: 55, about: "How far the heel rises as the foot pushes off in the run." },
  { name: "runHipsDropM", minimum: 0, maximum: 0.06, about: "How much lower than standing the hips ride in the run." },
  { name: "runHipTurnDeg", minimum: 0, maximum: 12, about: "How far the hips turn with each step of the run." },
  { name: "runHipTiltDeg", minimum: 0, maximum: 8, about: "How far the hips tilt in the run." },
  { name: "runHipSwayM", minimum: 0, maximum: 0.03, about: "How far the hips shift over the standing foot in the run." },
  { name: "runShoulderTurnDeg", minimum: 0, maximum: 14, about: "How far the shoulders turn against the hips in the run." },
  { name: "runShoulderRollDeg", minimum: 0, maximum: 8, about: "How far the shoulders rock in the run." },
  { name: "runElbowBendDeg", minimum: 30, maximum: 110, about: "How bent the elbows are carried in the run." },
  { name: "runStepWidthPct", minimum: -100, maximum: 100, about: "How far apart the feet step in the run, as the walk's step width." },
  { name: "headSteadyPct", minimum: 0, maximum: 100, about: "How much of the body's turning and leaning the head takes back out, to keep looking ahead." },
  { name: "idleBreathDeg", minimum: 0, maximum: 3, about: "How deeply the chest breathes, standing." },
  { name: "idleSwayDeg", minimum: 0, maximum: 4, about: "How far the head and arms drift, standing." },
];

/** The settings' names, in order. */
export const GAIT_SETTING_NAMES = GAIT_SETTINGS.map((setting) => setting.name);

/** The standard's gait: what every character walks and runs by unless given another. */
export const STANDARD_GAIT = Object.freeze({ ...STANDARD_GAIT_VALUES });

/** The girl's gait: the same settings with her own values, for the girl figure. */
export const GIRL_GAIT = Object.freeze({ ...GIRL_GAIT_VALUES });

/**
 * The gait a figure moves by: the standard's at girlPct 0, the girl's at 100, and a mix between, as the body's
 * shapeGirlPct mixes the two figures. Answers the same object for the same girlPct, so a mover keeps its stride.
 */
export function gaitForFigure(girlPct = 0) {
  const girlNumber = clamp(Number.isFinite(girlPct) ? girlPct : 0, 0, 100) / 100;
  if (girlNumber === 0) return STANDARD_GAIT;
  if (girlNumber === 1) return GIRL_GAIT;
  if (figureGait.girlNumber !== girlNumber) Object.assign(figureGait, { girlNumber, gait: Object.freeze(Object.fromEntries(GAIT_SETTING_NAMES.map((name) => [name, mix(STANDARD_GAIT[name], GIRL_GAIT[name], girlNumber)]))) });
  return figureGait.gait;
}
const figureGait = { girlNumber: null, gait: null };

/**
 * A whole gait from some of its settings: the standard's values with the given ones over them, each checked.
 * Throws SkeletonError "unknown_setting" for a name GAIT_SETTINGS doesn't list, and "bad_setting" for a value
 * that isn't a number within the setting's range.
 */
export function readGait(values = {}) {
  const gait = { ...STANDARD_GAIT };
  for (const [name, given] of Object.entries(values)) {
    const setting = GAIT_SETTINGS.find((entry) => entry.name === name);
    if (!setting) throw new SkeletonError("unknown_setting", `The gait has no setting "${name}".`, name, `Use the names in GAIT_SETTING_NAMES: ${GAIT_SETTING_NAMES.join(", ")}.`);
    if (typeof given !== "number" || !(given >= setting.minimum && given <= setting.maximum)) throw new SkeletonError("bad_setting", `${name} is ${given}; it goes from ${setting.minimum} to ${setting.maximum}.`, name, `Give a number from ${setting.minimum} to ${setting.maximum}.`);
    gait[name] = given;
  }
  return Object.freeze(gait);
}

/** The fastest the gait's look is made for, beside the run's own speed: faster, the run keeps that look and quickens. */
const FASTEST_RUN_SPEED_PCT = 160;
/** The fastest a mover follows, beside the fastest look: past it a character's feet slide. */
const MOST_SPEED_PCT = 400;

/** The fastest speed a gait's poses are made for, on the default body, in metres a second. */
export function fastestSpeedMPerSec(gait = STANDARD_GAIT) {
  return (gait.runSpeedMPerSec * FASTEST_RUN_SPEED_PCT) / 100;
}

/**
 * A speed on the default body as the speed that looks the same on other legs: a taller body covers more ground
 * at the same walk. Give a speed in the default body's terms (a gait's walkSpeedMPerSec, say) and the measures.
 */
export function speedOnLegsMPerSec(speedMPerSec, measures = STANDARD_MEASURES) {
  return speedMPerSec * Math.sqrt(measures.legSizePct / 100);
}

// ---- The measures: the legs and feet a gait is solved for ----

const STANDARD_OFFSETS_M = Object.fromEntries(BONES.map((bone) => [bone.name, bone.parentName ? subtract(bone.restPositionM, BONES.find((entry) => entry.name === bone.parentName).restPositionM) : bone.restPositionM]));
const STANDARD_LEG_LENGTH_M = lengthOf(STANDARD_OFFSETS_M.left_lower_leg) + lengthOf(STANDARD_OFFSETS_M.left_foot);
const STANDARD_HIP_WIDTH_M = STANDARD_OFFSETS_M.left_upper_leg[0];
const STANDARD_ANKLE_HEIGHT_M = BONES.find((bone) => bone.name === "left_foot").restPositionM[1];
/** How straight the legs are, standing: this much of their full length reaches the feet. */
const STANDING_REACH_PCT = 99.66;
/** The most of its full length a planted leg ever reaches in a stride: short of straight, so the knee never snaps. */
const STRIDE_REACH_PCT = 99.2;
/** The most a leg reaches while its foot is in the air: it comes through bent, and straightens only to meet the ground, where it may reach a touch further than planted. */
const SWING_REACH_PCT = 95;
const LANDING_REACH_PCT = 99.6;
/** Running, how far the heel is up as the foot lands on its front (less the run's heel strike setting); sprinting, how far it stays up all through; and how much higher a sprint lifts its feet. */
/** How far the toes turn out walking and running. */
const WALK_TOE_OUT_DEG = 9;
const RUN_TOE_OUT_DEG = 4;
const RUN_LANDING_HEEL_UP_DEG = 8;
const SPRINT_HEEL_UP_DEG = 5;
const SPRINT_LIFT_SHARE_NUMBER = 0.6;
/** Sprinting flat out: from the fastest the run's own look is made for to this many times as fast, the body comes to what FLAT_OUT adds to its run, and pushes off at least as far as it says, so the leg reaching back is up on its toes. */
const FULL_SPRINT_PAST_RUN_NUMBER = 1.55;
/** And at the fastest the run's own look is made for, how much further it leans than at the run's own speed. */
const SPRINT_LEAN_DEG = 5;
const FLAT_OUT = Object.freeze({ leanDeg: 20, armSwingDeg: 18, elbowBendDeg: 8, shoulderTurnDeg: 8, pushOffDeg: 55, hipTurnDeg: 3, liftShareNumber: 1.3, reach: 0.16, strikeAheadShareNumber: -0.05 });
/** How many places in a cycle the hips' height is worked out at. */
const HIPS_SAMPLE_COUNT = 96;
// The moments a planted leg's reach is asked at: four to a sample.
const HIPS_REACH_COUNT = 4 * HIPS_SAMPLE_COUNT;
// How far apart two samples are round the cycle, as a share of it, squared: by how many samples apart they are, up to half the cycle.
const HIPS_APART_SQUARES = Float64Array.from({ length: HIPS_SAMPLE_COUNT / 2 + 1 }, (unused, apartCount) => (apartCount / HIPS_SAMPLE_COUNT) ** 2);
/** How sharply the hips may curve up or down, in metres over a whole cycle squared: their height bends away from a limit by this times the share of the cycle apart, squared. */
const HIPS_BEND_M = 4;
/** Running, the steps come so fast that the hips bend only this share as sharply, so they flow instead of jolting. */
const RUN_HIPS_BEND_SHARE_NUMBER = 0.12;
/** The default body's foot: how far behind its joint the heel touches, how far ahead it pivots as it pushes off, and how far ahead its tip is. */
const FOOT_HEEL_BACK_M = 0.08;
const FOOT_PIVOT_FORWARD_M = 0.15;
const FOOT_TIP_FORWARD_M = 0.185;
/** A foot this short for its leg, beside the default body's, counts as long legs' a little; this short, wholly. */
const LONG_LEGS_FROM_NUMBER = 0.8;
const LONG_LEGS_FULL_NUMBER = 0.55;
/** Running on long legs, a foot stays down over less ground, and more of it ahead of the body, so the hips ride high instead of squatting to let the leg behind reach. */
const LONG_LEGS_GROUND_REACH_NUMBER = 0.86;
const LONG_LEGS_STRIKE_AHEAD_SHARE = 0.42;

/**
 * The measures a gait is solved for, from a rig's own bones: offsetsM is each standard bone's joint, measured
 * from its parent's joint, in metres, with the rig standing in the standard's rest pose (hips: its joint's
 * place above the ground between the feet). Leave it out for the standard skeleton. ankleHeightM is how high
 * the foot's joint sits with the sole flat on the ground, when the offsets don't add up to it (a rig whose hips
 * rest lower than its straight legs reach). A body with longer or shorter legs steps to its own legs, and
 * counts as moving slower or faster for its size; its feet are sized by how high their joints sit, or by
 * footHeelBackM and footTipForwardM: how far behind and ahead of the joint the sole reaches.
 */
export function gaitMeasures(offsetsM = STANDARD_OFFSETS_M, { ankleHeightM: givenAnkleHeightM, footHeelBackM: givenHeelBackM, footTipForwardM: givenTipForwardM } = {}) {
  const missing = BONE_NAMES.filter((boneName) => !Array.isArray(offsetsM[boneName]) || offsetsM[boneName].length !== 3 || !offsetsM[boneName].every(Number.isFinite));
  if (missing.length) throw new SkeletonError("bad_measures", `The measures have no offset for ${missing.join(", ")}.`, "offsetsM", "Give each of the 19 standard bones' joint, measured from its parent's, as [x, y, z] in metres.");
  const upperLegLengthM = (lengthOf(offsetsM.left_lower_leg) + lengthOf(offsetsM.right_lower_leg)) / 2;
  const lowerLegLengthM = (lengthOf(offsetsM.left_foot) + lengthOf(offsetsM.right_foot)) / 2;
  const legLengthM = upperLegLengthM + lowerLegLengthM;
  const legSizeNumber = legLengthM / STANDARD_LEG_LENGTH_M;
  const hipWidthM = (offsetsM.left_upper_leg[0] - offsetsM.right_upper_leg[0]) / 2;
  const hipJointM = [hipWidthM, (offsetsM.left_upper_leg[1] + offsetsM.right_upper_leg[1]) / 2, (offsetsM.left_upper_leg[2] + offsetsM.right_upper_leg[2]) / 2];
  const ankleHeightM = Math.max(givenAnkleHeightM ?? offsetsM.hips[1] + hipJointM[1] + (offsetsM.left_lower_leg[1] + offsetsM.left_foot[1] + offsetsM.right_lower_leg[1] + offsetsM.right_foot[1]) / 2, 0.01 * legSizeNumber);
  const footSizeNumber = ankleHeightM / STANDARD_ANKLE_HEIGHT_M;
  const stanceAcrossM = (STANCE_FOOT_ACROSS_M * hipWidthM) / STANDARD_HIP_WIDTH_M;
  const hipsForwardM = offsetsM.hips[2];
  const stanceForwardM = hipsForwardM + hipJointM[2] + (STANCE_FOOT_FORWARD_M - 0.015 - STANDARD_OFFSETS_M.left_upper_leg[2]) * legSizeNumber;
  // Standing, the legs are almost straight to feet set apart: the hips as high as that reaches.
  const standingReachM = (STANDING_REACH_PCT / 100) * legLengthM;
  const standingHipsHeightM = ankleHeightM + Math.sqrt(Math.max(standingReachM ** 2 - (stanceAcrossM - hipWidthM) ** 2 - (stanceForwardM - hipsForwardM - hipJointM[2]) ** 2, 0)) - hipJointM[1];
  const footHeelBackM = givenHeelBackM ?? FOOT_HEEL_BACK_M * footSizeNumber;
  const footTipForwardM = givenTipForwardM ?? FOOT_TIP_FORWARD_M * footSizeNumber;
  const footPivotForwardM = givenTipForwardM === undefined ? FOOT_PIVOT_FORWARD_M * footSizeNumber : (givenTipForwardM * FOOT_PIVOT_FORWARD_M) / FOOT_TIP_FORWARD_M;
  // Long legs on small feet (a grown person's, beside the default body's): rolling onto the front of the foot lifts them less.
  const longLegsNumber = clamp((LONG_LEGS_FROM_NUMBER - footPivotForwardM / FOOT_PIVOT_FORWARD_M / legSizeNumber) / (LONG_LEGS_FROM_NUMBER - LONG_LEGS_FULL_NUMBER), 0, 1);
  return Object.freeze({ offsetsM, longLegsNumber, upperLegLengthM, lowerLegLengthM, legLengthM, legSizePct: 100 * legSizeNumber, hipWidthM, hipJointM, ankleHeightM, stanceAcrossM, stanceForwardM, hipsForwardM, standingHipsHeightM, footHeelBackM, footPivotForwardM, footTipForwardM });
}

/** The standard skeleton's measures. */
export const STANDARD_MEASURES = gaitMeasures();

// ---- A pose ----

/** Each side, with its bones' names, so a pose names none afresh. */
const SIDES = ["left", "right"].map((side) => ({ side, sideX: side === "left" ? 1 : -1, shoulderName: `${side}_shoulder`, upperArmName: `${side}_upper_arm`, lowerArmName: `${side}_lower_arm`, upperLegName: `${side}_upper_leg`, lowerLegName: `${side}_lower_leg`, footName: `${side}_foot` }));
/** Each body's measures' leg bones as they lie at rest, turned to unit lengths: worked out once a body's measures. */
const restLegDirections = new WeakMap();
function restLegDirectionsOf(measures) {
  let directions = restLegDirections.get(measures);
  if (!directions) {
    directions = Object.fromEntries(SIDES.map(({ side, lowerLegName, footName }) => [side, { lowerLeg: normalized(measures.offsetsM[lowerLegName]), foot: normalized(measures.offsetsM[footName]) }]));
    restLegDirections.set(measures, directions);
  }
  return directions;
}

/**
 * One frame, described the way an animator would: where the hips are and how they and the spine turn, each
 * arm's angles, and where each foot is. The legs' rotations are solved from the feet.
 *
 * arms: down (degrees below straight out), forward (degrees swung forward), bend (the elbow, degrees), inward
 * (degrees the arm is turned about its own length, so a bent forearm points across the body instead of out to the side),
 * wrist (the hand bent on from the forearm, degrees; 0 when left out).
 * feet: positionM of the foot's joint, pitchDeg (toes down is positive), outDeg (toes turned out); or, for a body
 * that isn't upright, rotation (how the foot is turned in the world) and kneeForward (the way its knee points).
 *
 * Every pose of the gait is made with it, and so is a game's own: a crouch, a roll, a wave. measures are the rig's
 * (gaitMeasures), the standard skeleton's when left out.
 */
export function solvePose({ hipsPositionM, hipsRotation = NO_ROTATION, spineRotation = NO_ROTATION, chestRotation = NO_ROTATION, neckRotation = NO_ROTATION, headRotation = NO_ROTATION, arms, feet }, measures = STANDARD_MEASURES) {
  const rotations = {};
  for (const name of BONE_NAMES) rotations[name] = NO_ROTATION;
  rotations.hips = hipsRotation;
  rotations.spine = spineRotation;
  rotations.chest = chestRotation;
  rotations.neck = neckRotation;
  rotations.head = headRotation;
  for (const { side, sideX, shoulderName, upperArmName, lowerArmName } of SIDES) {
    const arm = arms[side];
    // A shoulder raised (lift) carries its arm up with it: the arm hangs as it would from where the shoulder was.
    const liftDeg = arm.liftDeg ?? 0;
    rotations[shoulderName] = aboutZ(degrees(sideX * liftDeg));
    rotations[upperArmName] = turned(aboutX(degrees(-arm.forward)), aboutZ(degrees(-sideX * (arm.down + liftDeg))), aboutX(degrees(arm.inward ?? 0)));
    rotations[lowerArmName] = aboutY(degrees(-sideX * arm.bend));
    if (arm.wrist) rotations[`${side}_hand`] = aboutY(degrees(-sideX * arm.wrist));
  }
  Object.assign(rotations, solveLegs(hipsPositionM, hipsRotation, feet, measures));
  return { hipsPositionM, rotations };
}

/**
 * The legs' six rotations for hips at a place and turned a way, and each foot where it's told: what solvePose
 * gives the legs. A pose whose hips or feet are moved afterwards (set on real ground, held where they stood) has
 * its legs solved again with this. feet: as solvePose takes them, each with yawDeg too if it's turned as a whole
 * (degrees to the body's left); with one foot left out, only the other leg is solved.
 */
export function solveLegs(hipsPositionM, hipsRotation, feet, measures = STANDARD_MEASURES) {
  const rotations = {};
  const { upperLegLengthM, lowerLegLengthM } = measures;
  const restDirections = restLegDirectionsOf(measures);
  for (const { side, sideX, upperLegName, lowerLegName, footName } of SIDES) {
    const foot = feet[side];
    if (!foot) continue;
    const yawDeg = foot.yawDeg ?? 0;
    const hipJoint = add(hipsPositionM, rotatePoint(hipsRotation, measures.offsetsM[upperLegName]));
    const toFoot = subtract(foot.positionM, hipJoint);
    const reachM = Math.min(lengthOf(toFoot), (upperLegLengthM + lowerLegLengthM) * 0.9995);
    const direction = normalized(toFoot);
    // The knee points the way the foot does, a touch outward: it follows the foot, never the turning hips. A body
    // that isn't upright (swimming, lying down) says which way its knees point itself.
    const kneeForward = foot.kneeForward ?? rotatePoint(aboutY(degrees(yawDeg + sideX * ((foot.outDeg ?? 0) + 7))), [0, 0, 1]);
    const alongM = (upperLegLengthM ** 2 - lowerLegLengthM ** 2 + reachM ** 2) / (2 * reachM);
    const outM = Math.sqrt(Math.max(upperLegLengthM ** 2 - alongM ** 2, 0));
    const sideways = normalized(subtract(kneeForward, scale(direction, dot(kneeForward, direction))));
    const knee = add(hipJoint, add(scale(direction, alongM), scale(sideways, outM)));
    const ankle = add(hipJoint, scale(direction, reachM));
    const hingeAxis = normalized(cross(sideways, direction));
    const upperWorld = legBoneRotation(restDirections[side].lowerLeg, normalized(subtract(knee, hipJoint)), hingeAxis);
    const lowerWorld = legBoneRotation(restDirections[side].foot, normalized(subtract(ankle, knee)), hingeAxis);
    // A foot points where it's told whatever the hips are doing: planted, it never twists on the ground as the hips turn.
    const footWorld = foot.rotation ?? turned(aboutY(degrees(yawDeg + sideX * (foot.outDeg ?? 0))), aboutX(degrees(foot.pitchDeg)));
    rotations[upperLegName] = multiplyRotations(invertRotation(hipsRotation), upperWorld);
    rotations[lowerLegName] = multiplyRotations(invertRotation(upperWorld), lowerWorld);
    rotations[footName] = multiplyRotations(invertRotation(lowerWorld), footWorld);
  }
  return rotations;
}

/**
 * Where every bone's joint is in a pose, and how each bone is turned in the world: boneName to
 * { positionM, rotation }. measures are the rig's (gaitMeasures), the standard skeleton's when left out. With into
 * (an earlier answer, or {}), that's filled again: every body's hands and feet ask for it every frame.
 */
export function poseJoints(pose, measures = STANDARD_MEASURES, into = {}) {
  for (const bone of BONES) {
    const rotation = pose.rotations[bone.name] ?? NO_ROTATION;
    const joint = (into[bone.name] ??= { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] });
    const parent = bone.parentName ? into[bone.parentName] : null;
    const { positionM: ownM, rotation: own } = joint;
    if (!parent) {
      ownM[0] = pose.hipsPositionM[0];
      ownM[1] = pose.hipsPositionM[1];
      ownM[2] = pose.hipsPositionM[2];
      own[0] = rotation[0];
      own[1] = rotation[1];
      own[2] = rotation[2];
      own[3] = rotation[3];
      continue;
    }
    // The parent's place and its turn of the bone's offset, then the two turns one after the other: rotatePoint and multiplyRotations, written into the joint.
    const [px, py, pz] = measures.offsetsM[bone.name];
    const x = parent.rotation[0], y = parent.rotation[1], z = parent.rotation[2], real = parent.rotation[3];
    const crossX = 2 * (y * pz - z * py), crossY = 2 * (z * px - x * pz), crossZ = 2 * (x * py - y * px);
    ownM[0] = parent.positionM[0] + (px + real * crossX + (y * crossZ - z * crossY));
    ownM[1] = parent.positionM[1] + (py + real * crossY + (z * crossX - x * crossZ));
    ownM[2] = parent.positionM[2] + (pz + real * crossZ + (x * crossY - y * crossX));
    const bx = rotation[0], by = rotation[1], bz = rotation[2], bw = rotation[3];
    own[0] = real * bx + x * bw + y * bz - z * by;
    own[1] = real * by - x * bz + y * bw + z * bx;
    own[2] = real * bz + x * by - y * bx + z * bw;
    own[3] = real * bw - x * bx - y * by - z * bz;
  }
  return into;
}

/** A rotation part of the way from one to another, the short way round: blendNumber 0 is first, 1 is second. */
function mixRotations(first, second, blendNumber) {
  const flipNumber = first[0] * second[0] + first[1] * second[1] + first[2] * second[2] + first[3] * second[3] < 0 ? -1 : 1;
  const mixed = [mix(first[0], flipNumber * second[0], blendNumber), mix(first[1], flipNumber * second[1], blendNumber), mix(first[2], flipNumber * second[2], blendNumber), mix(first[3], flipNumber * second[3], blendNumber)];
  const lengthNumber = Math.hypot(mixed[0], mixed[1], mixed[2], mixed[3]);
  return [mixed[0] / lengthNumber, mixed[1] / lengthNumber, mixed[2] / lengthNumber, mixed[3] / lengthNumber];
}

/** A pose part of the way from one to another: blendPct 0 is from, 100 is to. */
export function blendPoses(from, to, blendPct) {
  const blendNumber = blendPct / 100;
  const rotations = {};
  for (const boneName of BONE_NAMES) rotations[boneName] = mixRotations(from.rotations[boneName] ?? NO_ROTATION, to.rotations[boneName] ?? NO_ROTATION, blendNumber);
  return { hipsPositionM: mixPoints(from.hipsPositionM, to.hipsPositionM, blendNumber), rotations };
}

// ---- A speed's gait: every number a stride is made of ----

/** How much of a planted foot's travel is ahead of the body as it lands, and how far through its time down the heel lifts. */
const STRIKE_AHEAD_SHARE = { walk: 0.4, run: 0.22 };
const HEEL_OFF_SHARE = { walk: 0.72, run: 0.45 };

/** Straight ahead: the stride as the settings make it. */
const AHEAD = Object.freeze({ crabDeg: 0, sideNumber: 0, backNumber: 0 });
/** Going sideways and backwards, the feet cover these shares of what they do ahead before they lift: further, the hips would have to squat to let the leg that crosses, or reaches behind, get there. */
const SIDE_STEP_REACH_SHARE_NUMBER = 0.62;
const BACK_STEP_REACH_SHARE_NUMBER = 0.72;
/** How long a step to the side and a step backwards are, beside one ahead at the same speed: as good as the same, so a body takes no more steps going sideways than ahead; how much of its lean a body backing up keeps (below 0: it leans back); and how much of their swing the arms keep off ahead. */
const SIDE_STEP_SHARE_NUMBER = 0.98;
const BACK_STEP_SHARE_NUMBER = 0.92;
const BACK_LEAN_SHARE_NUMBER = 0.15;
const OFF_AHEAD_ARM_SWING_SHARE_NUMBER = 0.7;
/** Going off to one side, how much of its lean the back and chest take that way; and off to a side or backing up, how much further out the arms are carried, and how much further back backing up. */
const SIDE_LEAN_SHARE_NUMBER = 0.85;
const OFF_AHEAD_ARM_OUT_DEG = 9;
const BACKING_ARM_BACK_DEG = 14;
/** Going off to one side, the legs turn this share of the way toward where the body goes, at most so far; the rest of the way the feet step off to the side. */
const LEGS_TURN_SHARE_NUMBER = 0.62;
const MOST_LEGS_TURN_DEG = 56;
const MOST_CRAB_DEG = 75;
/** A body whose way lies further round than this from its facing backs up, its stride played backwards. */
const BACKWARD_FROM_DEG = 90;
/** How many steps the look of a side step comes in by, from straight ahead to fully sideways. */
const SIDE_STEP_COUNT = 8;

/** An angle in degrees as the same angle from -180 to 180. */
const wrapDeg = (angleDeg) => angleDeg - 360 * Math.round(angleDeg / 360);

/**
 * How a stride goes for a way that lies moveDirectionDeg round from the body's facing (0 ahead, 90 to its left, 180
 * behind): whether it backs up, how far its legs turn toward its way (legsYawDeg, to its left), and the stride's
 * own look. isBackward and legsYawDeg are worked out from the way when left out; a mover gives its own, eased.
 */
function strideDirection(moveDirectionDeg = 0, isBackwardGiven, legsYawDegGiven) {
  const directionDeg = wrapDeg(Number.isFinite(moveDirectionDeg) ? moveDirectionDeg : 0);
  if (directionDeg === 0 && !isBackwardGiven && !legsYawDegGiven) return STRIDE_AHEAD;
  const isBackward = isBackwardGiven ?? Math.abs(directionDeg) > BACKWARD_FROM_DEG;
  // The way against the way the legs step: backing up, they step away from it.
  const steppedDeg = isBackward ? wrapDeg(directionDeg - 180) : directionDeg;
  const legsYawDeg = legsYawDegGiven ?? clamp(steppedDeg * LEGS_TURN_SHARE_NUMBER, -MOST_LEGS_TURN_DEG, MOST_LEGS_TURN_DEG);
  const crabDeg = clamp(Math.round(wrapDeg(steppedDeg - legsYawDeg)), -MOST_CRAB_DEG, MOST_CRAB_DEG);
  const sideNumber = Math.round(SIDE_STEP_COUNT * smooth(Math.abs(steppedDeg) / 80)) / SIDE_STEP_COUNT;
  return { isBackward, legsYawDeg, style: { crabDeg: crabDeg === 0 ? 0 : crabDeg, sideNumber, backNumber: isBackward ? 1 : 0 } };
}
const STRIDE_AHEAD = Object.freeze({ isBackward: false, legsYawDeg: 0, style: AHEAD });

// Multi-entry quantized gait cache per measures: crowds of 30–100+ characters sharing STANDARD_MEASURES walk at many
// speeds and angles without thrashing a single-entry cache (avoiding recomputing the 384-sample hip table every frame).
const resolvedGaits = new WeakMap();
const MAX_GAITS_PER_MEASURES = 96;
let nextGaitSettingsId = 1;
const gaitSettingsIds = new WeakMap();
function gaitSettingsIdOf(settings) {
  let id = gaitSettingsIds.get(settings);
  if (id === undefined) {
    id = nextGaitSettingsId++;
    gaitSettingsIds.set(settings, id);
  }
  return id;
}

/** What a stride is changed by where it goes: firm ground in still air changes nothing. */
const SURE_FOOTING = Object.freeze({ key: "", stepShareNumber: 1, widerM: 0, lowerM: 0, liftM: 0, stickNumber: 0 });
/** A brace's changes to the stride, in steps, so a gust that swells and dies plays strides already worked out. */
const FOOTING_STEP_COUNT = 8;
const footings = new Map();
function footingOf(brace) {
  if (!brace?.isBraced) return SURE_FOOTING;
  const stepBin = Math.round((1 - brace.stepShareNumber) * 24), wideBin = Math.round((brace.widerM / 0.03) * FOOTING_STEP_COUNT), lowBin = Math.round((brace.lowerM / 0.03) * FOOTING_STEP_COUNT);
  const liftBin = Math.round(brace.liftM / 0.02), stickBin = Math.round(brace.stickNumber * 5);
  if (stepBin === 0 && wideBin === 0 && lowBin === 0 && liftBin === 0 && stickBin === 0) return SURE_FOOTING;
  const key = `|${stepBin}|${wideBin}|${lowBin}|${liftBin}|${stickBin}`;
  let footing = footings.get(key);
  if (!footing) {
    footing = Object.freeze({ key, stepShareNumber: 1 - stepBin / 24, widerM: (wideBin * 0.03) / FOOTING_STEP_COUNT, lowerM: (lowBin * 0.03) / FOOTING_STEP_COUNT, liftM: liftBin * 0.02, stickNumber: stickBin / 5 });
    footings.set(key, footing);
  }
  return footing;
}

/**
 * Everything a stride at one speed is made of: how long its cycle is, how much of it each foot is planted, how
 * far the steps reach, and how much the body swings, each a mix of the walk's and the run's settings for the
 * speed. Cached across speeds and stride angles per measures so crowds reuse resolved gaits cleanly.
 */
function gaitAtSpeed(speedMPerSec, settings, measures, style = AHEAD, footing = SURE_FOOTING) {
  let cache = resolvedGaits.get(measures);
  if (!cache) {
    cache = new Map();
    resolvedGaits.set(measures, cache);
  }
  // The settings' own walk and run speeds stay exact, so each lasts what its step and speed say.
  const isOwnSpeed = speedMPerSec === settings.walkSpeedMPerSec || speedMPerSec === settings.runSpeedMPerSec;
  const speedBin = isOwnSpeed ? speedMPerSec * 50 : Math.round(speedMPerSec * 50);
  const crabBin = Math.round(style.crabDeg);
  const sideBin = Math.round(style.sideNumber * 50);
  const backBin = Math.round(style.backNumber * 50);
  const cacheKey = `${gaitSettingsIdOf(settings)}|${speedBin}|${crabBin}|${sideBin}|${backBin}${footing.key}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const qSpeed = isOwnSpeed ? speedMPerSec : speedBin / 50;
  const qStyle = speedBin === 0 && crabBin === 0 && sideBin === 0 && backBin === 0
    ? style
    : { crabDeg: crabBin, sideNumber: sideBin / 50, backNumber: backBin / 50 };
  speedMPerSec = qSpeed;
  style = qStyle;
  const legSizeNumber = measures.legSizePct / 100;
  const longLegsNumber = measures.longLegsNumber ?? 0;
  // A body of another size moves like the default one at the speed that looks the same on its legs.
  const timeScaleNumber = Math.sqrt(legSizeNumber);
  const likeSpeedMPerSec = clamp(speedMPerSec / timeScaleNumber, 0, fastestSpeedMPerSec(settings));
  // Past the fastest the run's own look is made for it sprints: the extra speed is longer strides, hardly quicker ones.
  // Past the fastest sprint, half of any more is quicker steps and half longer ones, so its feet stay planted without leaping.
  const pastRunNumber = Math.max(speedMPerSec / timeScaleNumber / fastestSpeedMPerSec(settings), 1);
  const quickerNumber = Math.min(pastRunNumber, FULL_SPRINT_PAST_RUN_NUMBER) ** -0.06 * Math.max(pastRunNumber / FULL_SPRINT_PAST_RUN_NUMBER, 1) ** -0.5;
  const [walkSpeed, runSpeed] = [settings.walkSpeedMPerSec, settings.runSpeedMPerSec];
  const moveNumber = smooth(likeSpeedMPerSec / (0.45 * walkSpeed));
  const runNumber = smooth((likeSpeedMPerSec - mix(walkSpeed, runSpeed, 0.25)) / ((runSpeed - walkSpeed) * 0.5));
  // How much of a sprint it is: nothing at the run's own speed, all of one at the fastest its look is made for.
  const sprintNumber = runNumber * smooth((likeSpeedMPerSec - runSpeed) / (fastestSpeedMPerSec(settings) - runSpeed));
  // And how much of a flat-out one, past the run's look: leant well over, its knees driving and its arms pumping.
  const flatOutNumber = smooth((pastRunNumber - 1) / (FULL_SPRINT_PAST_RUN_NUMBER - 1)) * (1 - Math.max(style.sideNumber, style.backNumber));
  const walkCycleSec = ((2 * settings.walkStepLengthM) / walkSpeed) * Math.min(Math.sqrt(walkSpeed / Math.max(likeSpeedMPerSec, 0.001)), 1.45);
  const runCycleSec = ((2 * settings.runStepLengthM) / runSpeed) * Math.max((runSpeed / Math.max(likeSpeedMPerSec, 0.001)) ** 0.35, 0.6);
  // A step to the side or backwards is a touch shorter than one ahead, leans less, and swings its arms less.
  const { crabDeg, sideNumber, backNumber } = style;
  const offAheadNumber = Math.max(sideNumber, backNumber);
  const stepShareNumber = (1 - (1 - SIDE_STEP_SHARE_NUMBER) * sideNumber) * (1 - (1 - BACK_STEP_SHARE_NUMBER) * backNumber);
  const rollShareNumber = Math.cos(degrees(crabDeg)) * (1 - 0.5 * backNumber);
  const cycleDurationSec = footing.stepShareNumber * stepShareNumber * timeScaleNumber * quickerNumber * Math.exp(mix(Math.log(walkCycleSec), Math.log(runCycleSec), runNumber));
  const walkGroundNumber = clamp(settings.walkGroundSharePct / 100 + 0.1 * (1 - likeSpeedMPerSec / walkSpeed), 0.51, 0.7);
  const runGroundNumber = clamp((settings.runGroundSharePct / 100) * (runSpeed / Math.max(likeSpeedMPerSec, 0.001)) ** 0.3, 0.18, 0.46);
  const strideM = speedMPerSec * cycleDurationSec;
  // A stride the legs can't cover on the ground is finished in the air: the feet never reach further than the legs do.
  const groundNumber = Math.min(mix(walkGroundNumber, runGroundNumber, runNumber), strideM > 0 ? ((mix(1.2, LONG_LEGS_GROUND_REACH_NUMBER, longLegsNumber) + FLAT_OUT.reach * flatOutNumber) * Math.min(mix(1, SIDE_STEP_REACH_SHARE_NUMBER, sideNumber), mix(1, BACK_STEP_REACH_SHARE_NUMBER, backNumber)) * measures.legLengthM) / strideM : 1);
  const styled = (walkValue, runValue) => mix(walkValue * moveNumber, runValue, runNumber);
  const travelM = strideM * groundNumber;
  const gait = {
    speedMPerSec, settings, measures, style, moveNumber, runNumber, cycleDurationSec, groundNumber, travelM,
    // Stepping off to one side, each foot's travel lies that far round from straight ahead.
    crabSine: Math.sin(degrees(crabDeg)),
    crabCosine: Math.cos(degrees(crabDeg)),
    // A walking foot lands ahead of the body; a running one lands almost under it and pushes off far behind,
    // so the legs reach as far back as forward.
    strikeForwardM: measures.stanceForwardM + travelM * (mix(STRIKE_AHEAD_SHARE.walk, mix(STRIKE_AHEAD_SHARE.run, LONG_LEGS_STRIKE_AHEAD_SHARE, longLegsNumber), runNumber) + FLAT_OUT.strikeAheadShareNumber * flatOutNumber),
    widthM: mix(measures.stanceAcrossM, mix(stepWidthM(settings.walkStepWidthPct, measures), stepWidthM(settings.runStepWidthPct, measures), runNumber), moveNumber) + footing.widerM * legSizeNumber * moveNumber,
    // The toes turn out a little as the body walks, as a person's do, and less as it runs.
    toeOutDeg: mix(STANCE_TOE_OUT_DEG, mix(WALK_TOE_OUT_DEG, RUN_TOE_OUT_DEG, runNumber), moveNumber),
    strikePitchDeg: styled(settings.walkHeelStrikeDeg, settings.runHeelStrikeDeg) * rollShareNumber,
    // Walking, a foot lands on its heel, toes up; running, on its front, heel up, the heel settling after.
    landPitchDeg: mix(-styled(settings.walkHeelStrikeDeg, settings.runHeelStrikeDeg), RUN_LANDING_HEEL_UP_DEG - settings.runHeelStrikeDeg, runNumber) * rollShareNumber,
    // How high the heel stays through the whole stance: sprinting, the body runs on the fronts of its feet.
    heelUpDeg: SPRINT_HEEL_UP_DEG * sprintNumber,
    pushPitchDeg: mix(styled(settings.walkPushOffDeg, settings.runPushOffDeg), Math.max(settings.runPushOffDeg, FLAT_OUT.pushOffDeg), flatOutNumber) * rollShareNumber,
    flatFromNumber: mix(0.18, 0.3, runNumber),
    // The heel stays down late, so the leg behind stays long and reaches back before it bends to push off.
    heelOffNumber: mix(HEEL_OFF_SHARE.walk, HEEL_OFF_SHARE.run, runNumber),
    // Sprinting, the knees drive higher and the feet come through higher under the body.
    liftM: (styled(settings.walkFootLiftM, settings.runFootLiftM) * (1 + SPRINT_LIFT_SHARE_NUMBER * sprintNumber + FLAT_OUT.liftShareNumber * flatOutNumber) + footing.liftM * moveNumber) * legSizeNumber,
    // Stepping over what's deep, the knee may come up past where a run's folds.
    stepOverM: footing.liftM * moveNumber,
    sprintNumber,
    flatOutNumber,
    // The foot is highest before the middle of its swing: sooner in a run, whose heel kicks up behind.
    // Stuck, a foot comes up late: it pulls, and is free.
    liftPeakNumber: mix(0.42, 0.34, runNumber) + 0.06 * flatOutNumber + 0.2 * footing.stickNumber,
    hipsDropM: (styled(settings.walkHipsDropM, settings.runHipsDropM) + footing.lowerM) * legSizeNumber,
    // Walking, the hips are highest over the standing leg; running, lowest there and highest in the air.
    bobM: mix((settings.walkBouncePct / 100) * 0.025 * moveNumber, (-settings.runBouncePct / 100) * 0.035, runNumber) * legSizeNumber,
    // Walking, the hips are highest a little after the body passes over the foot, as the heel lifts to push off.
    bobLate: 0.04 * (1 - runNumber),
    reachNumber: mix(STANDING_REACH_PCT, STRIDE_REACH_PCT, moveNumber) / 100,
    hipTurnDeg: (styled(settings.walkHipTurnDeg, settings.runHipTurnDeg) + FLAT_OUT.hipTurnDeg * flatOutNumber) * (1 - 0.7 * sideNumber),
    hipTiltDeg: styled(settings.walkHipTiltDeg, settings.runHipTiltDeg),
    hipSwayM: styled(settings.walkHipSwayM, settings.runHipSwayM) * legSizeNumber,
    shoulderTurnDeg: styled(settings.walkShoulderTurnDeg, settings.runShoulderTurnDeg) + FLAT_OUT.shoulderTurnDeg * flatOutNumber,
    shoulderRollDeg: styled(settings.walkShoulderRollDeg, settings.runShoulderRollDeg),
    leanDeg: (styled(settings.walkLeanDeg, settings.runLeanDeg) + SPRINT_LEAN_DEG * sprintNumber + FLAT_OUT.leanDeg * flatOutNumber) * (1 - sideNumber) * mix(1, BACK_LEAN_SHARE_NUMBER, backNumber),
    // Off to one side, the lean goes that way, from the waist up.
    sideLeanDeg: (styled(settings.walkLeanDeg, settings.runLeanDeg) + SPRINT_LEAN_DEG * sprintNumber) * SIDE_LEAN_SHARE_NUMBER * sideNumber,
    offAheadNumber,
    sideNumber,
    backNumber,
    armSwingDeg: (styled(settings.walkArmSwingDeg, settings.runArmSwingDeg) + FLAT_OUT.armSwingDeg * flatOutNumber) * mix(1, OFF_AHEAD_ARM_SWING_SHARE_NUMBER, offAheadNumber),
    elbowBendDeg: styled(settings.walkElbowBendDeg, settings.runElbowBendDeg) + FLAT_OUT.elbowBendDeg * flatOutNumber,
    armLag: mix(0.04, 0.07, runNumber),
    headSteadyNumber: settings.headSteadyPct / 100,
    hipsHeightsM: [],
  };
  // The hips ride as high as the settings ask, or, at each moment, as high as lets every planted leg still reach
  // its foot short of straight: whichever is lower. So they rise over the standing leg and sink as the feet spread,
  // and a leg is only as bent as its foot's place makes it. The right leg does half a cycle later what the left does.
  const topM = measures.standingHipsHeightM - gait.hipsDropM;
  // The reach is asked at quarter steps between the samples, so each moment serves the samples on both sides of it
  // and both legs: worked out once each.
  const reachesM = new Float64Array(HIPS_REACH_COUNT).fill(NaN);
  const reachM = (footPhaseNumber) => {
    const reachIndex = Math.round(footPhaseNumber * HIPS_REACH_COUNT) % HIPS_REACH_COUNT;
    if (Number.isNaN(reachesM[reachIndex])) reachesM[reachIndex] = highestHipsM(reachIndex / HIPS_REACH_COUNT, gait) - 0.001 * legSizeNumber;
    return reachesM[reachIndex];
  };
  // Stepping off to one side the two legs no longer mirror each other: the right leg's reach is asked on its own.
  const rightReachesM = crabDeg === 0 ? null : new Float64Array(HIPS_REACH_COUNT).fill(NaN);
  const rightReachM = (footPhaseNumber) => {
    if (!rightReachesM) return reachM(footPhaseNumber);
    const reachIndex = Math.round(footPhaseNumber * HIPS_REACH_COUNT) % HIPS_REACH_COUNT;
    if (Number.isNaN(rightReachesM[reachIndex])) rightReachesM[reachIndex] = highestHipsM(reachIndex / HIPS_REACH_COUNT, gait, -1) - 0.001 * legSizeNumber;
    return rightReachesM[reachIndex];
  };
  const limitsM = new Float64Array(HIPS_SAMPLE_COUNT);
  for (let sampleIndex = 0; sampleIndex < HIPS_SAMPLE_COUNT; sampleIndex += 1) {
    const strideNumber = sampleIndex / HIPS_SAMPLE_COUNT;
    let limitM = topM + hipsBobM(strideNumber, gait);
    // Each sample holds to the tightest reach from halfway back to the one before to halfway on to the next, and a
    // millimetre under it, so the hips between two samples never pull a planted foot off the ground.
    for (let nearIndex = -2; nearIndex <= 2; nearIndex += 1) {
      const nearNumber = (strideNumber + nearIndex / HIPS_REACH_COUNT + 1) % 1;
      if (nearNumber < gait.groundNumber) limitM = Math.min(limitM, reachM(nearNumber));
      const otherNumber = (nearNumber + 0.5) % 1;
      if (otherNumber < gait.groundNumber) limitM = Math.min(limitM, rightReachM(otherNumber));
    }
    limitsM[sampleIndex] = limitM;
  }
  // Never above any limit, and rounded: each limit lets the hips curve away from it no faster than a gentle bend,
  // so they ease down before a leg's tightest moment and ease back up after it instead of bouncing off it.
  const bendM = HIPS_BEND_M * mix(1, RUN_HIPS_BEND_SHARE_NUMBER, runNumber) * legSizeNumber;
  let heightsM = new Float64Array(HIPS_SAMPLE_COUNT);
  let smoothedM = new Float64Array(HIPS_SAMPLE_COUNT);
  let lowestLimitM = Infinity;
  for (let sampleIndex = 0; sampleIndex < HIPS_SAMPLE_COUNT; sampleIndex += 1) lowestLimitM = Math.min(lowestLimitM, limitsM[sampleIndex]);
  for (let sampleIndex = 0; sampleIndex < HIPS_SAMPLE_COUNT; sampleIndex += 1) {
    // The samples on both sides, nearest first: once the bend alone lifts even the lowest limit past the height
    // found, no sample further off can lower it.
    let heightM = limitsM[sampleIndex];
    for (let apartCount = 1; apartCount <= HIPS_SAMPLE_COUNT / 2; apartCount += 1) {
      const bentM = bendM * HIPS_APART_SQUARES[apartCount];
      if (lowestLimitM + bentM >= heightM) break;
      heightM = Math.min(heightM, limitsM[(sampleIndex + apartCount) % HIPS_SAMPLE_COUNT] + bentM, limitsM[(sampleIndex + HIPS_SAMPLE_COUNT - apartCount) % HIPS_SAMPLE_COUNT] + bentM);
    }
    heightsM[sampleIndex] = heightM;
  }
  for (let passIndex = 0; passIndex < Math.round(mix(6, 80, runNumber)); passIndex += 1) {
    for (let sampleIndex = 0; sampleIndex < HIPS_SAMPLE_COUNT; sampleIndex += 1) smoothedM[sampleIndex] = Math.min(limitsM[sampleIndex], (heightsM[(sampleIndex + HIPS_SAMPLE_COUNT - 1) % HIPS_SAMPLE_COUNT] + 2 * heightsM[sampleIndex] + heightsM[(sampleIndex + 1) % HIPS_SAMPLE_COUNT]) / 4);
    const beforeM = heightsM;
    heightsM = smoothedM;
    smoothedM = beforeM;
  }
  gait.hipsHeightsM = heightsM;
  // The one made longest ago goes: characters of thirty sizes each keeping hundreds held more memory than their bodies.
  if (cache.size >= MAX_GAITS_PER_MEASURES) cache.delete(cache.keys().next().value);
  cache.set(cacheKey, gait);
  return gait;
}

/** How long one cycle of two steps takes at a speed, in seconds: advance stridePct by 100 times deltaSec over this. moveDirectionDeg as gaitTiming's. */
export function cycleDurationSec(speedMPerSec, settings = STANDARD_GAIT, measures = STANDARD_MEASURES, moveDirectionDeg = 0) {
  return gaitAtSpeed(speedMPerSec, settings, measures, strideDirection(moveDirectionDeg).style).cycleDurationSec;
}

/**
 * How a speed is moved at: how long a cycle takes, how much of it each foot is planted (groundPct: the left from
 * stridePct 0, the right from 50), how much of the gait is the run's (runPct: 0 walking, 100 running, between
 * them jogging) and how much is moving at all (movePct: 0 standing, 100 from a slow walk up). moveDirectionDeg is
 * where the body goes against the way it faces (0 ahead): a step to the side or backwards is shorter and quicker.
 */
export function gaitTiming(speedMPerSec, settings = STANDARD_GAIT, measures = STANDARD_MEASURES, moveDirectionDeg = 0) {
  const gait = gaitAtSpeed(speedMPerSec, settings, measures, strideDirection(moveDirectionDeg).style);
  return { cycleDurationSec: gait.cycleDurationSec, groundPct: 100 * gait.groundNumber, runPct: 100 * gait.runNumber, movePct: 100 * gait.moveNumber };
}

/** A foot on the ground: its joint's place and the foot's pitch, rolled on its heel (toes up) or on its front (heel up) from where it would lie flat. */
function footOnGround(flatForwardM, pitchDeg, sideX, gait) {
  const { measures } = gait;
  const pivotForwardM = pitchDeg < 0 ? -measures.footHeelBackM : measures.footPivotForwardM;
  const pitchRad = degrees(pitchDeg);
  const alongM = pivotForwardM + measures.ankleHeightM * Math.sin(pitchRad) - pivotForwardM * Math.cos(pitchRad);
  const outRad = degrees(gait.toeOutDeg);
  const positionM = [sideX * (gait.widthM + Math.sin(outRad) * alongM), measures.ankleHeightM * Math.cos(pitchRad) + pivotForwardM * Math.sin(pitchRad), flatForwardM + Math.cos(outRad) * alongM];
  if (gait.crabSine !== 0) {
    // Its travel, ahead of and behind where it stands, lies round toward the side the body goes; the foot still points and rolls the way the legs face.
    const fromStanceM = flatForwardM - measures.stanceForwardM;
    positionM[0] += fromStanceM * gait.crabSine;
    positionM[2] = measures.stanceForwardM + fromStanceM * gait.crabCosine + Math.cos(outRad) * alongM;
  }
  return { positionM, pitchDeg, outDeg: gait.toeOutDeg };
}

/** A planted foot, part of the way through its time on the ground: walking, it lands on its heel, lies flat as the body passes over, and rolls onto its front to push off, its heel rising fastest as it leaves; running, it lands on its front and its heel settles, and sprinting the heel never quite comes down. */
function plantedFoot(stanceNumber, sideX, gait) {
  const pushDeg = gait.pushPitchDeg * Math.max(0, (stanceNumber - gait.heelOffNumber) / (1 - gait.heelOffNumber)) ** 1.6;
  const pitchDeg = stanceNumber < gait.flatFromNumber ? gait.heelUpDeg + (gait.landPitchDeg - gait.heelUpDeg) * (1 - smooth(stanceNumber / gait.flatFromNumber)) : Math.max(gait.heelUpDeg, pushDeg);
  return footOnGround(gait.strikeForwardM - gait.travelM * stanceNumber, pitchDeg, sideX, gait);
}

/** A curve from one value to another as share goes from 0 to 1, leaving and arriving at the given rates of change. */
function eased(from, to, fromRate, toRate, share) {
  const [squaredNumber, cubedNumber] = [share * share, share * share * share];
  return (2 * cubedNumber - 3 * squaredNumber + 1) * from + (cubedNumber - 2 * squaredNumber + share) * fromRate + (3 * squaredNumber - 2 * cubedNumber) * to + (cubedNumber - squaredNumber) * toRate;
}

/**
 * One foot at its own place in the stride (0 to 1): planted for the gait's share of the cycle, the point it touches the
 * ground with moving back at exactly the body's speed, then swung through. It leaves the ground and meets it
 * again moving just as it does planted, so nothing hitches: its heel keeps rising as it lifts, it trails a
 * moment, and it reaches a little past where it lands.
 */
function steppingFoot(footPhase, sideX, gait) {
  if (footPhase < gait.groundNumber) return plantedFoot(footPhase / gait.groundNumber, sideX, gait);
  const { measures } = gait;
  const swingNumber = (footPhase - gait.groundNumber) / (1 - gait.groundNumber);
  // How the foot is moving as it lifts and as it lands, for each share of the swing: the same all through a gait, so kept on it.
  const swingEnds = ((gait.swingEnds ??= {})[sideX] ??= [plantedFoot(1, sideX, gait), plantedFoot(0.999, sideX, gait), plantedFoot(0, sideX, gait), plantedFoot(0.001, sideX, gait)]);
  const [lifting, justBefore, landing, justAfter] = swingEnds;
  const rateNumber = ((1 - gait.groundNumber) / gait.groundNumber) * 1000;
  const along = (axisIndex) => eased(lifting.positionM[axisIndex], landing.positionM[axisIndex], (lifting.positionM[axisIndex] - justBefore.positionM[axisIndex]) * rateNumber, (justAfter.positionM[axisIndex] - landing.positionM[axisIndex]) * rateNumber, swingNumber);
  const pitchDeg = eased(lifting.pitchDeg, landing.pitchDeg, (lifting.pitchDeg - justBefore.pitchDeg) * rateNumber * 0.5, (justAfter.pitchDeg - landing.pitchDeg) * rateNumber, swingNumber);
  const liftNumber = swingNumber / (swingNumber + (gait.liftPeakNumber / (1 - gait.liftPeakNumber)) * (1 - swingNumber));
  // However high the settings lift it, the foot stays well below the hip: the knee folds, never the whole leg.
  const mostHeightM = measures.standingHipsHeightM + measures.hipJointM[1] - (0.62 - Math.min(0.2, gait.stepOverM)) * measures.legLengthM;
  const liftedM = softBelow(along(1) + gait.liftM * Math.sin(Math.PI * liftNumber) ** 2, Math.max(mostHeightM, measures.ankleHeightM), 0.1 * measures.legLengthM);
  // The whole foot clears the ground on its way through, its tip and its heel too.
  const pitchRad = degrees(pitchDeg);
  const clearM = measures.ankleHeightM * Math.cos(pitchRad) + (pitchDeg < 0 ? measures.footHeelBackM : measures.footTipForwardM) * Math.abs(Math.sin(pitchRad)) + 0.008 * (measures.legSizePct / 100) * gait.moveNumber;
  const clearingNumber = smooth(Math.min(swingNumber, 1 - swingNumber) / 0.15);
  // And right as it lifts and lands, before it's clear, the part it stands on never dips under.
  const touchingM = measures.ankleHeightM * Math.cos(pitchRad) + (pitchDeg < 0 ? measures.footHeelBackM : measures.footPivotForwardM) * Math.abs(Math.sin(pitchRad));
  const heightM = Math.max(liftedM + clearingNumber * Math.min(1, gait.moveNumber * 4) * softAbove(clearM - liftedM), touchingM);
  return { positionM: [along(0), heightM, along(2)], pitchDeg, outDeg: gait.toeOutDeg, clearingNumber, bendingNumber: Math.min(smooth(swingNumber / 0.06), smooth((1 - swingNumber) / 0.3)) };
}

/** How the hips turn through the stride: toward the leg that steps, the standing leg's side up, leaning with the speed. */
function hipsTurnAt(strideNumber, gait) {
  return turned(aboutY(degrees(-gait.hipTurnDeg * cycle(strideNumber))), aboutZ(degrees(gait.hipTiltDeg * cycle(strideNumber - gait.groundNumber / 2))), aboutX(degrees(0.35 * gait.leanDeg)));
}

/** How far the hips shift toward the standing foot. */
function hipsSwayM(strideNumber, gait) {
  return gait.hipSwayM * cycle(strideNumber - gait.groundNumber / 2);
}

/** How far out from the middle a foot steps, for a step width: 0 under the hip joint, 100 where it stands, below 0 in toward one line (-100). */
function stepWidthM(stepWidthPct, measures) {
  return stepWidthPct >= 0 ? mix(measures.hipWidthM, measures.stanceAcrossM, stepWidthPct / 100) : measures.hipWidthM * (1 + stepWidthPct / 100);
}

/** How high the hips ride at a place in the stride, between the gait's samples. */
function hipsHeightM(strideNumber, gait) {
  const placeNumber = (((strideNumber % 1) + 1) % 1) * HIPS_SAMPLE_COUNT;
  const sampleIndex = Math.floor(placeNumber);
  return mix(gait.hipsHeightsM[sampleIndex % HIPS_SAMPLE_COUNT], gait.hipsHeightsM[(sampleIndex + 1) % HIPS_SAMPLE_COUNT], placeNumber - sampleIndex);
}

/** How far the hips rise and fall, twice a cycle. */
function hipsBobM(strideNumber, gait) {
  return gait.bobM * cycle(2 * (strideNumber - gait.groundNumber / 2 - gait.bobLate));
}

/** The highest the hips can be at a place in a foot's time on the ground (the left's, or with sideX -1 the right's) with the leg still reaching it, short of straight. */
function highestHipsM(footPhaseNumber, gait, sideX = 1) {
  const { measures } = gait;
  const foot = plantedFoot(Math.min(footPhaseNumber / gait.groundNumber, 1), sideX, gait);
  // The right foot is this far through its time down half a cycle after the left is.
  const strideNumber = sideX > 0 ? footPhaseNumber : footPhaseNumber + 0.5;
  const hipJoint = rotatePoint(hipsTurnAt(strideNumber, gait), sideX > 0 ? measures.offsetsM.left_upper_leg : measures.offsetsM.right_upper_leg);
  const acrossM = foot.positionM[0] - hipsSwayM(strideNumber, gait) - hipJoint[0];
  const forwardM = foot.positionM[2] - measures.hipsForwardM - hipJoint[2];
  return foot.positionM[1] - hipJoint[1] + Math.sqrt(Math.max((gait.reachNumber * measures.legLengthM) ** 2 - acrossM ** 2 - forwardM ** 2, 0));
}

/** How the arms hang, standing: where a body's arms are made to lie. */
const RELAXED_ARM_DOWN_DEG = 90 - IDLE_ARM_OUT_DEG;

/**
 * The pose of a character moving along the ground at a speed, stridePct of the way through its stride (0 to 100): 0 is
 * the left foot landing, 50 the right. At speed 0 it stands, breathing; idlePct (0 to 100) is where it is in
 * that. dipPct (0 to 100) sinks it as a landing does. leanDeg leans it to its left (below zero, its right) from the feet up, as a turn does, and
 * forwardLeanDeg forward (below zero, back), as speeding up and slowing down do. Advance stridePct by 100 times deltaSec over cycleDurationSec(speed).
 *
 * moveDirectionDeg is where it goes against the way it faces (0 ahead, 90 to its left, 180 or -180 behind): its feet
 * travel that way exactly, so it steps off to the side with a stride made for it, its legs turned part of the way
 * toward where it goes and its chest still facing ahead, and past sideways it backs up (play stridePct backwards
 * then). Answers { hipsPositionM, rotations }: where the hips are, in metres, and each bone's own rotation, [x, y, z, w].
 */
export function movingPose(given = {}) {
  const parts = movingParts(given);
  return solvePose(parts.description, parts.measures);
}

/** The furthest a foot out of reach draws the hips down, on the default body's legs: further, the foot comes up off the ground. */
const MOST_HIPS_DROP_M = 0.025;
/** How quickly the hips follow a foot left out of reach, down and back up, so a run never jolts as it lets go of one. */
const HIPS_DROP_FOLLOW_PER_SEC = 30;
const HIPS_RISE_FOLLOW_PER_SEC = 18;
/** Braced, the hips may sink this much further: the knees give under a body leant over. */
const BRACED_HIPS_DROP_M = 0.045;
const mostHipsDropM = (brace) => MOST_HIPS_DROP_M + (brace?.isBraced ? BRACED_HIPS_DROP_M : 0);
/** How much of the way a body leaning from its feet would carry its hips they go, braced. */
const BRACE_SHIFT_SHARE_NUMBER = 0.62;
/** An arm up before the face: the elbow high and ahead, the forearm across the brow. */
const SHIELD_ARM = { down: 38, forward: 84, bend: 112, inward: 0, wrist: 0 };
/** An arm as a brace has it: held in closer against a wind, and up before the face in a storm. */
function bracedArm(arm, sideX, brace) {
  if (!brace?.isBraced) return arm;
  const { tuckNumber } = brace, shieldNumber = smooth(brace.shieldNumbers[sideX > 0 ? "left" : "right"]);
  arm.forward = mix(arm.forward, arm.forward * 0.7 + 14, tuckNumber);
  arm.bend = mix(arm.bend, Math.max(arm.bend, 58), tuckNumber);
  arm.inward = mix(arm.inward ?? 0, 18, tuckNumber);
  // Out to the sides for balance through what's deep, and up out of the water.
  const { balanceNumber, armsUpNumber, flungNumber } = brace;
  if (flungNumber > 0) {
    // Flung up and out by a blast, the one across from the free leg higher.
    arm.down = mix(arm.down, sideX > 0 ? -22 : -4, flungNumber);
    arm.forward = mix(arm.forward, 22, flungNumber);
    arm.bend = mix(arm.bend, 62, flungNumber);
    arm.inward = mix(arm.inward ?? 0, -10, flungNumber);
  }
  if (balanceNumber > 0) {
    arm.down = mix(arm.down, 38, 0.6 * balanceNumber);
    arm.bend = mix(arm.bend, 48, 0.5 * balanceNumber);
  }
  if (armsUpNumber > 0) {
    arm.down = mix(arm.down, 6, armsUpNumber);
    arm.forward = mix(arm.forward, 0.6 * arm.forward + 30, armsUpNumber);
    arm.bend = mix(arm.bend, 74, armsUpNumber);
    arm.inward = mix(arm.inward ?? 0, 10, armsUpNumber);
  }
  if (shieldNumber > 0) for (const name of ["down", "forward", "bend", "inward", "wrist"]) arm[name] = mix(arm[name] ?? 0, SHIELD_ARM[name], shieldNumber * 0.94);
  return arm;
}
/** A brace over a pose that isn't a stride's (in the air, on a ladder, on a seat): its back, head and arms, by shareNumber. Answers a new pose. */
function bracedPose(pose, brace, shareNumber) {
  if (!brace.isBraced || shareNumber <= 0) return pose;
  const lean = turned(aboutZ(degrees(-0.5 * brace.leftDeg * shareNumber)), aboutX(degrees((0.5 * brace.forwardDeg + 0.5 * brace.curlDeg) * shareNumber)));
  const rotations = { ...pose.rotations };
  rotations.spine = multiplyRotations(lean, rotations.spine ?? NO_ROTATION);
  rotations.chest = multiplyRotations(lean, rotations.chest ?? NO_ROTATION);
  rotations.head = turned(aboutY(degrees(brace.headTurnDeg * shareNumber)), aboutX(degrees(brace.headDownDeg * shareNumber)), rotations.head ?? NO_ROTATION);
  return { hipsPositionM: pose.hipsPositionM, rotations };
}

/** How far the hardest landing sinks the hips, on the default body's legs. */
const LANDING_DEPTH_M = 0.13;
/** How much of a lean forward or back the hips' place takes, as a share of the way a body leaning from its feet would carry them. */
const LEAN_SHIFT_SHARE_NUMBER = 0.4;

/**
 * The hips no higher than lets both legs reach their feet, short of straight, and never more than mostDropM lower
 * than they were: past that the leg comes off the ground instead, so a foot left behind never drags the body down.
 */
function hipsWithinReach(hipsPositionM, hipsRotation, feet, measures, reachNumber = STRIDE_REACH_PCT / 100, mostDropM = Infinity) {
  let heightM = hipsPositionM[1];
  for (const { side } of SIDES) {
    const joint = rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]);
    const footM = feet[side].positionM;
    const [acrossM, forwardM] = [footM[0] - hipsPositionM[0] - joint[0], footM[2] - hipsPositionM[2] - joint[2]];
    heightM = Math.min(heightM, footM[1] - joint[1] + Math.sqrt(Math.max((reachNumber * measures.legLengthM) ** 2 - acrossM ** 2 - forwardM ** 2, 0)));
  }
  return heightM === hipsPositionM[1] ? hipsPositionM : [hipsPositionM[0], Math.max(heightM, hipsPositionM[1] - mostDropM), hipsPositionM[2]];
}

/**
 * movingPose's pose before its legs are solved: what solvePose takes (description), with the stride's gait. stance
 * (createStance's answer) stands it on feet of its own: where they were left, wherever the body has turned since.
 */
function movingParts({ speedMPerSec = 0, stridePct = 0, idlePct = 0, dipPct = 0, leanDeg: sideLeanDeg = 0, forwardLeanDeg = 0, moveDirectionDeg = 0, isBackward, legsYawDeg: legsYawDegGiven, stance = null, brace = null, settings = STANDARD_GAIT, measures = STANDARD_MEASURES } = {}) {
  const direction = stance ? STRIDE_AHEAD : strideDirection(moveDirectionDeg, isBackward, legsYawDegGiven);
  const gait = gaitAtSpeed(stance ? 0 : speedMPerSec, settings, measures, direction.style, footingOf(brace));
  const strideNumber = stridePct / 100 - Math.floor(stridePct / 100);
  const stillNumber = 1 - gait.moveNumber;
  const breathDeg = wave(idlePct / 100) * settings.idleBreathDeg * stillNumber;
  const driftDeg = wave(idlePct / 100 + 0.2) * settings.idleSwayDeg * stillNumber;
  const dipNumber = clamp(dipPct / 100, 0, 1);
  // How far the hips are turned as a whole toward where the body goes (or, standing, toward where its feet point): the trunk turns back, so the chest faces ahead.
  const legsYawDeg = stance ? stance.hipsYawDeg : direction.legsYawDeg;

  const hipsTurn = hipsTurnAt(strideNumber, gait);
  const hipsYawDeg = -gait.hipTurnDeg * cycle(strideNumber);
  const hipsTiltDeg = gait.hipTiltDeg * cycle(strideNumber - gait.groundNumber / 2);
  // The shoulders turn against the hips, the arm opposite the stepping leg coming forward; the head stays looking ahead.
  const chestYawDeg = gait.shoulderTurnDeg * cycle(strideNumber - 0.02);
  const trunkYawDeg = chestYawDeg - hipsYawDeg - legsYawDeg;
  const { leanDeg, headSteadyNumber } = gait;
  // How much of its way is to its left (below zero, its right), by how far its legs have come round toward it.
  const sideShareNumber = clamp(legsYawDeg / MOST_LEGS_TURN_DEG, -1, 1) * (direction.isBackward ? -1 : 1);
  const [wayLeanDeg, wayForwardDeg] = [gait.sideLeanDeg * sideShareNumber, direction.isBackward ? 0 : gait.sideLeanDeg * (1 - Math.abs(sideShareNumber))];

  const arm = (sideX) => {
    const forwardNumber = -sideX * cycle(strideNumber - gait.armLag);
    // The forearm follows the upper arm a moment later, and the hand trails the forearm: it lies back as the arm comes on, and forward as it goes.
    const forearmNumber = -sideX * cycle(strideNumber - gait.armLag - mix(0.05, 0.025, gait.runNumber));
    const handNumber = -sideX * wave(strideNumber - gait.armLag - 0.06);
    // How far the arm is ahead of the body, and how far behind: each nothing on the other side, with a soft corner between.
    const [aheadNumber, behindNumber] = [0.5 * (forearmNumber + Math.sqrt(forearmNumber ** 2 + 0.01)), 0.5 * (-forearmNumber + Math.sqrt(forearmNumber ** 2 + 0.01))];
    return bracedArm({
      // Running, the elbow that drives back stands out from the hip. Sinking, the arms go out and back to catch the balance.
      down: mix(RELAXED_ARM_DOWN_DEG - gait.runNumber * (7 + 9 * behindNumber + OFF_AHEAD_ARM_OUT_DEG * gait.offAheadNumber), 44, dipNumber),
      // The arms hang plumb however far the body leans, and swing about there.
      // The arm swings further back than forward, as a person's does, most of all walking.
      forward: mix(gait.armSwingDeg * forwardNumber * (forwardNumber > 0 ? 0.8 : mix(1.35, 1.15, gait.runNumber)) - 0.8 * (leanDeg + wayForwardDeg) - BACKING_ARM_BACK_DEG * gait.backNumber * gait.runNumber + sideX * driftDeg, -26, dipNumber),
      // The elbow closes a little as the hand comes up in front and opens as it goes behind, so the hand reaches back past the hip (running, only a little: the elbow drives back, not the hand); a walk's, carried almost straight, closes more.
      // Running, the forearm closes further as it comes up, and turns in, so the hand rises toward the chest instead of reaching ahead.
      bend: mix(gait.elbowBendDeg * (1 + mix(0.08, 0.3 - 0.35 * gait.sideNumber, gait.runNumber) * aheadNumber - mix(0.8, 0.2, gait.runNumber) * behindNumber) + 14 * gait.moveNumber * (1 - gait.runNumber) * aheadNumber, 38, dipNumber),
      inward: 26 * gait.runNumber * (1 - 0.6 * gait.flatOutNumber) * (1 - 0.85 * gait.sideNumber - 0.4 * gait.backNumber * (1 - gait.sideNumber)) * smooth(aheadNumber),
      wrist: mix(9, 14, gait.runNumber) * gait.moveNumber * handNumber * (1 - dipNumber),
      // The shoulders rock with the step against the hips: the one coming forward rises over the leg that swings, the other dips.
      liftDeg: -sideX * gait.shoulderRollDeg * cycle(strideNumber - 0.02) * (1 - dipNumber),
    }, sideX, brace);
  };
  let hipsPositionM = [hipsSwayM(strideNumber, gait), hipsHeightM(strideNumber, gait) - LANDING_DEPTH_M * (measures.legSizePct / 100) * dipNumber, measures.hipsForwardM - 0.025 * (measures.legSizePct / 100) * dipNumber];
  let hipsRotation = turned(aboutZ(degrees(-sideLeanDeg)), hipsTurn, aboutX(degrees(13 * dipNumber)));
  // A foot in the air comes through with its knee bent: where its path would straighten the leg, it's drawn in toward the hip.
  const foot = (footPhase, side, sideX) => {
    const stepping = steppingFoot(footPhase, sideX, gait);
    if (stepping.clearingNumber === undefined) return stepping;
    const hipJoint = add(hipsPositionM, rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]));
    const toFoot = subtract(stepping.positionM, hipJoint);
    const reachM = lengthOf(toFoot);
    const mostReachM = (mix(LANDING_REACH_PCT, SWING_REACH_PCT, stepping.bendingNumber) / 100) * measures.legLengthM;
    const bentReachM = mix(reachM, softBelow(reachM, mostReachM, 0.004 * measures.legLengthM), gait.moveNumber);
    return { ...stepping, positionM: add(hipJoint, scale(toFoot, bentReachM / reachM)) };
  };
  let feet = stance ? stance.feet : { left: foot(strideNumber, "left", 1), right: foot((strideNumber + 0.5) % 1, "right", -1) };
  if (stance) hipsPositionM = [hipsPositionM[0] + stance.hipsShiftM[0], hipsPositionM[1], hipsPositionM[2] + stance.hipsShiftM[1]];
  if (legsYawDeg !== 0) {
    // The stride is made facing the way the legs do, then turned as a whole to where they point.
    const legsTurn = aboutY(degrees(legsYawDeg));
    hipsRotation = multiplyRotations(legsTurn, hipsRotation);
    if (!stance) {
      hipsPositionM = rotatePoint(legsTurn, hipsPositionM);
      feet = { left: { ...feet.left, positionM: rotatePoint(legsTurn, feet.left.positionM), yawDeg: legsYawDeg }, right: { ...feet.right, positionM: rotatePoint(legsTurn, feet.right.positionM), yawDeg: legsYawDeg } };
    }
  }
  if (forwardLeanDeg !== 0) {
    // Leaning into a start and back against a stop, from the feet up: the hips tip and go with it, the feet stay.
    hipsRotation = multiplyRotations(aboutX(degrees(forwardLeanDeg)), hipsRotation);
    hipsPositionM = [hipsPositionM[0], hipsPositionM[1], hipsPositionM[2] + LEAN_SHIFT_SHARE_NUMBER * measures.standingHipsHeightM * Math.sin(degrees(forwardLeanDeg))];
  }
  if (brace?.isBraced) {
    // Braced against what pushes, from the feet up: the whole body goes over toward it, the hips with it, the feet stay under.
    hipsRotation = multiplyRotations(turned(aboutZ(degrees(-brace.leftDeg)), aboutX(degrees(brace.forwardDeg))), hipsRotation);
    const shiftM = BRACE_SHIFT_SHARE_NUMBER * measures.standingHipsHeightM;
    hipsPositionM = [hipsPositionM[0] + shiftM * Math.sin(degrees(brace.leftDeg)), hipsPositionM[1], hipsPositionM[2] + shiftM * Math.sin(degrees(brace.forwardDeg))];
  }
  // The back leans in the hips' own axes, which the legs have turned.
  const legsRad = degrees(legsYawDeg), spineLean = [wayLeanDeg * Math.cos(legsRad) - wayForwardDeg * Math.sin(legsRad), wayForwardDeg * Math.cos(legsRad) + wayLeanDeg * Math.sin(legsRad)];
  // Leant into a wind the head still looks where it goes, over the arm, less what it hangs down behind it.
  const curlDeg = brace?.curlDeg ?? 0, headDownDeg = brace ? brace.headDownDeg - 0.75 * (brace.forwardDeg + brace.curlDeg) : 0;
  const wantedHipsHeightM = hipsPositionM[1];
  if (stance || forwardLeanDeg !== 0 || brace?.isBraced) hipsPositionM = hipsWithinReach(hipsPositionM, hipsRotation, feet, measures, STRIDE_REACH_PCT / 100, mostHipsDropM(brace) * (measures.legSizePct / 100));
  return {
    gait,
    measures,
    // How far the hips came down for the legs to reach the feet.
    reachDropM: wantedHipsHeightM - hipsPositionM[1],
    description: {
      hipsPositionM,
      hipsRotation,
      spineRotation: turned(aboutY(degrees(0.4 * trunkYawDeg)), aboutZ(degrees(-0.6 * hipsTiltDeg - 0.55 * spineLean[0])), aboutX(degrees(0.55 * spineLean[1] + 0.35 * leanDeg + 0.67 * breathDeg + 8 * dipNumber + 0.45 * curlDeg))),
      chestRotation: turned(aboutY(degrees(0.6 * trunkYawDeg)), aboutZ(degrees(-0.3 * hipsTiltDeg - 0.45 * wayLeanDeg)), aboutX(degrees(0.45 * wayForwardDeg + 0.3 * leanDeg + breathDeg + 5 * dipNumber + 0.55 * curlDeg))),
      neckRotation: aboutX(degrees(-0.4 * leanDeg * headSteadyNumber - 0.5 * forwardLeanDeg * headSteadyNumber + 0.4 * headDownDeg)),
      headRotation: turned(aboutY(degrees(-headSteadyNumber * chestYawDeg + driftDeg + (brace?.headTurnDeg ?? 0))), aboutZ(degrees(-0.1 * hipsTiltDeg * headSteadyNumber + (0.5 * sideLeanDeg + 0.8 * wayLeanDeg + 0.6 * (brace?.leftDeg ?? 0)) * headSteadyNumber)), aboutX(degrees(-0.8 * wayForwardDeg * headSteadyNumber - 0.6 * leanDeg * headSteadyNumber - 1.3 * breathDeg - 8 * dipNumber + 0.6 * headDownDeg))),
      arms: { left: arm(1), right: arm(-1) },
      feet,
    },
  };
}

/** Where a pose's feet are, as solvePose takes feet: each foot's joint, how far its toes are turned to the body's left (yawDeg) and its pitch. */
export function poseFeet(pose, measures = STANDARD_MEASURES) {
  const joints = poseJoints(pose, measures);
  const feet = {};
  for (const { side } of SIDES) {
    const { positionM, rotation } = joints[`${side}_foot`];
    const forward = rotatePoint(rotation, [0, 0, 1]);
    feet[side] = { positionM, yawDeg: (Math.atan2(forward[0], forward[2]) * 180) / Math.PI, pitchDeg: (Math.asin(clamp(-forward[1], -1, 1)) * 180) / Math.PI };
  }
  return feet;
}

/** Falling faster than the first, the body pitches over and its arms and legs fight the air; wholly by the second. */
const PLUNGE_FROM_M_PER_SEC = 9;
const PLUNGE_FULL_M_PER_SEC = 17;

/**
 * The pose of a character in the air. riseSpeedMPerSec is how fast it's going up (below zero, coming down): it
 * springs up off one leg with the other knee driving, tucks both over the top, and reaches down for the ground as it
 * falls; falling fast, it pitches over, arms and legs going. fallingPct (0 to 100) says how far from rising to falling
 * the pose is, when it isn't the speed's own. splitPct (0 to 100) makes it a running leap, one leg reaching ahead and
 * the other trailing, the left ahead when isLeftAhead. hopPct makes it a hop, both knees tucked quickly up and the arms
 * kept in; leapPct a leap with all it has, stretched long off the ground, arched open over the top and reaching for the
 * ground after it (0 to 100 each; at most one of them whole). driftPct (0 to 100, round and round) keeps it alive while it hangs.
 */
export function airPose({ riseSpeedMPerSec = 0, fallingPct, splitPct = 0, hopPct = 0, leapPct = 0, isLeftAhead = true, driftPct = 0, settings = STANDARD_GAIT, measures = STANDARD_MEASURES } = {}) {
  const [hopNumber, leapNumber] = [clamp(hopPct / 100, 0, 1), clamp(leapPct / 100, 0, 1)];
  const legSizeNumber = measures.legSizePct / 100;
  const fallingNumber = Number.isFinite(fallingPct) ? clamp(fallingPct / 100, 0, 1) : fallingShare(riseSpeedMPerSec);
  const splitNumber = clamp(splitPct / 100, 0, 1);
  const plungeNumber = fallingNumber * smooth((-riseSpeedMPerSec - PLUNGE_FROM_M_PER_SEC) / (PLUNGE_FULL_M_PER_SEC - PLUNGE_FROM_M_PER_SEC));
  // From the spring (0) over the top (both knees up) to the fall (1).
  const topNumber = Math.sin(Math.PI * fallingNumber);
  const through = (rising, top, falling) => mix(rising, falling, fallingNumber) + (top - (rising + falling) / 2) * topNumber;
  const leadSideX = isLeftAhead ? 1 : -1;
  const widthM = mix(measures.hipWidthM, measures.stanceAcrossM, mix(mix(0.4, 1, fallingNumber), 0.3, splitNumber));
  const foot = (sideX) => {
    const isLead = sideX === leadSideX;
    const pedalNumber = wave(driftPct / 100 + (isLead ? 0 : 0.5)), circleNumber = cycle(driftPct / 100 + (isLead ? 0 : 0.5));
    const stirM = mix(0.01, 0.05, plungeNumber) * fallingNumber;
    // Standing, the knee that leads comes up in front; running, it reaches ahead and the leg that pushed off trails behind, its heel up.
    let [upM, forwardM, pitchDeg] = isLead
      ? [mix(through(0.13, 0.19, 0.1), through(0.17, 0.17, 0.07), splitNumber), mix(through(0.06, 0.05, 0.06), through(0.15, 0.2, 0.15), splitNumber), mix(through(24, 20, 14), through(12, 4, -4), splitNumber)]
      : [mix(through(0.01, 0.15, 0.048), through(0.05, 0.16, 0.12), splitNumber), mix(through(-0.05, -0.06, -0.05), through(-0.22, -0.23, -0.14), splitNumber), mix(through(48, 42, 24), through(66, 72, 46), splitNumber)];
    // A hop: both feet snap up under it, close together. A leap: standing, one knee drives and the other leg stays long behind it, then both hang back
    // from the arch and swing ahead to land; running, the legs open as wide as they go.
    const hopped = [mix(through(0.1, 0.17, 0.05), isLead ? through(0.14, 0.2, 0.05) : through(0.1, 0.19, 0.1), splitNumber), mix(through(-0.03, 0.02, 0.03), isLead ? through(0.07, 0.06, 0.07) : through(-0.09, -0.04, -0.03), splitNumber), mix(through(40, 26, 8), isLead ? through(18, 10, 4) : through(56, 44, 26), splitNumber)];
    const leapt = isLead
      ? [mix(through(0.21, 0.12, 0.09), through(0.22, 0.22, 0.1), splitNumber), mix(through(0.11, -0.05, 0.13), through(0.2, 0.29, 0.23), splitNumber), mix(through(30, 52, -4), through(22, 12, -10), splitNumber)]
      : [mix(through(-0.03, 0.16, 0.05), through(0.06, 0.2, 0.17), splitNumber), mix(through(-0.09, -0.16, 0.06), through(-0.29, -0.31, -0.2), splitNumber), mix(through(66, 70, 4), through(74, 80, 54), splitNumber)];
    [upM, forwardM, pitchDeg] = [upM, forwardM, pitchDeg].map((value, index) => value + (hopped[index] - value) * hopNumber + (leapt[index] - value) * leapNumber);
    return { positionM: [sideX * widthM, measures.ankleHeightM + (upM + stirM * pedalNumber) * legSizeNumber, measures.stanceForwardM + (forwardM + stirM * 1.4 * circleNumber - 0.05 * plungeNumber) * legSizeNumber], pitchDeg: pitchDeg + 14 * plungeNumber, outDeg: (STANCE_TOE_OUT_DEG / 2) * (1 - splitNumber) };
  };
  // The arms throw it up, float out over the top, and come up and out for balance as it falls. Running, the arm across
  // from the leading leg reaches ahead and the other drives back; plunging, they go round and round.
  const arm = (sideX) => {
    const isAhead = sideX !== leadSideX;
    const turnNumber = driftPct / 100 + (sideX > 0 ? 0 : 0.5);
    const [stirDownDeg, stirForwardDeg] = [mix(3, 24, plungeNumber) * fallingNumber * wave(turnNumber), mix(3, 34, plungeNumber) * fallingNumber * cycle(turnNumber)];
    const own = [mix(through(-30, 2, -10), isAhead ? through(20, 14, 0) : through(36, 14, -8), splitNumber), mix(through(30, 6, 2), isAhead ? through(58, 40, 14) : through(-58, -36, -8), splitNumber), mix(through(44, 30, 34), isAhead ? through(58, 40, 34) : through(62, 40, 32), splitNumber), through(-14, 6, -16)];
    const hopped = [mix(through(66, 58, 50), isAhead ? through(66, 62, 52) : through(68, 62, 50), splitNumber), mix(through(26, 14, 8), isAhead ? through(38, 26, 14) : through(-34, -22, -8), splitNumber), mix(through(74, 66, 48), 78, splitNumber), through(0, 4, -10)];
    const leapt = [mix(through(-58, -24, -22), isAhead ? through(-8, -22, -14) : through(24, -6, -20), splitNumber), mix(through(52, -22, 40), isAhead ? through(86, 58, 26) : through(-66, -52, -16), splitNumber), mix(through(14, 16, 22), isAhead ? through(26, 14, 24) : through(34, 16, 22), splitNumber), through(-20, 14, -22)];
    const [down, forward, bend, wrist] = own.map((value, index) => value + (hopped[index] - value) * hopNumber + (leapt[index] - value) * leapNumber);
    return { down: down - 14 * plungeNumber + stirDownDeg, forward: forward + stirForwardDeg, bend: bend - 8 * plungeNumber, wrist };
  };
  const leanDeg = settings.runLeanDeg * splitNumber;
  const [hipsPitchDeg, spinePitchDeg, chestPitchDeg] = [through(2, 9, 2) + hopNumber * through(3, 3, 1) + leapNumber * mix(through(-6, -14, 4), through(-2, -6, 2), splitNumber) + 0.6 * leanDeg + 16 * plungeNumber, through(-6, 7, 0) + hopNumber * through(11, 3, 2) + leapNumber * through(-3, -17, 5) + 0.25 * leanDeg + 5 * plungeNumber, through(-7, 5, 0) + hopNumber * through(10, 2, 1) + leapNumber * through(-3, -15, 4) + 0.15 * leanDeg + 3 * plungeNumber];
  // Leaping, the shoulders turn toward the leading leg, the hips against them.
  const twistDeg = leadSideX * splitNumber * through(14, 9, 3) * (1 - 0.5 * hopNumber + 0.7 * leapNumber);
  return solvePose(
    {
      hipsPositionM: [0, measures.standingHipsHeightM + through(0.045, 0.02, 0) * legSizeNumber, measures.hipsForwardM],
      hipsRotation: turned(aboutY(degrees(-0.5 * twistDeg)), aboutX(degrees(hipsPitchDeg))),
      spineRotation: turned(aboutY(degrees(0.6 * twistDeg)), aboutX(degrees(spinePitchDeg))),
      chestRotation: turned(aboutY(degrees(0.7 * twistDeg)), aboutX(degrees(chestPitchDeg))),
      // The head takes back most of the body's tilt: it looks up where it's going, ahead over the top, and down at the ground it falls to.
      headRotation: turned(aboutY(degrees(-0.8 * twistDeg)), aboutX(degrees(-(hipsPitchDeg + spinePitchDeg + chestPitchDeg) + through(-9, 0, 9) + 4 * plungeNumber))),
      arms: { left: arm(1), right: arm(-1) },
      feet: { left: foot(1), right: foot(-1) },
    },
    measures,
  );
}

/** How far into its falling pose a body going up this fast is, 0 rising to 1 falling. */
function fallingShare(riseSpeedMPerSec) {
  return smooth((2 - riseSpeedMPerSec) / 4);
}

/** Pushing off the ground: from a crouch (pushPct 0) to a full stretch (pushPct 100), toes pointing, arms thrown up. */
export function jumpPose({ pushPct = 0, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const pushNumber = smooth(pushPct / 100);
  const foot = (sideX) => ({ positionM: [sideX * measures.stanceAcrossM, measures.ankleHeightM + 0.05 * legSizeNumber * pushNumber, measures.stanceForwardM + 0.01 * legSizeNumber * pushNumber], pitchDeg: 34 * pushNumber, outDeg: STANCE_TOE_OUT_DEG });
  const arm = { down: mix(66, -18, pushNumber), forward: mix(-34, 34, pushNumber), bend: mix(34, 30, pushNumber) };
  return solvePose(
    {
      hipsPositionM: [0, measures.standingHipsHeightM + mix(-0.11, 0.045, pushNumber) * legSizeNumber, measures.hipsForwardM + mix(-0.03, 0, pushNumber) * legSizeNumber],
      hipsRotation: aboutX(degrees(mix(14, -2, pushNumber))),
      spineRotation: aboutX(degrees(mix(9, -3, pushNumber))),
      chestRotation: aboutX(degrees(mix(6, -3, pushNumber))),
      // Crouched it looks a little down; stretched up, the head takes back the body's lean back and looks ahead.
      headRotation: aboutX(degrees(mix(-14, 8, pushNumber))),
      arms: { left: arm, right: arm },
      feet: { left: foot(1), right: foot(-1) },
    },
    measures,
  );
}

/** How far a landing has sunk (0 to 100), landingPct of the way through it (0 to 100): quickly down, then slowly back up to standing. */
export function landingDipPct(landingPct) {
  return 100 * (landingPct < 30 ? smooth(landingPct / 30) : 1 - smooth((landingPct - 30) / 70));
}

// ---- Off its feet: swimming, climbing, sitting, lying down, and a hand that holds ----

/** How an arm's three bones turn for its angles: what solvePose gives an arm. */
function armRotations(sideX, arm) {
  const liftDeg = arm.liftDeg ?? 0;
  return {
    shoulder: aboutZ(degrees(sideX * liftDeg)),
    upper: turned(aboutX(degrees(-arm.forward)), aboutZ(degrees(-sideX * (arm.down + liftDeg))), aboutX(degrees(arm.inward ?? 0))),
    lower: aboutY(degrees(-sideX * arm.bend)),
  };
}

/**
 * The pose of a character in water, one moment of a stroke: strokePct (0 to 100, round and round) is where it is in it.
 * strokeName is one of SWIM_STROKE_NAMES (swim.js); left out, swimPct (0 to 100) says how much it swims, from treading
 * water upright to a breaststroke. pitchDeg is how steeply its way rises (below zero, dives), and yawDeg how far round
 * to the body's left it goes. A mover picks the strokes itself and goes from one to another.
 */
export function swimPose({ strokeName, swimPct = 0, strokePct = 0, pitchDeg = 0, yawDeg = 0, measures = STANDARD_MEASURES } = {}) {
  if (strokeName !== undefined && !SWIM_STROKE_NAMES.includes(strokeName)) throw new SkeletonError("unknown_stroke", `There's no stroke "${strokeName}".`, "strokeName", `Use one of: ${SWIM_STROKE_NAMES.join(", ")}.`);
  const poseOf = (name) => strokePose({ strokeName: name, strokePct, pitchDeg: clamp(pitchDeg, -90, 90), yawDeg, measures });
  if (strokeName !== undefined) return poseOf(strokeName);
  const swimNumber = smooth(swimPct / 100);
  if (swimNumber <= 0) return poseOf("treading");
  return swimNumber >= 1 ? poseOf("breaststroke") : mixPoses(poseOf("treading"), poseOf("breaststroke"), swimNumber);
}

/**
 * The pose of a character sitting: the body's own place is the seat under it (the top of what it sits on), its
 * thighs along the seat, its shins hanging over the front, its hands on its thighs. idlePct (0 to 100) is where it
 * is in its breathing.
 */
export function sitPose({ idlePct = 0, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const breathDeg = 1.2 * wave(idlePct / 100);
  const hipsPositionM = [0, 0.075 * legSizeNumber - measures.hipJointM[1], measures.hipsForwardM - 0.06 * legSizeNumber];
  const foot = (sideX) => ({ positionM: [sideX * measures.hipWidthM * 1.25, hipsPositionM[1] + measures.hipJointM[1] - measures.lowerLegLengthM * 0.97, hipsPositionM[2] + measures.hipJointM[2] + measures.upperLegLengthM * 0.99], pitchDeg: 6, outDeg: 5 });
  const arm = { down: 80, forward: 34, bend: 46, inward: 14 };
  return solvePose(
    {
      hipsPositionM,
      hipsRotation: aboutX(degrees(-7)),
      spineRotation: aboutX(degrees(5 + 0.67 * breathDeg)),
      chestRotation: aboutX(degrees(3 + breathDeg)),
      headRotation: aboutX(degrees(-1 - 1.3 * breathDeg)),
      arms: { left: arm, right: arm },
      feet: { left: foot(1), right: foot(-1) },
    },
    measures,
  );
}

/** The pose of a character that has gone down: on its back on the ground, its arms out, its legs a little apart. */
export function downPose({ measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const hipsRotation = aboutX(degrees(-86));
  const hipsPositionM = [0, 0.1 * legSizeNumber, measures.hipsForwardM + 0.1 * legSizeNumber];
  const kneeForward = rotatePoint(hipsRotation, [0, 0, 1]);
  const foot = (side, sideX) => {
    const hipJoint = add(hipsPositionM, rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]));
    const alongLeg = normalized([sideX * 0.22, -1, sideX > 0 ? 0.1 : 0.02]);
    return { positionM: add(hipJoint, rotatePoint(hipsRotation, scale(alongLeg, measures.legLengthM * (sideX > 0 ? 0.93 : 0.985)))), rotation: multiplyRotations(hipsRotation, turned(aboutY(degrees(sideX * 24)), aboutX(degrees(22)))), kneeForward };
  };
  return solvePose(
    {
      hipsPositionM,
      hipsRotation,
      spineRotation: aboutX(degrees(3)),
      chestRotation: aboutX(degrees(2)),
      neckRotation: aboutY(degrees(8)),
      headRotation: turned(aboutY(degrees(18)), aboutX(degrees(-4))),
      arms: { left: { down: 38, forward: -4, bend: 22 }, right: { down: 58, forward: -4, bend: 48, inward: -20 } },
      feet: { left: foot("left", 1), right: foot("right", -1) },
    },
    measures,
  );
}

/** How a hand that holds something carries its arm: by the hip, the forearm up and a little ahead. */
const HELD_ARM = { down: 84, forward: 20, bend: 62, inward: 8 };
/** How much of the carrying arm lies over the pose's own: the rest of its swing still shows. */
const HELD_ARM_SHARE_NUMBER = 0.82;

/**
 * A pose with a hand that holds something: that side's arm is carried by the hip, the forearm up and a little
 * ahead, with a little of the pose's own swing left in it. Answers a new pose; the one given is left as it was.
 */
export function holdingPose(pose, { isLeftHandHolding = false, isRightHandHolding = false } = {}) {
  if (!isLeftHandHolding && !isRightHandHolding) return pose;
  const rotations = { ...pose.rotations };
  const mixed = (boneName, held) => mixRotations(pose.rotations[boneName] ?? NO_ROTATION, held, HELD_ARM_SHARE_NUMBER);
  for (const { side, sideX } of SIDES) {
    if (!(side === "left" ? isLeftHandHolding : isRightHandHolding)) continue;
    const held = armRotations(sideX, HELD_ARM);
    rotations[`${side}_shoulder`] = mixed(`${side}_shoulder`, held.shoulder);
    rotations[`${side}_upper_arm`] = mixed(`${side}_upper_arm`, held.upper);
    rotations[`${side}_lower_arm`] = mixed(`${side}_lower_arm`, held.lower);
    // The hand keeps still on what it holds.
    rotations[`${side}_hand`] = NO_ROTATION;
  }
  return { hipsPositionM: pose.hipsPositionM, rotations };
}

// ---- A mover: the gait played frame by frame ----

/** How long a landing takes, how hard a fall sinks it fully, and how long the change between the ground's poses and the air's is carried over. */
const LANDING_DURATION_SEC = 0.36;
const FULL_LANDING_SPEED_M_PER_SEC = 7;
const TAKE_OFF_DURATION_SEC = 0.16;
const TOUCH_DOWN_DURATION_SEC = 0.12;
const IDLE_DURATION_SEC = 3;
const FALL_DRIFT_DURATION_SEC = 0.8;
/** How quickly the stride follows a change of speed: most of the way in about a tenth of a second. */
const SPEED_FOLLOW_PER_SEC = 14;
/** Slowing down it follows more gently, so a runner's lean comes up over the stop instead of at once. */
const SLOWING_FOLLOW_PER_SEC = 10;
/** Turning, the body leans in: this share of the lean that would balance the turn, at most so far, followed this quickly. */
const TURN_LEAN_SHARE_PCT = 45;
const MOST_TURN_LEAN_DEG = 10;
const TURN_LEAN_FOLLOW_PER_SEC = 10;
/** How quickly the body in the air follows from its rising pose into its falling one, however short the top of the jump: about a third of a second. */
const FALLING_FOLLOW_PER_SEC = 9;
/** Leaving the ground going up faster than this is a jump, no step down. Risen no more than the first it's a hop, and a whole leap from the second, on the default body's legs. */
const JUMPED_FROM_M_PER_SEC = 1;
const [LEAP_FROM_M, LEAP_FULL_M] = [0.4, 0.95];
const JUMP_KIND_FOLLOW_PER_SEC = 16;

/** The ways a mover moves a body: on its feet and in the air ("walk"), on a ladder, in water, on a seat, and down on the ground. */
export const MOVEMENT_MODES = Object.freeze(["walk", "climb", "swim", "sit", "down"]);
/** How much of a brace shows off its feet: a body that hangs on, or sits, has less to give. */
const BRACED_OFF_FEET_NUMBERS = Object.freeze({ climb: 0.5, sit: 0.7 });
/** How long a change from one way of moving into another is carried over, and going down. */
const MODE_CHANGE_DURATION_SEC = 0.22;
const GOING_DOWN_DURATION_SEC = 0.42;
/** How long it takes to lie out on the air in a long fall, and to come upright to land. */
const LIES_DOWN_ON_AIR_SEC = 0.5;
const COMES_UPRIGHT_SEC = 0.3;

/** Slower than the first, on the default body's legs, a body stands on feet that stay where they are; it strides again from the second. */
const STAND_BELOW_SPEED_M_PER_SEC = 0.12;
const STRIDE_FROM_SPEED_M_PER_SEC = 0.3;
/** How much of a walk's speed the stride's look starts at from standing, and how many times quicker or slower than its look's own pace its steps may come while the look catches up with the body's speed. */
const START_SPEED_SHARE_NUMBER = 0.7;
const MOST_PACE_CHANGE_NUMBER = 5;
/** A planted foot stays where it came down while that's within this far, on the default body's legs, and this far round, of where the stride would have it; further, it's drawn back this quickly. Lifted, it's back on the stride's path within the last. */
const FOOT_HELD_WITHIN_M = 0.1;
const FOOT_HELD_WITHIN_DEG = 40;
const FOOT_PULL_PER_SEC = 25;
const FOOT_RELEASE_DURATION_SEC = 0.12;
/** An update longer than this is a few frames at once (a body far off, posed once in a few frames). */
const COARSE_STEP_FROM_SEC = 1.5 / 60;
/** The most of its length a leg reaches to a foot held or lifting: the hips come down to keep within it. */
const SWING_FOOT_REACH_NUMBER = 0.995;
/** How long a stop, a start and a change between striding ahead and backing up are carried over. */
const STOP_DURATION_SEC = 0.3;
const START_DURATION_SEC = 0.18;
const BACKING_CHANGE_DURATION_SEC = 0.18;
/** Striding ahead, a body whose way swings further round than the first from its facing backs up, until it's back within the second. */
const BACKWARD_FROM_MOVE_DEG = 105;
const FORWARD_AGAIN_MOVE_DEG = 75;
/** How quickly the legs turn toward where the body goes, a second. */
const LEGS_TURN_FOLLOW_PER_SEC = 12;
/** Speeding up, slowing down and changing its way, the body leans: this many degrees for each metre a second its speed changes at once, at most so far, shown this quickly and let go this quickly. */
const SPEED_CHANGE_LEAN_DEG_PER_M_PER_SEC = 0.4;
const MOST_SPEED_CHANGE_LEAN_DEG = 5;
const SPEED_CHANGE_LEAN_FOLLOW_PER_SEC = 8;
const SPEED_CHANGE_LEAN_FADE_PER_SEC = 4.5;
/** How far a start and a sharp turn back sink the body, as a landing does (0 to 100), from this much of a change of speed. */
const START_DIP_PCT = 4;
const PIVOT_DIP_PCT = 30;
const DIP_FROM_SPEED_CHANGE_M_PER_SEC = 1;
/** On its feet, the hips' own speed (across, up, ahead) changes no faster than this, on the default body's legs; what's left of a faster change is let in this quickly. */
const MOST_HIPS_ACCELERATION_M_PER_SEC2 = [8, 13, 4];
const HIPS_STEADY_PER_SEC = 13;

/**
 * Plays the gait frame by frame. Each frame, give update the time since the last and how the character is
 * moving, and it answers the pose: standing, walking, jogging or running at the speed, in the air when it
 * leaves the ground, and sinking into the landing when it comes back down, harder the faster it fell.
 *
 * moveDirectionDeg is where it goes against the way it faces (0 ahead, 90 to its left, 180 behind): it steps off
 * to the side and backs up with strides made for that, its feet travelling exactly where it goes (isBackward is
 * 180). Give turnSpeedDegPerSec (to its left; below zero, to its right) and it leans into its turns, and turning
 * where it stands its feet stay on the ground and step round. It leans into a start and back against a stop, plants
 * its feet where they are when it stops and brings them together in a step or two, and takes a sharp turn back on
 * the foot that's down. Every change is carried over, never cross-faded (layers.js). movementMode (MOVEMENT_MODES;
 * "walk" when left out) takes it off its feet: "climb" climbs as fast as riseSpeedMPerSec says, "swim" treads water
 * and swims along speedMPerSec and riseSpeedMPerSec together, "sit" sits, "down" lies on the ground.
 * isLeftHandHolding and isRightHandHolding carry that arm as a hand holding something does, on its feet and sitting.
 *
 * given.settings: a gait, from readGait; the standard's when left out. given.measures: the rig's, from
 * gaitMeasures. Both can be set again later (mover.settings, mover.measures).
 */
/** How far ahead of where it lies flat a foot's joint is, rolled onto its heel (pitch below zero) or its front. */
function rolledAheadM(pitchDeg, measures) {
  if (pitchDeg === 0) return 0;
  const pivotForwardM = pitchDeg < 0 ? -measures.footHeelBackM : measures.footPivotForwardM;
  return pivotForwardM + measures.ankleHeightM * Math.sin(degrees(pitchDeg)) - pivotForwardM * Math.cos(degrees(pitchDeg));
}

/** The measures a braced body's feet stand by: further apart, and one ahead of the other. */
function braceStanceMeasures(brace, measures) {
  if (brace.stanceWiderM === 0 && brace.stanceStaggerM === 0) return measures;
  const legSizeNumber = measures.legSizePct / 100;
  return { ...measures, stanceAcrossM: measures.stanceAcrossM + brace.stanceWiderM * legSizeNumber, stanceStaggerM: brace.stanceStaggerM * legSizeNumber };
}

export function createMover(given = {}) {
  const carryOver = createCarryOver();
  const faller = createFaller();
  let isLyingOnAir = false, isThrown = false;
  const stance = createStance();
  const bracing = createBracing();
  const swimmer = createSwimmer();
  const mover = {
    settings: given.settings ?? STANDARD_GAIT,
    measures: given.measures ?? STANDARD_MEASURES,
    /** Where the stride is, 0 to 100: 0 as the left foot lands, 50 as the right does. */
    stridePct: 0,
    /** The speed the stride is playing at, following the speed given. */
    speedMPerSec: 0,
    /** "stand", "walk", "jog", "run" or "air": what the body is doing. */
    movementName: "stand",
    isOnGround: true,
    /** Whether it stands on feet that stay where they are (stopped, or turning where it stands) instead of striding. */
    isStanding: true,
    /** Which foot is in the air stepping while it stands, "left" or "right", or null. */
    steppingFootName: null,
    /** The ways of moving this mover plays: what update's movementMode takes. */
    movementModes: MOVEMENT_MODES,
    /** How far each arm is up before the face against a storm, 0 to 100: { left, right }. */
    get shieldPct() {
      const { left, right } = bracing.brace.shieldNumbers;
      return { left: 100 * left, right: 100 * right };
    },
    /** The stroke it swims now and how far round it is, 0 to 100: { strokeName, strokePct }; null out of the water. */
    get swimStroke() {
      return mover.movementName === "swim" ? { strokeName: swimmer.strokeName, strokePct: swimmer.strokePct } : null;
    },
    /** Whether something it stands in bends it now (surroundings): it's never quite still then. */
    get isBraced() {
      return bracing.brace.isBraced;
    },
    /** Starts over, standing: nothing of how it was moving is kept, so its next pose is shown as it is (a character that respawns). */
    reset() {
      [idleSec, airSec, landingSec, landingDepthPct, fallSpeedMPerSec, isLeftAhead, leanDeg, fallingNumber] = [0, 0, LANDING_DURATION_SEC, 0, 0, true, 0, 0];
      [isJumping, risenM, hopNumber, leapNumber] = [false, 0, 0, 0];
      isThrown = isLyingOnAir = false;
      faller.reset();
      [lastMovementMode, climbedPct] = ["walk", 0];
      swimmer.reset();
      [lastPose, isBackingUp, legsYawDeg, lastVelocityMPerSec, changeLeanDeg, shownChangeLeanDeg] = [null, false, 0, [0, 0], [0, 0], [0, 0]];
      letGoOfGround();
      carryOver.reset();
      stance.reset();
      bracing.reset();
      Object.assign(mover, { stridePct: 0, speedMPerSec: 0, movementName: "stand", isOnGround: true, isStanding: true, steppingFootName: null });
    },
    update(deltaSec, { speedMPerSec = 0, isOnGround: isOnGroundGiven = true, riseSpeedMPerSec = 0, turnSpeedDegPerSec = 0, moveDirectionDeg, isBackward = false, movementMode = "walk", isJumpCut = false, isLeftHandHolding = false, isRightHandHolding = false, surroundings = null } = {}) {
      const stepSec = Math.max(0, deltaSec);
      const isInAnotherWay = movementMode !== lastMovementMode;
      if (isInAnotherWay) {
        carryOver.begin(movementMode === "down" ? GOING_DOWN_DURATION_SEC : MODE_CHANGE_DURATION_SEC);
        // Back on its feet from a seat, a ladder or the water: the legs come down to them carried over with the rest.
        isOffFeetCarried = true;
        lastMovementMode = movementMode;
      }
      idleSec = (idleSec + stepSec) % IDLE_DURATION_SEC;
      const brace = bracing.update(stepSec, surroundings, { speedMPerSec, isLeftHandBusy: isLeftHandHolding, isRightHandBusy: isRightHandHolding });
      if (movementMode !== "walk") {
        // Off its feet: nothing of the stride plays, and it comes back to its feet as from a small drop.
        let pose;
        if (movementMode === "climb") {
          climbedPct = (((climbedPct + (100 * (Number.isFinite(riseSpeedMPerSec) ? riseSpeedMPerSec : 0) * stepSec) / climbCycleM(mover.measures)) % 100) + 100) % 100;
          pose = climbPose({ climbedPct, measures: mover.measures });
        } else if (movementMode === "swim") {
          if (isInAnotherWay) swimmer.enter(fallSpeedMPerSec);
          pose = swimmer.update(stepSec, {
            alongMPerSec: Math.max(0, Number.isFinite(speedMPerSec) ? speedMPerSec : 0),
            riseMPerSec: Number.isFinite(riseSpeedMPerSec) ? riseSpeedMPerSec : 0,
            moveDirectionDeg: Number.isFinite(moveDirectionDeg) ? moveDirectionDeg : isBackward ? 180 : 0,
            turnSpeedDegPerSec: Number.isFinite(turnSpeedDegPerSec) ? turnSpeedDegPerSec : 0,
            waterDepthM: surroundings?.waterDepthM ?? null,
            waterUpM: surroundings?.waterUpM ?? null,
            waterRiseMPerSec: surroundings?.waterRiseMPerSec ?? 0,
            isSeenThroughEyes: surroundings?.isSeenThroughEyes === true,
            measures: mover.measures,
          });
        } else if (movementMode === "sit") {
          pose = holdingPose(sitPose({ idlePct: (100 * idleSec) / IDLE_DURATION_SEC, measures: mover.measures }), { isLeftHandHolding, isRightHandHolding });
        } else if (movementMode === "down") {
          pose = downPose({ measures: mover.measures });
        } else throw new SkeletonError("bad_movement", `The mover has no way of moving "${movementMode}".`, "movementMode", `Use one of: ${MOVEMENT_MODES.join(", ")}.`);
        Object.assign(mover, { movementName: movementMode, isOnGround: false, isStanding: false, steppingFootName: null, speedMPerSec: 0 });
        fallSpeedMPerSec = 0;
        airSec = 0;
        [lastVelocityMPerSec, changeLeanDeg, shownChangeLeanDeg] = [[0, 0], [0, 0], [0, 0]];
        letGoOfGround();
        stance.reset();
        lastPose = carryOver.apply(bracedPose(pose, brace, BRACED_OFF_FEET_NUMBERS[movementMode] ?? 0), stepSec);
        return lastPose;
      }
      const isOnGround = isOnGroundGiven;
      const { measures } = mover;
      const sizeNumber = Math.sqrt(measures.legSizePct / 100);
      const wantedSpeedMPerSec = clamp(Number.isFinite(speedMPerSec) ? speedMPerSec : 0, 0, speedOnLegsMPerSec((fastestSpeedMPerSec(mover.settings) * MOST_SPEED_PCT) / 100, measures));
      mover.speedMPerSec += (wantedSpeedMPerSec - mover.speedMPerSec) * (1 - Math.exp(-stepSec * (wantedSpeedMPerSec < mover.speedMPerSec ? SLOWING_FOLLOW_PER_SEC : SPEED_FOLLOW_PER_SEC)));
      if (Math.abs(wantedSpeedMPerSec - mover.speedMPerSec) < 0.001) mover.speedMPerSec = wantedSpeedMPerSec;
      // Where it goes, in its own axes: x to its left, z the way it faces.
      const directionDeg = wrapDeg(Number.isFinite(moveDirectionDeg) ? moveDirectionDeg : isBackward ? 180 : 0);
      const velocityMPerSec = [wantedSpeedMPerSec * Math.sin(degrees(directionDeg)), wantedSpeedMPerSec * Math.cos(degrees(directionDeg))];
      const turnDegPerSec = Number.isFinite(turnSpeedDegPerSec) ? turnSpeedDegPerSec : 0;
      // Leaning into a turn as far as the speed and the turn ask, which balances it: never past the most.
      const wantedLeanDeg = isOnGround ? clamp(((Math.atan((mover.speedMPerSec * degrees(turnDegPerSec)) / 9.81) * 180) / Math.PI) * (TURN_LEAN_SHARE_PCT / 100), -MOST_TURN_LEAN_DEG, MOST_TURN_LEAN_DEG) : 0;
      leanDeg += (wantedLeanDeg - leanDeg) * (1 - Math.exp(-stepSec * TURN_LEAN_FOLLOW_PER_SEC));
      // And into every change of speed: forward into a start, back against a stop, to the side it turns off to.
      const speedChangeMPerSec = [velocityMPerSec[0] - lastVelocityMPerSec[0], velocityMPerSec[1] - lastVelocityMPerSec[1]];
      const isTurningBack = velocityMPerSec[0] * lastVelocityMPerSec[0] + velocityMPerSec[1] * lastVelocityMPerSec[1] < -0.3 * wantedSpeedMPerSec * Math.hypot(lastVelocityMPerSec[0], lastVelocityMPerSec[1]) && wantedSpeedMPerSec > STRIDE_FROM_SPEED_M_PER_SEC * sizeNumber;
      lastVelocityMPerSec = velocityMPerSec;
      const fadeNumber = Math.exp(-stepSec * SPEED_CHANGE_LEAN_FADE_PER_SEC);
      const followNumber = 1 - Math.exp(-stepSec * SPEED_CHANGE_LEAN_FOLLOW_PER_SEC);
      for (const axisIndex of [0, 1]) {
        changeLeanDeg[axisIndex] = isOnGround && mover.isOnGround ? clamp(changeLeanDeg[axisIndex] * fadeNumber + speedChangeMPerSec[axisIndex] * SPEED_CHANGE_LEAN_DEG_PER_M_PER_SEC, -MOST_SPEED_CHANGE_LEAN_DEG, MOST_SPEED_CHANGE_LEAN_DEG) : changeLeanDeg[axisIndex] * fadeNumber;
        shownChangeLeanDeg[axisIndex] += (changeLeanDeg[axisIndex] - shownChangeLeanDeg[axisIndex]) * followNumber;
        if (Math.abs(shownChangeLeanDeg[axisIndex]) < 0.01 && Math.abs(changeLeanDeg[axisIndex]) < 0.01) shownChangeLeanDeg[axisIndex] = 0;
      }
      /** Sinks the body as a small landing does, unless it's in a deeper one already. */
      const dip = (depthPct) => {
        if (landingSec < LANDING_DURATION_SEC && (landingDepthPct / 100) * landingDipPct(100 * (landingSec / LANDING_DURATION_SEC)) >= depthPct) return;
        landingDepthPct = depthPct;
        landingSec = 0;
      };

      if (isOnGround && !mover.isOnGround) {
        // Touching down: the faster it fell, the deeper it sinks.
        landingDepthPct = 100 * clamp(-fallSpeedMPerSec / FULL_LANDING_SPEED_M_PER_SEC, 0.15, 1);
        landingSec = 0;
        carryOver.begin(TOUCH_DOWN_DURATION_SEC);
      } else if (!isOnGround && mover.isOnGround) {
        airSec = 0;
        fallingNumber = fallingShare(riseSpeedMPerSec);
        [isJumping, risenM, hopNumber, leapNumber] = [riseSpeedMPerSec > JUMPED_FROM_M_PER_SEC, 0, 0, 0];
        isThrown = isLyingOnAir = false;
        faller.reset();
        isLeftAhead = cycle(mover.stridePct / 100) > 0;
        carryOver.begin(TAKE_OFF_DURATION_SEC);
      }
      const wasOnGround = mover.isOnGround;
      mover.isOnGround = isOnGround;

      let pose;
      let held = null;
      if (isOnGround) {
        const isStanding = wantedSpeedMPerSec < (mover.isStanding ? STRIDE_FROM_SPEED_M_PER_SEC : STAND_BELOW_SPEED_M_PER_SEC) * sizeNumber;
        landingSec += stepSec;
        const dipPct = () => (landingDepthPct / 100) * landingDipPct(100 * Math.min(landingSec / LANDING_DURATION_SEC, 1));
        const leans = { leanDeg: leanDeg + shownChangeLeanDeg[0], forwardLeanDeg: shownChangeLeanDeg[1] };
        const travelM = [velocityMPerSec[0] * stepSec, velocityMPerSec[1] * stepSec];
        const turnDeg = turnDegPerSec * stepSec;
        // The ground stays where it is: seen from the body, a foot on it goes back by how far the body went and turned.
        for (const { side } of SIDES) {
          for (const foot of [shownFeet[side], locks[side]]) {
            if (!foot) continue;
            [foot.xM, foot.zM] = turnedBack(foot.xM - travelM[0], foot.zM - travelM[1], turnDeg);
            foot.headingDeg -= turnDeg;
          }
        }
        if (isStanding) {
          if (!mover.isStanding || !wasOnGround || !stance.isPlaced) {
            // Stopping, and coming down: the feet stay where they are, and whichever is in the air or out of place steps under the body.
            stance.place(lastPose ? poseFeet(lastPose, measures) : null, measures, { isLanding: !wasOnGround });
            if (!mover.isStanding && wasOnGround) {
              carryOver.begin(STOP_DURATION_SEC);
            }
          }
          const standing = stance.update(stepSec, { travelM, turnDeg, measures: braceStanceMeasures(brace, measures) });
          const timing = gaitTiming(0, mover.settings, measures);
          // Standing still, the stride waits where the left foot is about to lift, so the first step starts by lifting it.
          mover.stridePct = timing.groundPct;
          const parts = movingParts({ speedMPerSec: 0, stridePct: mover.stridePct, idlePct: (100 * idleSec) / IDLE_DURATION_SEC, dipPct: dipPct(), ...leans, stance: standing, brace, settings: mover.settings, measures });
          // As striding: the hips come down to a foot left behind, and back up as it steps in, in one curve.
          const [hipsXM, hipsYM, hipsZM] = parts.description.hipsPositionM;
          followDrop(parts.reachDropM, stepSec);
          pose = solvePose({ ...parts.description, hipsPositionM: [hipsXM, hipsYM + parts.reachDropM - hipsDropM, hipsZM] }, measures);
          // Standing, the feet stay exactly where they stand whatever is carried over above them.
          held = standing.feet;
          for (const { side, sideX } of SIDES) {
            const foot = standing.feet[side];
            shownFeet[side] = { xM: foot.flatM[0], zM: foot.flatM[1], headingDeg: foot.yawDeg + sideX * foot.outDeg, isDown: foot.isDown };
            [locks[side], releases[side]] = [null, null];
          }
          Object.assign(mover, { movementName: "stand", isStanding: true, steppingFootName: standing.steppingSide });
        } else {
          let isChangingAtOnce = mover.isStanding;
          if (mover.isStanding) {
            // Starting: the stride picks up from the feet as they stand.
            carryOver.begin(START_DURATION_SEC);
            isBackingUp = Math.abs(directionDeg) > BACKWARD_FROM_DEG;
            if (wantedSpeedMPerSec > DIP_FROM_SPEED_CHANGE_M_PER_SEC * sizeNumber) dip(START_DIP_PCT);
            // From standing, the stride starts at a walk's look at least, and comes up to its speed from there.
            mover.speedMPerSec = Math.max(mover.speedMPerSec, Math.min(wantedSpeedMPerSec, START_SPEED_SHARE_NUMBER * speedOnLegsMPerSec(mover.settings.walkSpeedMPerSec, measures)));
          } else if (Math.abs(directionDeg) > (isBackingUp ? FORWARD_AGAIN_MOVE_DEG : BACKWARD_FROM_MOVE_DEG) !== isBackingUp) {
            // Between striding ahead and backing up. A turn straight back needs no more than this: the stride plays
            // the other way from where it is, on the foot that's down.
            isBackingUp = !isBackingUp;
            if (Math.abs(Math.abs(directionDeg) - (isBackingUp ? 180 : 0)) > 30) {
              carryOver.begin(BACKING_CHANGE_DURATION_SEC);
              isChangingAtOnce = true;
            }
          }
          if (isTurningBack && !mover.isStanding) dip(PIVOT_DIP_PCT);
          const steppedDeg = isBackingUp ? wrapDeg(directionDeg - 180) : directionDeg;
          const wantedLegsYawDeg = clamp(steppedDeg * LEGS_TURN_SHARE_NUMBER, -MOST_LEGS_TURN_DEG, MOST_LEGS_TURN_DEG);
          legsYawDeg = isChangingAtOnce ? wantedLegsYawDeg : legsYawDeg + (wantedLegsYawDeg - legsYawDeg) * (1 - Math.exp(-stepSec * LEGS_TURN_FOLLOW_PER_SEC));
          if (Math.abs(legsYawDeg) < 0.05 && wantedLegsYawDeg === 0) legsYawDeg = 0;
          const isAhead = directionDeg === 0 && legsYawDeg === 0 && !isBackingUp;
          const direction = isAhead ? STRIDE_AHEAD : strideDirection(directionDeg, isBackingUp, legsYawDeg);
          const gait = gaitAtSpeed(mover.speedMPerSec, mover.settings, measures, direction.style, footingOf(brace));
          const groundPct = 100 * gait.groundNumber;
          if (mover.isStanding && gait.travelM > 0) {
            // The stride starts where one foot is planted under the body, as it stands, and the other is coming
            // through: the foot left further behind is the one that lifts.
            const wayRad = degrees(directionDeg);
            const aheadM = (side) => (shownFeet[side] ? shownFeet[side].xM * Math.sin(wayRad) + shownFeet[side].zM * Math.cos(wayRad) : 0);
            const underPct = (groundPct * (gait.strikeForwardM - measures.stanceForwardM)) / gait.travelM;
            mover.stridePct = (underPct + (aheadM("right") > aheadM("left") + 0.01 !== isBackingUp ? 50 : 0)) % 100;
          }
          const earlierStridePct = mover.stridePct;
          if (gait.moveNumber === 0) mover.stridePct = groundPct;
          else {
            // While the stride's look is still coming up to the body's speed (or down to it), its steps come quicker
            // (or slower), so a planted foot goes back as fast as the body goes on.
            const paceNumber = mover.speedMPerSec > 0 ? clamp(wantedSpeedMPerSec / mover.speedMPerSec, 1 / MOST_PACE_CHANGE_NUMBER, MOST_PACE_CHANGE_NUMBER) : 1;
            // Backing up, the stride plays backwards: each foot lifts behind, swings forward and lands under, then pushes ahead.
            mover.stridePct = (mover.stridePct + ((isBackingUp ? -100 : 100) * paceNumber * stepSec) / gait.cycleDurationSec + 100) % 100;
          }
          const parts = movingParts({ speedMPerSec: mover.speedMPerSec, stridePct: mover.stridePct, idlePct: (100 * idleSec) / IDLE_DURATION_SEC, dipPct: dipPct(), ...leans, moveDirectionDeg: directionDeg, isBackward: isBackingUp, legsYawDeg, brace, settings: mover.settings, measures });
          // A foot the stride has planted stays where it came down, on the ground and not on the body, until the stride
          // lifts it: whatever the body's speed, its turning or the stride's own look do meanwhile, it doesn't slide.
          const { description } = parts;
          const feet = {};
          held = {};
          for (const { side, sideX } of SIDES) {
            const stepped = description.feet[side];
            const headingDeg = (stepped.yawDeg ?? 0) + sideX * stepped.outDeg;
            const aheadM = rolledAheadM(stepped.pitchDeg, measures);
            const flatM = [stepped.positionM[0] - Math.sin(degrees(headingDeg)) * aheadM, stepped.positionM[2] - Math.cos(degrees(headingDeg)) * aheadM];
            const last = shownFeet[side];
            if (stepped.clearingNumber === undefined && gait.moveNumber > 0) {
              const lock = (locks[side] ??= last?.isDown ? { xM: last.xM, zM: last.zM, headingDeg: last.headingDeg } : { xM: flatM[0], zM: flatM[1], headingDeg });
              releases[side] = null;
              // Left too far from where the stride would have it, it's drawn back to within reach of there.
              const [leftOffsetM, forwardOffsetM, offDeg] = [lock.xM - flatM[0], lock.zM - flatM[1], wrapDeg(lock.headingDeg - headingDeg)];
              const offM = Math.hypot(leftOffsetM, forwardOffsetM);
              const mostOffM = FOOT_HELD_WITHIN_M * (measures.legSizePct / 100);
              const pullNumber = Math.exp(-stepSec * FOOT_PULL_PER_SEC);
              if (offM > mostOffM) {
                const keptNumber = (mostOffM + (offM - mostOffM) * pullNumber) / offM;
                [lock.xM, lock.zM] = [flatM[0] + leftOffsetM * keptNumber, flatM[1] + forwardOffsetM * keptNumber];
              }
              if (Math.abs(offDeg) > FOOT_HELD_WITHIN_DEG) lock.headingDeg = headingDeg + Math.sign(offDeg) * (FOOT_HELD_WITHIN_DEG + (Math.abs(offDeg) - FOOT_HELD_WITHIN_DEG) * pullNumber);
              const lockRad = degrees(lock.headingDeg);
              feet[side] = held[side] = { ...stepped, positionM: [lock.xM + Math.sin(lockRad) * aheadM, stepped.positionM[1], lock.zM + Math.cos(lockRad) * aheadM], yawDeg: lock.headingDeg - sideX * stepped.outDeg };
              shownFeet[side] = { xM: lock.xM, zM: lock.zM, headingDeg: lock.headingDeg, isDown: true };
            } else {
              const from = locks[side] ?? (last?.isDown && !releases[side] ? last : null);
              if (from) {
                // Lifting: it leaves the ground from where it stood, and comes onto the stride's own path within a moment.
                const isFromStanding = !locks[side];
                let [fromXM, fromZM, liftFlatM, liftedSec] = [from.xM, from.zM, flatM, 0];
                if (stepSec > COARSE_STEP_FROM_SEC && !isFromStanding && isAhead && turnDeg === 0 && gait.moveNumber > 0) {
                  // A few frames at once: it lifted part way through them. It leaves the ground from where it stood as it
                  // lifted, with the stride where it had it then, as it would have frame by frame.
                  const sideShareNumber = sideX === 1 ? 0 : 0.5;
                  const footPhaseNumber = (mover.stridePct / 100 + sideShareNumber) % 1;
                  const movedNumber = (mover.stridePct - earlierStridePct + 100) % 100 / 100;
                  const liftedNumber = footPhaseNumber - gait.groundNumber;
                  if (liftedNumber > 0 && liftedNumber < movedNumber) {
                    const liftedShareNumber = liftedNumber / movedNumber;
                    const lifting = steppingFoot(gait.groundNumber, sideX, gait);
                    const liftAheadM = rolledAheadM(lifting.pitchDeg, measures);
                    liftFlatM = [lifting.positionM[0] - Math.sin(degrees(headingDeg)) * liftAheadM, lifting.positionM[2] - Math.cos(degrees(headingDeg)) * liftAheadM];
                    [fromXM, fromZM] = [from.xM + travelM[0] * liftedShareNumber, from.zM + travelM[1] * liftedShareNumber];
                    liftedSec = liftedShareNumber * stepSec;
                  }
                }
                releases[side] = { offsetM: [fromXM - liftFlatM[0], fromZM - liftFlatM[1]], isFromStanding, headingDeg: wrapDeg(from.headingDeg - headingDeg), elapsedSec: liftedSec > 0 ? liftedSec - stepSec : 0 };
                locks[side] = null;
              }
              const release = releases[side];
              const leftNumber = release ? 1 - smooth((release.elapsedSec += stepSec) / FOOT_RELEASE_DURATION_SEC) : 0;
              if (leftNumber > 0) {
                // From standing it was flat on the ground: it comes up, and tips, from there.
                const flatNumber = release.isFromStanding ? leftNumber : 0;
                feet[side] = { ...stepped, positionM: [stepped.positionM[0] + release.offsetM[0] * leftNumber, mix(stepped.positionM[1], measures.ankleHeightM, flatNumber), stepped.positionM[2] + release.offsetM[1] * leftNumber], pitchDeg: stepped.pitchDeg * (1 - flatNumber), yawDeg: (stepped.yawDeg ?? 0) + release.headingDeg * leftNumber };
              }
              else {
                releases[side] = null;
                feet[side] = stepped;
              }
              shownFeet[side] = { xM: 0, zM: 0, headingDeg: 0, isDown: false };
            }
          }
          // Where a planted foot is left further behind than the stride has it, the hips come down toward it in one curve and back up:
          // followed at once, they'd drop as it's about to lift and jump up again as it does, at every step.
          const wantedDropM = parts.reachDropM + description.hipsPositionM[1] - hipsWithinReach(description.hipsPositionM, description.hipsRotation, feet, measures, SWING_FOOT_REACH_NUMBER, mostHipsDropM(brace) * (measures.legSizePct / 100))[1];
          followDrop(wantedDropM, stepSec);
          pose = solvePose({ ...description, feet, hipsPositionM: [description.hipsPositionM[0], description.hipsPositionM[1] + parts.reachDropM - hipsDropM, description.hipsPositionM[2]] }, measures);
          Object.assign(mover, { movementName: gait.moveNumber < 0.5 ? "stand" : gait.runNumber < 0.1 ? "walk" : gait.runNumber < 0.9 ? "jog" : "run", isStanding: false, steppingFootName: null });
          stance.reset();
        }
      } else {
        const timing = gaitTiming(mover.speedMPerSec, mover.settings, measures);
        airSec += stepSec;
        fallSpeedMPerSec = riseSpeedMPerSec;
        // The arms and legs move from the rising pose to the falling one at their own pace, not as fast as the jump turns over.
        fallingNumber += (fallingShare(riseSpeedMPerSec) - fallingNumber) * (1 - Math.exp(-stepSec * FALLING_FOLLOW_PER_SEC));
        // How high it's gone says which jump it is, as it goes: every jump starts as a hop, and one that's held opens out into a leap. Let go of early (isJumpCut), it's a hop however high.
        // Thrown, it's no jump: nothing of it is tucked or reaching.
        if (brace.flungNumber > 0.2) isThrown = true;
        if (isThrown) isJumping = false;
        else if (!isJumping && riseSpeedMPerSec > JUMPED_FROM_M_PER_SEC) isJumping = true;
        risenM += (Math.max(0, riseSpeedMPerSec) * stepSec) / sizeNumber;
        const leapShareNumber = isJumpCut ? 0 : smooth((risenM - LEAP_FROM_M) / (LEAP_FULL_M - LEAP_FROM_M));
        const jumpFollowNumber = 1 - Math.exp(-stepSec * JUMP_KIND_FOLLOW_PER_SEC);
        leapNumber += ((isJumping ? leapShareNumber : 0) - leapNumber) * jumpFollowNumber;
        hopNumber += ((isJumping ? 1 - leapShareNumber : 0) - hopNumber) * jumpFollowNumber;
        pose = airPose({ hopPct: 100 * hopNumber, leapPct: 100 * leapNumber, riseSpeedMPerSec, fallingPct: 100 * fallingNumber, splitPct: timing.movePct * mix(0.5, 1, timing.runPct / 100), isLeftAhead, driftPct: ((100 * airSec) / FALL_DRIFT_DURATION_SEC) % 100, settings: mover.settings, measures });
        const isLying = faller.update(stepSec, { fallMPerSec: -riseSpeedMPerSec / sizeNumber, airSec, groundBelowM: Number.isFinite(surroundings?.groundBelowM) ? surroundings.groundBelowM : null, aheadMPerSec: velocityMPerSec[1], leftMPerSec: velocityMPerSec[0], turnSpeedDegPerSec: turnDegPerSec });
        // Its own eyes would look at the ground rushing up whatever way they're turned: seen through them it falls upright, its arms out.
        const isLaidOut = isLying && surroundings?.isSeenThroughEyes !== true;
        if (isLaidOut !== isLyingOnAir) {
          carryOver.begin(isLaidOut ? LIES_DOWN_ON_AIR_SEC : COMES_UPRIGHT_SEC);
          isLyingOnAir = isLaidOut;
        }
        if (isLaidOut) pose = faller.pose(measures);
        pose = bracedPose(pose, brace, 0.8);
        Object.assign(mover, { movementName: "air", isStanding: false, steppingFootName: null });
        legsYawDeg = 0;
        letGoOfGround();
        stance.reset();
      }
      pose = holdingPose(pose, { isLeftHandHolding, isRightHandHolding });
      const isCarrying = carryOver.isCarrying;
      pose = carryOver.apply(pose, stepSec);
      if (!carryOver.isCarrying) isOffFeetCarried = false;
      // A landing sinks as hard as it fell; everything else the hips do on the ground, they do without a jolt.
      const isLandingHard = landingSec < LANDING_DURATION_SEC && landingDepthPct > PIVOT_DIP_PCT;
      const isSteadied = steadyHips(pose, stepSec, isOnGround && wasOnGround && !isLandingHard && !isOffFeetCarried);
      if (isSteadied) pose = { ...pose, hipsPositionM: pose.hipsPositionM.map((placeM, axisIndex) => placeM + steadied.offsetM[axisIndex]) };
      if (held && (isCarrying || isSteadied) && !isOffFeetCarried) pose = { hipsPositionM: pose.hipsPositionM, rotations: { ...pose.rotations, ...solveLegs(pose.hipsPositionM, pose.rotations.hips, held, measures) } };
      lastPose = pose;
      return pose;
    },
  };
  let idleSec, airSec, landingSec, landingDepthPct, fallSpeedMPerSec, isLeftAhead, leanDeg, fallingNumber, isJumping, risenM, hopNumber, leapNumber;
  let lastMovementMode, climbedPct;
  let lastPose, isBackingUp, legsYawDeg, lastVelocityMPerSec, changeLeanDeg, shownChangeLeanDeg;
  let isOffFeetCarried = false;
  // Each foot as last shown on the ground (where it lies flat, in the body's axes, and the way it points), where a
  // planted one is held, and what's left of a lifted one's way back onto the stride's path.
  const shownFeet = { left: null, right: null };
  const locks = { left: null, right: null };
  const releases = { left: null, right: null };
  let [hipsDropM, hipsDropMPerSec] = [0, 0];
  const followDrop = (wantedM, stepSec) => {
    const leftM = hipsDropM - wantedM;
    const followPerSec = leftM < 0 ? HIPS_DROP_FOLLOW_PER_SEC : HIPS_RISE_FOLLOW_PER_SEC;
    const pushMPerSec = hipsDropMPerSec + followPerSec * leftM;
    const keptNumber = Math.exp(-followPerSec * stepSec);
    hipsDropM = wantedM + (leftM + pushMPerSec * stepSec) * keptNumber;
    hipsDropMPerSec = (hipsDropMPerSec - followPerSec * pushMPerSec * stepSec) * keptNumber;
  };
  // How far the hips shown are from where the pose has them, after a change too quick to follow at once.
  const steadied = { offsetM: [0, 0, 0], offsetMPerSec: [0, 0, 0], lastM: null, lastMPerSec: null };
  /** Takes the hips' place in a pose, a frame on, and answers whether any of a jolt is still being let in. */
  const steadyHips = (pose, stepSec, isOnFeet) => {
    const { offsetM, offsetMPerSec, lastM, lastMPerSec } = steadied;
    if (!isOnFeet || stepSec <= 0 || stepSec > COARSE_STEP_FROM_SEC * 2) {
      if (stepSec > 0) Object.assign(steadied, { offsetM: [0, 0, 0], offsetMPerSec: [0, 0, 0], lastM: pose.hipsPositionM, lastMPerSec: null });
      return false;
    }
    const speedMPerSec = lastM ? pose.hipsPositionM.map((placeM, axisIndex) => (placeM - lastM[axisIndex]) / stepSec) : null;
    let isOff = false;
    for (const axisIndex of [0, 1, 2]) {
      if (speedMPerSec && lastMPerSec) {
        const mostMPerSec = MOST_HIPS_ACCELERATION_M_PER_SEC2[axisIndex] * (mover.measures.legSizePct / 100) * stepSec;
        const changeMPerSec = speedMPerSec[axisIndex] - lastMPerSec[axisIndex];
        offsetMPerSec[axisIndex] -= changeMPerSec - clamp(changeMPerSec, -mostMPerSec, mostMPerSec);
      }
      const pushMPerSec = offsetMPerSec[axisIndex] + HIPS_STEADY_PER_SEC * offsetM[axisIndex];
      const keptNumber = Math.exp(-HIPS_STEADY_PER_SEC * stepSec);
      offsetM[axisIndex] = (offsetM[axisIndex] + pushMPerSec * stepSec) * keptNumber;
      offsetMPerSec[axisIndex] = (offsetMPerSec[axisIndex] - HIPS_STEADY_PER_SEC * pushMPerSec * stepSec) * keptNumber;
      if (Math.abs(offsetM[axisIndex]) < 1e-5 && Math.abs(offsetMPerSec[axisIndex]) < 1e-4) [offsetM[axisIndex], offsetMPerSec[axisIndex]] = [0, 0];
      else isOff = true;
    }
    [steadied.lastM, steadied.lastMPerSec] = [pose.hipsPositionM, speedMPerSec];
    return isOff;
  };
  const letGoOfGround = () => {
    Object.assign(steadied, { offsetM: [0, 0, 0], offsetMPerSec: [0, 0, 0], lastM: null, lastMPerSec: null });
    [hipsDropM, hipsDropMPerSec] = [0, 0];
    for (const { side } of SIDES) [shownFeet[side], locks[side], releases[side]] = [null, null, null];
  };
  mover.reset();
  return mover;
}

// ---- The standard animations, as the gait makes them ----

/**
 * A standard animation's pose, playedPct of the way through it (0 to 100), as the gait makes it: what
 * skeleton.glb's six animations are baked from. idle stands and breathes; walk and run move at the gait's own
 * two speeds; jump pushes off; fall hangs in the air; land sinks and comes back up to where idle starts.
 */
export function standardAnimationPose(animationName, playedPct, settings = STANDARD_GAIT, measures = STANDARD_MEASURES) {
  const standing = { speedMPerSec: 0, stridePct: gaitTiming(0, settings, measures).groundPct, settings, measures };
  if (animationName === "idle") return movingPose({ ...standing, idlePct: playedPct });
  if (animationName === "walk") return movingPose({ speedMPerSec: speedOnLegsMPerSec(settings.walkSpeedMPerSec, measures), stridePct: playedPct, settings, measures });
  if (animationName === "run") return movingPose({ speedMPerSec: speedOnLegsMPerSec(settings.runSpeedMPerSec, measures), stridePct: playedPct, settings, measures });
  if (animationName === "jump") return jumpPose({ pushPct: playedPct, measures });
  if (animationName === "fall") return airPose({ riseSpeedMPerSec: -3, driftPct: playedPct, settings, measures });
  if (animationName === "land") return movingPose({ ...standing, idlePct: 0, dipPct: landingDipPct(playedPct) });
  throw new SkeletonError("unknown_animation", `The standard has no animation "${animationName}".`, "animationName", "Use one of: idle, walk, run, jump, fall, land.");
}
