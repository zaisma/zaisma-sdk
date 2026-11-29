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
import { STANDARD_GAIT_VALUES } from "./gait-standard.js";

// ---- Small maths ----

const NO_ROTATION = [0, 0, 0, 1];
const degrees = (angleDeg) => (angleDeg * Math.PI) / 180;
const aboutX = (angleRad) => [Math.sin(angleRad / 2), 0, 0, Math.cos(angleRad / 2)];
const aboutY = (angleRad) => [0, Math.sin(angleRad / 2), 0, Math.cos(angleRad / 2)];
const aboutZ = (angleRad) => [0, 0, Math.sin(angleRad / 2), Math.cos(angleRad / 2)];
const turned = (...rotations) => rotations.reduce(multiplyRotations);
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
  const [m00, m10, m20] = xAxis;
  const [m01, m11, m21] = yAxis;
  const [m02, m12, m22] = zAxis;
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
  { name: "walkElbowBendDeg", minimum: 0, maximum: 45, about: "How bent the elbows are carried in the walk." },
  { name: "walkStepWidthPct", minimum: 0, maximum: 100, about: "How far apart the feet step in the walk: 0 under the hip joints, 100 as far apart as it stands." },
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
  { name: "runElbowBendDeg", minimum: 30, maximum: 110, about: "How bent the elbows are carried in the run." },
  { name: "runStepWidthPct", minimum: 0, maximum: 100, about: "How far apart the feet step in the run." },
  { name: "headSteadyPct", minimum: 0, maximum: 100, about: "How much of the body's turning and leaning the head takes back out, to keep looking ahead." },
  { name: "idleBreathDeg", minimum: 0, maximum: 3, about: "How deeply the chest breathes, standing." },
  { name: "idleSwayDeg", minimum: 0, maximum: 4, about: "How far the head and arms drift, standing." },
];

/** The settings' names, in order. */
export const GAIT_SETTING_NAMES = GAIT_SETTINGS.map((setting) => setting.name);

/** The standard's gait: what every character walks and runs by unless given another. */
export const STANDARD_GAIT = Object.freeze({ ...STANDARD_GAIT_VALUES });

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

/** The fastest the gait runs, beside the run's own speed: a faster character plays the run at this. */
const FASTEST_RUN_SPEED_PCT = 160;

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
/** The default body's foot: how far behind its joint the heel touches, how far ahead it pivots as it pushes off, and how far ahead its tip is. */
const FOOT_HEEL_BACK_M = 0.08;
const FOOT_PIVOT_FORWARD_M = 0.15;
const FOOT_TIP_FORWARD_M = 0.185;

/**
 * The measures a gait is solved for, from a rig's own bones: offsetsM is each standard bone's joint, measured
 * from its parent's joint, in metres, with the rig standing in the standard's rest pose (hips: its joint's
 * place above the ground between the feet). Leave it out for the standard skeleton. ankleHeightM is how high
 * the foot's joint sits with the sole flat on the ground, when the offsets don't add up to it (a rig whose hips
 * rest lower than its straight legs reach). A body with longer or shorter legs steps to its own legs, and
 * counts as moving slower or faster for its size; its feet are sized by how high their joints sit.
 */
export function gaitMeasures(offsetsM = STANDARD_OFFSETS_M, { ankleHeightM: givenAnkleHeightM } = {}) {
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
  return Object.freeze({ offsetsM, upperLegLengthM, lowerLegLengthM, legLengthM, legSizePct: 100 * legSizeNumber, hipWidthM, hipJointM, ankleHeightM, stanceAcrossM, stanceForwardM, hipsForwardM, standingHipsHeightM, footHeelBackM: FOOT_HEEL_BACK_M * footSizeNumber, footPivotForwardM: FOOT_PIVOT_FORWARD_M * footSizeNumber, footTipForwardM: FOOT_TIP_FORWARD_M * footSizeNumber });
}

/** The standard skeleton's measures. */
export const STANDARD_MEASURES = gaitMeasures();

// ---- A pose ----

const SIDES = [
  { side: "left", sideX: 1 },
  { side: "right", sideX: -1 },
];

/**
 * One frame, described the way an animator would: where the hips are and how they and the spine turn, each
 * arm's angles, and where each foot is. The legs' rotations are solved from the feet.
 *
 * arms: down (degrees below straight out), forward (degrees swung forward), bend (the elbow, degrees), inward
 * (degrees the arm is turned about its own length, so a bent forearm points across the body instead of out to the side).
 * feet: positionM of the foot's joint, pitchDeg (toes down is positive), outDeg (toes turned out).
 */
function solvePose({ hipsPositionM, hipsRotation = NO_ROTATION, spineRotation = NO_ROTATION, chestRotation = NO_ROTATION, neckRotation = NO_ROTATION, headRotation = NO_ROTATION, arms, feet }, measures) {
  const rotations = Object.fromEntries(BONE_NAMES.map((name) => [name, NO_ROTATION]));
  Object.assign(rotations, { hips: hipsRotation, spine: spineRotation, chest: chestRotation, neck: neckRotation, head: headRotation });
  for (const { side, sideX } of SIDES) {
    const arm = arms[side];
    rotations[`${side}_upper_arm`] = turned(aboutX(degrees(-arm.forward)), aboutZ(degrees(-sideX * arm.down)), aboutX(degrees(arm.inward ?? 0)));
    rotations[`${side}_lower_arm`] = aboutY(degrees(-sideX * arm.bend));
  }
  const { upperLegLengthM, lowerLegLengthM } = measures;
  for (const { side, sideX } of SIDES) {
    const foot = feet[side];
    const hipJoint = add(hipsPositionM, rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]));
    const toFoot = subtract(foot.positionM, hipJoint);
    const reachM = Math.min(lengthOf(toFoot), (upperLegLengthM + lowerLegLengthM) * 0.9995);
    const direction = normalized(toFoot);
    // The knee points the way the foot does, a touch outward: it follows the foot, never the turning hips.
    const kneeForward = rotatePoint(aboutY(degrees(sideX * ((foot.outDeg ?? 0) + 7))), [0, 0, 1]);
    const alongM = (upperLegLengthM ** 2 - lowerLegLengthM ** 2 + reachM ** 2) / (2 * reachM);
    const outM = Math.sqrt(Math.max(upperLegLengthM ** 2 - alongM ** 2, 0));
    const sideways = normalized(subtract(kneeForward, scale(direction, dot(kneeForward, direction))));
    const knee = add(hipJoint, add(scale(direction, alongM), scale(sideways, outM)));
    const ankle = add(hipJoint, scale(direction, reachM));
    const hingeAxis = normalized(cross(sideways, direction));
    const upperWorld = legBoneRotation(normalized(measures.offsetsM[`${side}_lower_leg`]), normalized(subtract(knee, hipJoint)), hingeAxis);
    const lowerWorld = legBoneRotation(normalized(measures.offsetsM[`${side}_foot`]), normalized(subtract(ankle, knee)), hingeAxis);
    // A foot points where it's told whatever the hips are doing: planted, it never twists on the ground as the hips turn.
    const footWorld = turned(aboutY(degrees(sideX * (foot.outDeg ?? 0))), aboutX(degrees(foot.pitchDeg)));
    rotations[`${side}_upper_leg`] = multiplyRotations(invertRotation(hipsRotation), upperWorld);
    rotations[`${side}_lower_leg`] = multiplyRotations(invertRotation(upperWorld), lowerWorld);
    rotations[`${side}_foot`] = multiplyRotations(invertRotation(lowerWorld), footWorld);
  }
  return { hipsPositionM, rotations };
}

/**
 * Where every bone's joint is in a pose, and how each bone is turned in the world: boneName to
 * { positionM, rotation }. measures are the rig's (gaitMeasures), the standard skeleton's when left out.
 */
export function poseJoints(pose, measures = STANDARD_MEASURES) {
  const world = {};
  for (const bone of BONES) {
    const rotation = pose.rotations[bone.name] ?? NO_ROTATION;
    if (!bone.parentName) world[bone.name] = { positionM: pose.hipsPositionM, rotation };
    else {
      const parent = world[bone.parentName];
      world[bone.name] = { positionM: add(parent.positionM, rotatePoint(parent.rotation, measures.offsetsM[bone.name])), rotation: multiplyRotations(parent.rotation, rotation) };
    }
  }
  return world;
}

/** A pose part of the way from one to another: blendPct 0 is from, 100 is to. */
export function blendPoses(from, to, blendPct) {
  const blendNumber = blendPct / 100;
  const rotations = {};
  for (const boneName of BONE_NAMES) {
    const [first, second] = [from.rotations[boneName] ?? NO_ROTATION, to.rotations[boneName] ?? NO_ROTATION];
    const flipNumber = first[0] * second[0] + first[1] * second[1] + first[2] * second[2] + first[3] * second[3] < 0 ? -1 : 1;
    const mixed = [mix(first[0], flipNumber * second[0], blendNumber), mix(first[1], flipNumber * second[1], blendNumber), mix(first[2], flipNumber * second[2], blendNumber), mix(first[3], flipNumber * second[3], blendNumber)];
    const lengthNumber = Math.hypot(mixed[0], mixed[1], mixed[2], mixed[3]);
    rotations[boneName] = [mixed[0] / lengthNumber, mixed[1] / lengthNumber, mixed[2] / lengthNumber, mixed[3] / lengthNumber];
  }
  return { hipsPositionM: mixPoints(from.hipsPositionM, to.hipsPositionM, blendNumber), rotations };
}

// ---- A speed's gait: every number a stride is made of ----

let resolvedGait = null;

/**
 * Everything a stride at one speed is made of: how long its cycle is, how much of it each foot is planted, how
 * far the steps reach, and how much the body swings, each a mix of the walk's and the run's settings for the
 * speed. Worked out once for a speed and kept until another is asked for.
 */
function gaitAtSpeed(speedMPerSec, settings, measures) {
  if (resolvedGait && resolvedGait.speedMPerSec === speedMPerSec && resolvedGait.settings === settings && resolvedGait.measures === measures) return resolvedGait;
  const legSizeNumber = measures.legSizePct / 100;
  // A body of another size moves like the default one at the speed that looks the same on its legs.
  const timeScaleNumber = Math.sqrt(legSizeNumber);
  const likeSpeedMPerSec = clamp(speedMPerSec / timeScaleNumber, 0, fastestSpeedMPerSec(settings));
  const [walkSpeed, runSpeed] = [settings.walkSpeedMPerSec, settings.runSpeedMPerSec];
  const moveNumber = smooth(likeSpeedMPerSec / (0.45 * walkSpeed));
  const runNumber = smooth((likeSpeedMPerSec - mix(walkSpeed, runSpeed, 0.25)) / ((runSpeed - walkSpeed) * 0.5));
  const walkCycleSec = ((2 * settings.walkStepLengthM) / walkSpeed) * Math.min(Math.sqrt(walkSpeed / Math.max(likeSpeedMPerSec, 0.001)), 1.45);
  const runCycleSec = ((2 * settings.runStepLengthM) / runSpeed) * Math.max((runSpeed / Math.max(likeSpeedMPerSec, 0.001)) ** 0.35, 0.6);
  const cycleDurationSec = timeScaleNumber * Math.exp(mix(Math.log(walkCycleSec), Math.log(runCycleSec), runNumber));
  const walkGroundNumber = clamp(settings.walkGroundSharePct / 100 + 0.1 * (1 - likeSpeedMPerSec / walkSpeed), 0.51, 0.7);
  const runGroundNumber = clamp((settings.runGroundSharePct / 100) * (runSpeed / Math.max(likeSpeedMPerSec, 0.001)) ** 0.3, 0.18, 0.46);
  const strideM = speedMPerSec * cycleDurationSec;
  // A stride the legs can't cover on the ground is finished in the air: the feet never reach further than the legs do.
  const groundNumber = Math.min(mix(walkGroundNumber, runGroundNumber, runNumber), strideM > 0 ? (1.2 * measures.legLengthM) / strideM : 1);
  const styled = (walkValue, runValue) => mix(walkValue * moveNumber, runValue, runNumber);
  const travelM = strideM * groundNumber;
  const gait = {
    speedMPerSec, settings, measures, moveNumber, runNumber, cycleDurationSec, groundNumber, travelM,
    // A walking foot lands ahead of the body; a running one lands almost under it and pushes off far behind.
    strikeForwardM: measures.stanceForwardM + travelM * mix(0.47, 0.3, runNumber),
    widthM: mix(measures.stanceAcrossM, mix(mix(measures.hipWidthM, measures.stanceAcrossM, settings.walkStepWidthPct / 100), mix(measures.hipWidthM, measures.stanceAcrossM, settings.runStepWidthPct / 100), runNumber), moveNumber),
    toeOutDeg: STANCE_TOE_OUT_DEG * (1 - moveNumber),
    strikePitchDeg: styled(settings.walkHeelStrikeDeg, settings.runHeelStrikeDeg),
    pushPitchDeg: styled(settings.walkPushOffDeg, settings.runPushOffDeg),
    flatFromNumber: 0.18,
    heelOffNumber: mix(0.55, 0.3, runNumber),
    liftM: styled(settings.walkFootLiftM, settings.runFootLiftM) * legSizeNumber,
    // The foot is highest before the middle of its swing: sooner in a run, whose heel kicks up behind.
    liftPeakNumber: mix(0.42, 0.34, runNumber),
    hipsDropM: styled(settings.walkHipsDropM, settings.runHipsDropM) * legSizeNumber,
    // Walking, the hips are highest over the standing leg; running, lowest there and highest in the air.
    bobM: mix((settings.walkBouncePct / 100) * 0.025 * moveNumber, (-settings.runBouncePct / 100) * 0.035, runNumber) * legSizeNumber,
    // Walking, the hips are highest a little after the body passes over the foot, as the heel lifts to push off.
    bobLate: 0.04 * (1 - runNumber),
    reachNumber: mix(STANDING_REACH_PCT, STRIDE_REACH_PCT, moveNumber) / 100,
    hipTurnDeg: styled(settings.walkHipTurnDeg, settings.runHipTurnDeg),
    hipTiltDeg: styled(settings.walkHipTiltDeg, settings.runHipTiltDeg),
    hipSwayM: styled(settings.walkHipSwayM, settings.runHipSwayM) * legSizeNumber,
    shoulderTurnDeg: styled(settings.walkShoulderTurnDeg, settings.runShoulderTurnDeg),
    leanDeg: styled(settings.walkLeanDeg, settings.runLeanDeg),
    armSwingDeg: styled(settings.walkArmSwingDeg, settings.runArmSwingDeg),
    elbowBendDeg: styled(settings.walkElbowBendDeg, settings.runElbowBendDeg),
    armLag: mix(0.04, 0.07, runNumber),
    headSteadyNumber: settings.headSteadyPct / 100,
    hipsBaseHeightM: 0,
  };
  // The hips ride as high as the settings ask, or as high as lets each leg reach its planted foot through the
  // whole of its time on the ground without ever straightening: whichever is lower. The right leg does half a
  // cycle later what the left does.
  let highestBaseM = measures.standingHipsHeightM - gait.hipsDropM;
  const sampleCount = 48;
  for (let sampleIndex = 0; sampleIndex <= sampleCount; sampleIndex += 1) {
    const strideNumber = (gait.groundNumber * sampleIndex) / sampleCount;
    highestBaseM = Math.min(highestBaseM, highestHipsM(strideNumber, gait) - hipsBobM(strideNumber, gait));
  }
  gait.hipsBaseHeightM = highestBaseM;
  resolvedGait = gait;
  return gait;
}

/** How long one cycle of two steps takes at a speed, in seconds: advance stridePct by 100 times deltaSec over this. */
export function cycleDurationSec(speedMPerSec, settings = STANDARD_GAIT, measures = STANDARD_MEASURES) {
  return gaitAtSpeed(speedMPerSec, settings, measures).cycleDurationSec;
}

/**
 * How a speed is moved at: how long a cycle takes, how much of it each foot is planted (groundPct: the left from
 * stridePct 0, the right from 50), how much of the gait is the run's (runPct: 0 walking, 100 running, between
 * them jogging) and how much is moving at all (movePct: 0 standing, 100 from a slow walk up).
 */
export function gaitTiming(speedMPerSec, settings = STANDARD_GAIT, measures = STANDARD_MEASURES) {
  const gait = gaitAtSpeed(speedMPerSec, settings, measures);
  return { cycleDurationSec: gait.cycleDurationSec, groundPct: 100 * gait.groundNumber, runPct: 100 * gait.runNumber, movePct: 100 * gait.moveNumber };
}

/** A foot on the ground: its joint's place and the foot's pitch, rolled on its heel (toes up) or on its front (heel up) from where it would lie flat. */
function footOnGround(flatForwardM, pitchDeg, sideX, gait) {
  const { measures } = gait;
  const pivotForwardM = pitchDeg < 0 ? -measures.footHeelBackM : measures.footPivotForwardM;
  const pitchRad = degrees(pitchDeg);
  const alongM = pivotForwardM + measures.ankleHeightM * Math.sin(pitchRad) - pivotForwardM * Math.cos(pitchRad);
  const outRad = degrees(gait.toeOutDeg);
  return { positionM: [sideX * (gait.widthM + Math.sin(outRad) * alongM), measures.ankleHeightM * Math.cos(pitchRad) + pivotForwardM * Math.sin(pitchRad), flatForwardM + Math.cos(outRad) * alongM], pitchDeg, outDeg: gait.toeOutDeg };
}

/** A planted foot, part of the way through its time on the ground: it lands on its heel, lies flat as the body passes over, and rolls onto its front to push off, its heel rising fastest as it leaves. */
function plantedFoot(stanceNumber, sideX, gait) {
  const pitchDeg = stanceNumber < gait.flatFromNumber ? -gait.strikePitchDeg * (1 - smooth(stanceNumber / gait.flatFromNumber)) : gait.pushPitchDeg * Math.max(0, (stanceNumber - gait.heelOffNumber) / (1 - gait.heelOffNumber)) ** 1.6;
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
  // How the foot is moving as it lifts and as it lands, for each share of the swing.
  const [lifting, justBefore, landing, justAfter] = [plantedFoot(1, sideX, gait), plantedFoot(0.999, sideX, gait), plantedFoot(0, sideX, gait), plantedFoot(0.001, sideX, gait)];
  const rateNumber = ((1 - gait.groundNumber) / gait.groundNumber) * 1000;
  const along = (axisIndex) => eased(lifting.positionM[axisIndex], landing.positionM[axisIndex], (lifting.positionM[axisIndex] - justBefore.positionM[axisIndex]) * rateNumber, (justAfter.positionM[axisIndex] - landing.positionM[axisIndex]) * rateNumber, swingNumber);
  const pitchDeg = eased(lifting.pitchDeg, landing.pitchDeg, (lifting.pitchDeg - justBefore.pitchDeg) * rateNumber * 0.5, (justAfter.pitchDeg - landing.pitchDeg) * rateNumber, swingNumber);
  const liftNumber = swingNumber / (swingNumber + (gait.liftPeakNumber / (1 - gait.liftPeakNumber)) * (1 - swingNumber));
  // However high the settings lift it, the foot stays well below the hip: the knee folds, never the whole leg.
  const mostHeightM = measures.standingHipsHeightM + measures.hipJointM[1] - 0.45 * measures.legLengthM;
  const liftedM = softBelow(along(1) + gait.liftM * Math.sin(Math.PI * liftNumber) ** 2, Math.max(mostHeightM, measures.ankleHeightM), 0.1 * measures.legLengthM);
  // The whole foot clears the ground on its way through, its tip and its heel too.
  const pitchRad = degrees(pitchDeg);
  const clearM = measures.ankleHeightM * Math.cos(pitchRad) + (pitchDeg < 0 ? measures.footHeelBackM : measures.footTipForwardM) * Math.abs(Math.sin(pitchRad)) + 0.008 * (measures.legSizePct / 100) * gait.moveNumber;
  const clearingNumber = smooth(Math.min(swingNumber, 1 - swingNumber) / 0.15);
  return { positionM: [along(0), liftedM + clearingNumber * Math.min(1, gait.moveNumber * 4) * softAbove(clearM - liftedM), along(2)], pitchDeg, outDeg: gait.toeOutDeg, clearingNumber, bendingNumber: Math.min(smooth(swingNumber / 0.06), smooth((1 - swingNumber) / 0.3)) };
}

/** How the hips turn through the stride: toward the leg that steps, the standing leg's side up, leaning with the speed. */
function hipsTurnAt(strideNumber, gait) {
  return turned(aboutY(degrees(-gait.hipTurnDeg * cycle(strideNumber))), aboutZ(degrees(gait.hipTiltDeg * cycle(strideNumber - gait.groundNumber / 2))), aboutX(degrees(0.35 * gait.leanDeg)));
}

/** How far the hips shift toward the standing foot. */
function hipsSwayM(strideNumber, gait) {
  return gait.hipSwayM * cycle(strideNumber - gait.groundNumber / 2);
}

/** How far the hips rise and fall, twice a cycle. */
function hipsBobM(strideNumber, gait) {
  return gait.bobM * cycle(2 * (strideNumber - gait.groundNumber / 2 - gait.bobLate));
}

/** The highest the hips can be at a place in the left foot's time on the ground with the leg still reaching it, short of straight. */
function highestHipsM(strideNumber, gait) {
  const { measures } = gait;
  const foot = plantedFoot(Math.min(strideNumber / gait.groundNumber, 1), 1, gait);
  const hipJoint = rotatePoint(hipsTurnAt(strideNumber, gait), measures.offsetsM.left_upper_leg);
  const acrossM = foot.positionM[0] - hipsSwayM(strideNumber, gait) - hipJoint[0];
  const forwardM = foot.positionM[2] - measures.hipsForwardM - hipJoint[2];
  return foot.positionM[1] - hipJoint[1] + Math.sqrt(Math.max((gait.reachNumber * measures.legLengthM) ** 2 - acrossM ** 2 - forwardM ** 2, 0));
}

/** How the arms hang, standing: where a body's arms are made to lie. */
const RELAXED_ARM_DOWN_DEG = 90 - IDLE_ARM_OUT_DEG;

/**
 * The pose of a character moving along the ground at a speed, stridePct of the way through its stride (0 to 100): 0 is
 * the left foot landing, 50 the right. At speed 0 it stands, breathing; idlePct (0 to 100) is where it is in
 * that. dipPct (0 to 100) sinks it as a landing does. Advance stridePct by 100 times deltaSec over cycleDurationSec(speed).
 * Answers { hipsPositionM, rotations }: where the hips are, in metres, and each bone's own rotation, [x, y, z, w].
 */
export function movingPose({ speedMPerSec = 0, stridePct = 0, idlePct = 0, dipPct = 0, settings = STANDARD_GAIT, measures = STANDARD_MEASURES } = {}) {
  const gait = gaitAtSpeed(speedMPerSec, settings, measures);
  const strideNumber = stridePct / 100 - Math.floor(stridePct / 100);
  const stillNumber = 1 - gait.moveNumber;
  const breathDeg = wave(idlePct / 100) * settings.idleBreathDeg * stillNumber;
  const driftDeg = wave(idlePct / 100 + 0.2) * settings.idleSwayDeg * stillNumber;
  const dipNumber = clamp(dipPct / 100, 0, 1);

  const hipsTurn = hipsTurnAt(strideNumber, gait);
  const hipsYawDeg = -gait.hipTurnDeg * cycle(strideNumber);
  const hipsTiltDeg = gait.hipTiltDeg * cycle(strideNumber - gait.groundNumber / 2);
  // The shoulders turn against the hips, the arm opposite the stepping leg coming forward; the head stays looking ahead.
  const chestYawDeg = gait.shoulderTurnDeg * cycle(strideNumber - 0.02);
  const trunkYawDeg = chestYawDeg - hipsYawDeg;
  const { leanDeg, headSteadyNumber } = gait;

  const arm = (sideX) => {
    const forwardNumber = -sideX * cycle(strideNumber - gait.armLag);
    // How far the arm is ahead of the body, and how far behind: each nothing on the other side, with a soft corner between.
    const [aheadNumber, behindNumber] = [0.5 * (forwardNumber + Math.sqrt(forwardNumber ** 2 + 0.01)), 0.5 * (-forwardNumber + Math.sqrt(forwardNumber ** 2 + 0.01))];
    return {
      down: mix(RELAXED_ARM_DOWN_DEG - 7 * gait.runNumber, 62, dipNumber),
      // The arms hang plumb however far the body leans, and swing about there.
      forward: mix(gait.armSwingDeg * forwardNumber - 0.8 * leanDeg + sideX * driftDeg, 18, dipNumber),
      // The elbow closes a little as the hand comes up in front and opens as it goes behind; a walk's, carried almost straight, closes more.
      bend: mix(gait.elbowBendDeg * (1 + 0.08 * aheadNumber - 0.2 * behindNumber) + 14 * gait.moveNumber * (1 - gait.runNumber) * aheadNumber, 30, dipNumber),
      inward: 10 * gait.runNumber * smooth(aheadNumber),
    };
  };
  const hipsPositionM = [hipsSwayM(strideNumber, gait), gait.hipsBaseHeightM + hipsBobM(strideNumber, gait) - 0.105 * (measures.legSizePct / 100) * dipNumber, measures.hipsForwardM - 0.025 * (measures.legSizePct / 100) * dipNumber];
  const hipsRotation = turned(hipsTurn, aboutX(degrees(13 * dipNumber)));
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
  return solvePose(
    {
      hipsPositionM,
      hipsRotation,
      spineRotation: turned(aboutY(degrees(0.4 * trunkYawDeg)), aboutZ(degrees(-0.6 * hipsTiltDeg)), aboutX(degrees(0.35 * leanDeg + 0.67 * breathDeg + 8 * dipNumber))),
      chestRotation: turned(aboutY(degrees(0.6 * trunkYawDeg)), aboutZ(degrees(-0.3 * hipsTiltDeg)), aboutX(degrees(0.3 * leanDeg + breathDeg + 5 * dipNumber))),
      neckRotation: aboutX(degrees(-0.4 * leanDeg * headSteadyNumber)),
      headRotation: turned(aboutY(degrees(-headSteadyNumber * chestYawDeg + driftDeg)), aboutZ(degrees(-0.1 * hipsTiltDeg * headSteadyNumber)), aboutX(degrees(-0.6 * leanDeg * headSteadyNumber - 1.3 * breathDeg - 8 * dipNumber))),
      arms: { left: arm(1), right: arm(-1) },
      feet: { left: foot(strideNumber, "left", 1), right: foot((strideNumber + 0.5) % 1, "right", -1) },
    },
    measures,
  );
}

/**
 * The pose of a character in the air. riseSpeedMPerSec is how fast it's going up (below zero, coming down): it
 * stretches as it rises and gathers its legs as it falls. splitPct (0 to 100) keeps a run's split legs, with
 * the left leg ahead when isLeftAhead; driftPct (0 to 100, round and round) keeps it alive while it hangs.
 */
export function airPose({ riseSpeedMPerSec = 0, splitPct = 0, isLeftAhead = true, driftPct = 0, settings = STANDARD_GAIT, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const fallingNumber = smooth((2 - riseSpeedMPerSec) / 4);
  const splitNumber = clamp(splitPct / 100, 0, 1);
  const driftNumber = wave(driftPct / 100);
  const flutterNumber = wave((driftPct / 100) * 2 + 0.3);
  const leadSideX = isLeftAhead ? 1 : -1;
  const widthM = mix(measures.hipWidthM, measures.stanceAcrossM, mix(0.6, 0.3, splitNumber));
  const foot = (sideX) => {
    const aheadNumber = sideX * leadSideX;
    const gathered = aheadNumber > 0 ? { upM: 0.12 + 0.012 * driftNumber, forwardM: 0.09 + 0.015 * flutterNumber, pitchDeg: 22 } : { upM: 0.07 - 0.012 * driftNumber, forwardM: -0.07 - 0.015 * flutterNumber, pitchDeg: 30 };
    const upM = mix(0.02, gathered.upM, fallingNumber) + splitNumber * (aheadNumber > 0 ? 0.07 : 0.03);
    const forwardM = mix(-0.03, gathered.forwardM, fallingNumber) + splitNumber * aheadNumber * 0.12;
    return { positionM: [sideX * widthM, measures.ankleHeightM + upM * legSizeNumber, measures.stanceForwardM + forwardM * legSizeNumber], pitchDeg: mix(34, gathered.pitchDeg, fallingNumber), outDeg: (STANCE_TOE_OUT_DEG / 2) * (1 - splitNumber) };
  };
  const arm = (sideX) => ({ down: mix(38, 42 + sideX * 4 * driftNumber, fallingNumber), forward: mix(52, 12 + sideX * 3 * flutterNumber, fallingNumber) - splitNumber * sideX * leadSideX * 30, bend: mix(14, 24 + sideX * 4 * flutterNumber, fallingNumber) + 30 * splitNumber });
  const leanDeg = settings.runLeanDeg * splitNumber * 0.5;
  return solvePose(
    {
      hipsPositionM: [0, measures.standingHipsHeightM + 0.045 * legSizeNumber * (1 - fallingNumber), measures.hipsForwardM],
      hipsRotation: aboutX(degrees(mix(-2, 3 + driftNumber, fallingNumber) + leanDeg)),
      spineRotation: aboutX(degrees(mix(-3, -2, fallingNumber))),
      chestRotation: aboutX(degrees(mix(-3, -3 - driftNumber, fallingNumber))),
      headRotation: aboutX(degrees(mix(-6, 6, fallingNumber) - leanDeg)),
      arms: { left: arm(1), right: arm(-1) },
      feet: { left: foot(1), right: foot(-1) },
    },
    measures,
  );
}

/** Pushing off the ground: from a crouch (pushPct 0) to a full stretch (pushPct 100), toes pointing, arms thrown up. */
export function jumpPose({ pushPct = 0, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const pushNumber = smooth(pushPct / 100);
  const foot = (sideX) => ({ positionM: [sideX * measures.stanceAcrossM, measures.ankleHeightM + 0.05 * legSizeNumber * pushNumber, measures.stanceForwardM + 0.01 * legSizeNumber * pushNumber], pitchDeg: 34 * pushNumber, outDeg: STANCE_TOE_OUT_DEG });
  const arm = { down: mix(66, 38, pushNumber), forward: mix(-34, 52, pushNumber), bend: mix(34, 14, pushNumber) };
  return solvePose(
    {
      hipsPositionM: [0, measures.standingHipsHeightM + mix(-0.11, 0.045, pushNumber) * legSizeNumber, measures.hipsForwardM + mix(-0.03, 0, pushNumber) * legSizeNumber],
      hipsRotation: aboutX(degrees(mix(14, -2, pushNumber))),
      spineRotation: aboutX(degrees(mix(9, -3, pushNumber))),
      chestRotation: aboutX(degrees(mix(6, -3, pushNumber))),
      headRotation: aboutX(degrees(mix(-10, -6, pushNumber))),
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

// ---- A mover: the gait played frame by frame ----

/** How long a landing takes, how hard a fall sinks it fully, and how long the body takes to turn between the ground's poses and the air's. */
const LANDING_DURATION_SEC = 0.3;
const FULL_LANDING_SPEED_M_PER_SEC = 7;
const TAKE_OFF_DURATION_SEC = 0.1;
const TOUCH_DOWN_DURATION_SEC = 0.07;
const IDLE_DURATION_SEC = 3;
const FALL_DRIFT_DURATION_SEC = 0.8;
/** How quickly the stride follows a change of speed: most of the way in about a tenth of a second. */
const SPEED_FOLLOW_PER_SEC = 14;

/**
 * Plays the gait frame by frame. Each frame, give update the time since the last and how the character is
 * moving, and it answers the pose: standing, walking, jogging or running at the speed, in the air when it
 * leaves the ground, and sinking into the landing when it comes back down, harder the faster it fell.
 *
 * given.settings: a gait, from readGait; the standard's when left out. given.measures: the rig's, from
 * gaitMeasures. Both can be set again later (mover.settings, mover.measures).
 */
export function createMover(given = {}) {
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
    update(deltaSec, { speedMPerSec = 0, isOnGround = true, riseSpeedMPerSec = 0 } = {}) {
      const stepSec = Math.max(0, deltaSec);
      const wantedSpeedMPerSec = clamp(Number.isFinite(speedMPerSec) ? speedMPerSec : 0, 0, speedOnLegsMPerSec(fastestSpeedMPerSec(mover.settings), mover.measures));
      mover.speedMPerSec += (wantedSpeedMPerSec - mover.speedMPerSec) * (1 - Math.exp(-stepSec * SPEED_FOLLOW_PER_SEC));
      if (Math.abs(wantedSpeedMPerSec - mover.speedMPerSec) < 0.001) mover.speedMPerSec = wantedSpeedMPerSec;
      const timing = gaitTiming(mover.speedMPerSec, mover.settings, mover.measures);
      idleSec = (idleSec + stepSec) % IDLE_DURATION_SEC;

      if (isOnGround && !mover.isOnGround) {
        // Touching down: the faster it fell, the deeper it sinks.
        landingDepthPct = 100 * clamp(-fallSpeedMPerSec / FULL_LANDING_SPEED_M_PER_SEC, 0.15, 1);
        landingSec = 0;
        turn = { fromPose: lastPose, elapsedSec: 0, durationSec: TOUCH_DOWN_DURATION_SEC };
      } else if (!isOnGround && mover.isOnGround) {
        airSec = 0;
        isLeftAhead = cycle(mover.stridePct / 100) > 0;
        turn = { fromPose: lastPose, elapsedSec: 0, durationSec: TAKE_OFF_DURATION_SEC };
      }
      mover.isOnGround = isOnGround;

      let pose;
      if (isOnGround) {
        // Standing still, the stride waits where the left foot is about to lift, so the first step starts by lifting it.
        if (timing.movePct === 0) mover.stridePct = timing.groundPct;
        else mover.stridePct = (mover.stridePct + (100 * stepSec) / timing.cycleDurationSec) % 100;
        landingSec += stepSec;
        const dipPct = (landingDepthPct / 100) * landingDipPct(100 * Math.min(landingSec / LANDING_DURATION_SEC, 1));
        pose = movingPose({ speedMPerSec: mover.speedMPerSec, stridePct: mover.stridePct, idlePct: (100 * idleSec) / IDLE_DURATION_SEC, dipPct, settings: mover.settings, measures: mover.measures });
        mover.movementName = timing.movePct < 50 ? "stand" : timing.runPct < 10 ? "walk" : timing.runPct < 90 ? "jog" : "run";
      } else {
        airSec += stepSec;
        fallSpeedMPerSec = riseSpeedMPerSec;
        pose = airPose({ riseSpeedMPerSec, splitPct: timing.movePct * mix(0.5, 1, timing.runPct / 100), isLeftAhead, driftPct: ((100 * airSec) / FALL_DRIFT_DURATION_SEC) % 100, settings: mover.settings, measures: mover.measures });
        mover.movementName = "air";
      }
      if (turn) {
        turn.elapsedSec += stepSec;
        if (turn.elapsedSec >= turn.durationSec || !turn.fromPose) turn = null;
        else pose = blendPoses(turn.fromPose, pose, 100 * smooth(turn.elapsedSec / turn.durationSec));
      }
      lastPose = pose;
      return pose;
    },
  };
  let [idleSec, airSec, landingSec, landingDepthPct, fallSpeedMPerSec, isLeftAhead] = [0, 0, LANDING_DURATION_SEC, 0, 0, true];
  let turn = null;
  let lastPose = null;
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
