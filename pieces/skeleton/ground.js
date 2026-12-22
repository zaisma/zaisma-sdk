/**
 * Feet on the ground that's really there. A pose is made for flat ground at the body's own height; this sets each
 * foot on what is under it (a slope, a stair, a kerb), tips a planted foot to the slope, brings the hips down far
 * enough for both legs to reach, and bends the legs again to match, knees forward.
 *
 * It asks the game for the ground through one callback and needs nothing else: no level, no physics, no engine.
 * MIT licensed, like the rest of the skeleton.
 */

import { SkeletonError, rotatePoint } from "./index.js";
import { STANDARD_MEASURES, poseJoints, solveLegs } from "./gait.js";
import { mixRotations } from "./layers.js";

/** What foot placement goes by unless told otherwise: the highest step up or down a foot follows, and the steepest ground it tips to. */
export const FOOT_PLACEMENT_DEFAULTS = Object.freeze({ maximumStepM: 0.45, maximumSlopeDeg: 50 });

/** A sole this far off the pose's flat ground is in the air: it doesn't tip to the slope under it. */
const PLANTED_WITHIN_M = 0.06;
/** How much further ahead a foot in the air looks for the ground than a planted one, so it's up before the stair is. */
const SWING_LOOK_AHEAD_M = 0.12;
/** Looks under a foot within this much of one straight line are one slope, on the default body's legs. */
const ONE_SLOPE_WITHIN_M = 0.012;
/** Ground that moves under a foot this much in a frame, this fast, is an edge (a stair, a kerb): the foot comes onto it within the moment below instead of at once. */
const EDGE_FROM_M = 0.05;
const EDGE_FROM_M_PER_SEC = 8;
const EDGE_FOLLOW_PER_SEC = 34;
/** How quickly a foot's tip follows the slope, and the hips follow the feet. */
const TIP_FOLLOW_PER_SEC = 22;
const HIPS_FOLLOW_PER_SEC = 10;
/** Where the hips sit between the lower foot's ground (0) and the higher foot's (1). */
const HIPS_SHARE_NUMBER = 0.4;
/** The most of its length a leg reaches for the ground. */
const REACH_NUMBER = 0.995;
const SIDES = [
  { side: "left", sideX: 1 },
  { side: "right", sideX: -1 },
];
const IDENTITY = [0, 0, 0, 1];
const UP = [0, 1, 0];

const smooth = (number) => {
  const clampedNumber = Math.min(1, Math.max(0, number));
  return clampedNumber * clampedNumber * (3 - 2 * clampedNumber);
};
const multiply = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
/** The shortest turn that takes straight up to a direction. */
const fromUp = ([x, y, z]) => {
  const scalarNumber = 1 + y;
  const lengthNumber = Math.hypot(z, -x, scalarNumber) || 1;
  return [z / lengthNumber, 0, -x / lengthNumber, scalarNumber / lengthNumber];
};
/** A decaying offset that comes to rest without overshooting: what's left of it after a step. */
const settle = (state, perSec, stepSec) => {
  const fadeNumber = Math.exp(-perSec * stepSec);
  const pull = state.speed + perSec * state.offset;
  state.offset = (state.offset + pull * stepSec) * fadeNumber;
  state.speed = (state.speed - pull * perSec * stepSec) * fadeNumber;
};

/**
 * Foot placement for one body. place(pose, deltaSec, { groundAt, bodyHeightM, measures, weightPct, maximumStepM,
 * maximumSlopeDeg }) answers the pose with its feet on the ground:
 *
 * - groundAt(xM, zM) is the game's: the ground under a place given in the body's own axes (x to its left, z the way
 *   it faces, from where it stands), as { heightM, normal } (how far above the body's own ground level, and which
 *   way the ground faces, [x, y, z] in the same axes), or as the height alone, or null where there's no ground.
 * - bodyHeightM is how high the body stands in the world. Only its changes matter: when the game lifts the body
 *   onto a stair in one go, the feet stay where they were and the hips come up after them.
 * - weightPct fades it in and out (0 leaves the pose as it is and asks for no ground at all).
 *
 * reset() forgets the ground it was standing on, for a body that was moved somewhere else.
 */
export function createFootPlacement() {
  const feet = {
    left: { isSet: false, groundM: 0, groundWorldM: 0, edge: { offset: 0, speed: 0 }, normal: [0, 1, 0] },
    right: { isSet: false, groundM: 0, groundWorldM: 0, edge: { offset: 0, speed: 0 }, normal: [0, 1, 0] },
  };
  /** The joints of the pose being placed, filled again each frame. */
  const placedJoints = {};
  let hipsOffsetM = null;
  let lastBodyHeightM = 0;
  let lastWeightNumber = 0;
  let isLeaving = false;
  const reset = () => {
    for (const { side } of SIDES) Object.assign(feet[side], { isSet: false, groundM: 0, edge: { offset: 0, speed: 0 }, normal: [0, 1, 0] });
    hipsOffsetM = null;
  };

  return {
    reset,
    place(pose, deltaSec, { groundAt, bodyHeightM = 0, measures = STANDARD_MEASURES, weightPct = 100, maximumStepM = FOOT_PLACEMENT_DEFAULTS.maximumStepM, maximumSlopeDeg = FOOT_PLACEMENT_DEFAULTS.maximumSlopeDeg } = {}) {
      if (typeof groundAt !== "function") throw new SkeletonError("bad_ground", "Foot placement needs groundAt, a function that answers the ground under a place.", "groundAt", "Pass groundAt(xM, zM), answering { heightM, normal } in the body's own axes, or null where there's no ground.");
      const weightNumber = Math.min(1, Math.max(0, weightPct / 100));
      if (weightNumber === 0) {
        reset();
        lastWeightNumber = 0;
        return pose;
      }
      // Fading away, the body is off the ground: its feet go up with it, never drawn down after the ground it left.
      if (weightNumber !== lastWeightNumber || weightNumber === 1) isLeaving = weightNumber < lastWeightNumber;
      lastWeightNumber = weightNumber;
      const stepSec = Math.max(0, deltaSec);
      const leastNormalY = Math.cos((maximumSlopeDeg * Math.PI) / 180);
      const mostSlopeNumber = Math.tan((maximumSlopeDeg * Math.PI) / 180);
      const sizeNumber = measures.legSizePct / 100;
      const joints = poseJoints(pose, measures, placedJoints);
      const hipsRotation = pose.rotations.hips ?? IDENTITY;
      // Further than a step since it last stood: it climbed, fell or was moved there, and stands afresh.
      if (Math.abs(bodyHeightM - lastBodyHeightM) > maximumStepM) {
        reset();
        lastBodyHeightM = bodyHeightM;
      }
      // The game moved the body up or down by this much since the last frame.
      const bodyRiseM = bodyHeightM - lastBodyHeightM;
      lastBodyHeightM = bodyHeightM;
      const sample = (xM, zM) => {
        const answer = groundAt(xM, zM);
        if (answer === null || answer === undefined) return null;
        const heightM = typeof answer === "number" ? answer : answer.heightM;
        if (!Number.isFinite(heightM) || Math.abs(heightM) > maximumStepM) return null;
        return { heightM, normal: typeof answer === "number" ? null : (answer.normal ?? null) };
      };

      const placed = {};
      for (const { side, sideX } of SIDES) {
        const state = feet[side];
        const joint = joints[`${side}_foot`];
        const [ankleX, ankleY, ankleZ] = joint.positionM;
        const ahead = rotatePoint(joint.rotation, [0, 0, 1]);
        const aheadLengthNumber = Math.hypot(ahead[0], ahead[2]) || 1;
        const heading = [ahead[0] / aheadLengthNumber, ahead[2] / aheadLengthNumber];
        const heelY = ankleY + rotatePoint(joint.rotation, [0, -measures.ankleHeightM, -measures.footHeelBackM])[1];
        const frontY = ankleY + rotatePoint(joint.rotation, [0, -measures.ankleHeightM, measures.footPivotForwardM])[1];
        const plantedNumber = 1 - smooth(Math.min(heelY, frontY) / (PLANTED_WITHIN_M * sizeNumber));
        // Three looks a foot: under its joint, its heel and its front (further ahead while it's in the air). Where they
        // lie on one slope the foot stands on the slope at its joint, tipped to it; where they don't (a stair's edge),
        // it stands on the highest, flat.
        const frontM = measures.footPivotForwardM + SWING_LOOK_AHEAD_M * sizeNumber * (1 - plantedNumber);
        const heelM = measures.footHeelBackM;
        const under = sample(ankleX, ankleZ);
        const front = sample(ankleX + heading[0] * frontM, ankleZ + heading[1] * frontM);
        const heel = sample(ankleX - heading[0] * heelM, ankleZ - heading[1] * heelM);
        let groundM = 0;
        let normal = UP;
        const slopeNumber = heel && front ? (front.heightM - heel.heightM) / (frontM + heelM) : 0;
        const isOneSlope = under && heel && front && Math.abs(slopeNumber) <= mostSlopeNumber && Math.abs(heel.heightM + slopeNumber * heelM - under.heightM) < ONE_SLOPE_WITHIN_M * sizeNumber;
        if (isOneSlope) {
          groundM = under.heightM;
          if (under.normal) normal = under.normal;
          else {
            const lengthNumber = Math.hypot(slopeNumber, 1);
            normal = [(-slopeNumber * heading[0]) / lengthNumber, 1 / lengthNumber, (-slopeNumber * heading[1]) / lengthNumber];
          }
        } else {
          let highest = null;
          for (const look of [under, front, heel]) if (look && (!highest || look.heightM > highest.heightM)) highest = look;
          groundM = highest?.heightM ?? 0;
        }
        if (normal[1] < leastNormalY) normal = UP;
        if (isLeaving) groundM = Math.max(groundM, Math.min(state.groundM, 0));
        state.groundM = groundM;

        // The ground under this foot in the world. An edge is taken up over a moment, wherever the body is by then.
        const groundWorldM = bodyHeightM + groundM;
        if (state.isSet && stepSec > 0) {
          const jumpM = groundWorldM - state.groundWorldM;
          if (!isLeaving && Math.abs(jumpM) > EDGE_FROM_M * sizeNumber && Math.abs(jumpM) > EDGE_FROM_M_PER_SEC * stepSec) state.edge.offset -= jumpM;
          settle(state.edge, EDGE_FOLLOW_PER_SEC, stepSec);
          const followNumber = 1 - Math.exp(-TIP_FOLLOW_PER_SEC * stepSec);
          state.normal = [0, 1, 2].map((index) => state.normal[index] + (normal[index] - state.normal[index]) * followNumber);
        } else if (!state.isSet) {
          Object.assign(state, { isSet: true, edge: { offset: 0, speed: 0 }, normal: [...normal] });
        }
        state.groundWorldM = groundWorldM;
        // Never under the ground that's there, however late the foot is in coming up to it.
        let riseM = Math.max(groundM + state.edge.offset, groundM - Math.max(0, Math.min(heelY, frontY)));
        // A foot coming down onto a slope, before it's tipped to it, keeps its heel and toes out of it.
        const clearM = Math.max(heel ? heel.heightM - heelY : -Infinity, front ? front.heightM - frontY : -Infinity);
        if (clearM > riseM) riseM += (clearM - riseM) * (1 - plantedNumber);
        const normalLengthNumber = Math.hypot(...state.normal) || 1;
        const shownNormal = state.normal.map((axisNumber) => axisNumber / normalLengthNumber);
        const tipNumber = plantedNumber * weightNumber;
        // Tipped to the slope, the joint stands a little higher over the ground than on the flat.
        const tipRiseM = measures.ankleHeightM * (1 / Math.max(shownNormal[1], leastNormalY) - 1) * tipNumber;
        placed[side] = {
          positionM: [ankleX, ankleY + riseM * weightNumber + tipRiseM, ankleZ],
          rotation: tipNumber > 0 ? multiply(mixRotations(IDENTITY, fromUp(shownNormal), tipNumber), joint.rotation) : joint.rotation,
          kneeForward: rotatePoint([0, Math.sin((sideX * 7 * Math.PI) / 360), 0, Math.cos((sideX * 7 * Math.PI) / 360)], [heading[0], 0, heading[1]]),
          riseM: riseM * weightNumber,
        };
      }

      // The hips come down to the lower foot, and part of the way back up to the higher one; never higher than both
      // legs reach. They follow that through a spring, so a foot that lifts off a low step doesn't jolt them up.
      let reachOffsetM = Infinity;
      for (const { side } of SIDES) {
        const hipJoint = rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]);
        const footM = placed[side].positionM;
        const [acrossM, forwardM] = [footM[0] - pose.hipsPositionM[0] - hipJoint[0], footM[2] - pose.hipsPositionM[2] - hipJoint[2]];
        reachOffsetM = Math.min(reachOffsetM, footM[1] - hipJoint[1] + Math.sqrt(Math.max((REACH_NUMBER * measures.legLengthM) ** 2 - acrossM ** 2 - forwardM ** 2, 0)) - pose.hipsPositionM[1]);
      }
      const [lowerM, higherM] = [Math.min(placed.left.riseM, placed.right.riseM), Math.max(placed.left.riseM, placed.right.riseM)];
      const wantedHipsOffsetM = Math.min(lowerM + HIPS_SHARE_NUMBER * (higherM - lowerM), reachOffsetM);
      if (hipsOffsetM === null) hipsOffsetM = wantedHipsOffsetM;
      else {
        // Lifted onto a stair in one go, the hips stay where they were in the world and come up from there.
        if (!isLeaving && Math.abs(bodyRiseM) > EDGE_FROM_M * sizeNumber && Math.abs(bodyRiseM) > EDGE_FROM_M_PER_SEC * stepSec) hipsOffsetM -= bodyRiseM;
        hipsOffsetM += (wantedHipsOffsetM - hipsOffsetM) * (1 - Math.exp(-HIPS_FOLLOW_PER_SEC * stepSec));
      }
      hipsOffsetM = Math.min(maximumStepM, Math.max(-maximumStepM, hipsOffsetM));
      // Fading away (a jump, a vault), what's left of it goes with the fade: none is let go of at once at its end.
      let hipsY = pose.hipsPositionM[1] + Math.min(hipsOffsetM * weightNumber, reachOffsetM);
      // Never lower than keeps the legs from folding right up under a body on a high step.
      hipsY = Math.max(hipsY, pose.hipsPositionM[1] - maximumStepM);
      const hipsPositionM = [pose.hipsPositionM[0], hipsY, pose.hipsPositionM[2]];
      return { ...pose, hipsPositionM, rotations: { ...pose.rotations, ...solveLegs(hipsPositionM, hipsRotation, placed, measures) } };
    },
  };
}

/** Each foot's sole in a pose: the heel and the front of it ([x, y, z] in the body's axes), for a game or a test that wants to know where the feet came down. */
export function soleOf(pose, measures = STANDARD_MEASURES) {
  const joints = poseJoints(pose, measures);
  const answer = {};
  for (const { side } of SIDES) {
    const joint = joints[`${side}_foot`];
    const pointOnFoot = (offsetM) => rotatePoint(joint.rotation, offsetM).map((axisM, index) => axisM + joint.positionM[index]);
    answer[side] = { heelM: pointOnFoot([0, -measures.ankleHeightM, -measures.footHeelBackM]), frontM: pointOnFoot([0, -measures.ankleHeightM, measures.footPivotForwardM]) };
  }
  return answer;
}
