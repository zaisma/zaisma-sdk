// Standing feet for the Zaisma gait: where each foot is while the body stands, stops or turns on the spot. A foot
// stays where it is on the ground while the body above it turns or drifts, and steps back under the body when it
// has been left too far behind or turned too far: one foot at a time, the worse one first. So a body that stops
// plants its feet where they are and brings them together in a step or two, and one that turns in place steps
// round instead of spinning on the spot. Used by the mover in gait.js. No engine, no dependencies. MIT licensed.

import { STANCE_TOE_OUT_DEG } from "./index.js";

/** How far from where it stands a foot may be left before it steps back, on the default body's legs, and how far round it may be turned. */
const STEP_FROM_M = 0.09;
const STEP_FROM_DEG = 38;
/** A body that has stood still this long tidies its feet: one this far out of place (a share of what makes it step) steps home. */
const TIDY_AFTER_SEC = 0.1;
const TIDY_FROM_NUMBER = 0.14;
/** How long a step takes, on the default body's legs: an unhurried one, and the quickest one of a body turning fast. */
const STEP_DURATION_SEC = 0.2;
const QUICKEST_STEP_DURATION_SEC = 0.11;
/** A body that stops brings both feet under it in one motion: the second sets off this far through the first's step (a share of it), sooner when it was left well behind (this far, on the default body's legs), and each takes this share of an unhurried step's time. */
const STOP_OVERLAP_FROM_NUMBER = 0.55;
const LEFT_BEHIND_OVERLAP_FROM_NUMBER = 0.25;
const LEFT_BEHIND_FROM_M = 0.16;
const STOP_STEP_SHARE_NUMBER = 0.75;
/** The second of them skims the ground, lifted this share of a step's height, so the body never hangs with both feet up. */
const STOP_SECOND_LIFT_SHARE_NUMBER = 0.45;
/** How high a step lifts the foot: a little, and more the further it goes, up to a most. */
const STEP_LIFT_M = 0.028;
const STEP_LIFT_PER_M = 0.22;
const MOST_STEP_LIFT_M = 0.075;
/** How far a stepping foot's toes point down at the middle of its step. */
const STEP_TOE_DOWN_DEG = 14;
/** How quickly a planted foot that came down on its heel or its front settles flat, a second; and how quickly the feet of a body that lands come down to the ground. */
const SETTLE_PER_SEC = 16;
const LANDING_SETTLE_PER_SEC = 45;
/** How long after a landing the feet stay where they came down, before one steps under the body. */
const LANDING_WAIT_SEC = 0.22;
/** Slower than this, along the ground and turning, the body counts as standing still. */
const STILL_SPEED_M_PER_SEC = 0.03;
const STILL_TURN_DEG_PER_SEC = 6;
/** How far the hips shift over the foot that stands while the other steps, as a share of the way to it. */
const WEIGHT_SHIFT_SHARE_NUMBER = 0.3;

const SIDES = [
  { side: "left", sideX: 1 },
  { side: "right", sideX: -1 },
];
const smooth = (amount) => {
  const boundedNumber = Math.min(Math.max(amount, 0), 1);
  return boundedNumber * boundedNumber * (3 - 2 * boundedNumber);
};
/** A place on the ground ([x, z], the body's own axes) as it lies after the body has turned turnDeg to its left. */
export const turnedBack = (xM, zM, turnDeg) => {
  if (turnDeg === 0) return [xM, zM];
  const turnRad = (-turnDeg * Math.PI) / 180;
  const [cosineNumber, sineNumber] = [Math.cos(turnRad), Math.sin(turnRad)];
  return [xM * cosineNumber + zM * sineNumber, -xM * sineNumber + zM * cosineNumber];
};

/**
 * Standing feet. place(feet, measures) stands them where a pose has them (each { positionM, yawDeg, pitchDeg }:
 * the foot's joint, how far its toes are turned to the body's left, and its pitch; isLanding for a body that has
 * just come down, whose feet were in the air and are on the ground now); update(deltaSec, { travelM,
 * turnDeg, measures }) moves the body over them by how far it went ([x, z] in its own axes) and turned (degrees
 * to its left) this frame, and answers each foot for solvePose with how the hips sit over them:
 * { feet: { left, right }, hipsShiftM: [x, z], hipsYawDeg, steppingSide }.
 */
export function createStance() {
  // Each foot as it would lie flat (xM, zM: its joint then), how far it's turned from the way it stands (yawDeg),
  // how far it's rolled onto its heel or its front (pitchDeg) and how high it's lifted.
  const feet = {
    left: { xM: 0, zM: 0, yawDeg: 0, liftM: 0, pitchDeg: 0, step: null },
    right: { xM: 0, zM: 0, yawDeg: 0, liftM: 0, pitchDeg: 0, step: null },
  };
  let isPlaced = false;
  let stillSec = 0;
  let waitSec = 0;
  let isStopping = false;
  let settlePerSec = SETTLE_PER_SEC;
  let lastSteppedSide = "right";

  const homeOf = (sideX, measures) => [sideX * measures.stanceAcrossM, measures.stanceForwardM + sideX * (measures.stanceStaggerM ?? 0)];
  /** A foot rolled onto its heel (pitch below zero) or its front: how high its joint is with that edge on the ground, and how far ahead of where it is lying flat. */
  const rolled = (pitchDeg, measures) => {
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const pivotForwardM = pitchDeg < 0 ? -measures.footHeelBackM : measures.footPivotForwardM;
    return { heightM: measures.ankleHeightM * Math.cos(pitchRad) + pivotForwardM * Math.sin(pitchRad), aheadM: pivotForwardM + measures.ankleHeightM * Math.sin(pitchRad) - pivotForwardM * Math.cos(pitchRad) };
  };
  const headingOf = (sideX, foot) => {
    const headingRad = ((sideX * STANCE_TOE_OUT_DEG + foot.yawDeg) * Math.PI) / 180;
    return [Math.sin(headingRad), Math.cos(headingRad)];
  };
  const beginStep = (side, foot, urgencyNumber, measures, isSecond = false) => {
    const legSizeNumber = measures.legSizePct / 100;
    const [homeX, homeZ] = homeOf(side === "left" ? 1 : -1, measures);
    const distanceM = Math.hypot(foot.xM - homeX, foot.zM - homeZ);
    foot.step = {
      fromXM: foot.xM,
      fromZM: foot.zM,
      fromYawDeg: foot.yawDeg,
      fromLiftM: foot.liftM,
      fromPitchDeg: foot.pitchDeg,
      elapsedSec: 0,
      durationSec: Math.sqrt(legSizeNumber) * (isStopping ? STOP_STEP_SHARE_NUMBER : 1) * Math.max(QUICKEST_STEP_DURATION_SEC, STEP_DURATION_SEC - 0.03 * Math.max(0, urgencyNumber - 1)),
      // A foot already up comes down from there: it's never swung higher first.
      liftM: Math.max(0, Math.min(MOST_STEP_LIFT_M, STEP_LIFT_M + STEP_LIFT_PER_M * distanceM) * (isSecond ? STOP_SECOND_LIFT_SHARE_NUMBER : 1) * legSizeNumber - foot.liftM),
    };
    lastSteppedSide = side;
  };

  return {
    get isPlaced() {
      return isPlaced;
    },
    /** Forgets where the feet stood: the next place or update stands them where the body stands. */
    reset() {
      isPlaced = false;
    },
    place(given, measures, { isLanding = false } = {}) {
      for (const { side, sideX } of SIDES) {
        const foot = feet[side];
        const from = given?.[side];
        const [homeX, homeZ] = homeOf(sideX, measures);
        Object.assign(foot, { xM: homeX, zM: homeZ, yawDeg: 0, liftM: 0, pitchDeg: 0, step: null });
        if (!from) continue;
        foot.yawDeg = from.yawDeg - sideX * STANCE_TOE_OUT_DEG;
        foot.pitchDeg = from.pitchDeg;
        const { heightM, aheadM } = rolled(foot.pitchDeg, measures);
        const heading = headingOf(sideX, foot);
        foot.xM = from.positionM[0] - heading[0] * aheadM;
        foot.zM = from.positionM[2] - heading[1] * aheadM;
        foot.liftM = Math.max(0, from.positionM[1] - heightM);
      }
      isPlaced = true;
      stillSec = 0;
      settlePerSec = isLanding ? LANDING_SETTLE_PER_SEC : SETTLE_PER_SEC;
      waitSec = isLanding ? LANDING_WAIT_SEC : 0;
      isStopping = !isLanding && Boolean(given);
      if (isLanding) return;
      // A foot that was in the air comes down under the body at once: the step it was taking ends there.
      const inAir = SIDES.filter(({ side }) => feet[side].liftM > 0.012 * (measures.legSizePct / 100));
      if (inAir.length) {
        const { side } = inAir.length > 1 && feet.right.liftM > feet.left.liftM ? SIDES[1] : inAir[0];
        beginStep(side, feet[side], 1, measures);
      }
    },
    update(deltaSec, { travelM = [0, 0], turnDeg = 0, measures }) {
      if (!isPlaced) this.place(null, measures);
      const stepSec = Math.max(0, deltaSec);
      const legSizeNumber = measures.legSizePct / 100;
      const isStill = stepSec <= 0 || (Math.hypot(travelM[0], travelM[1]) <= STILL_SPEED_M_PER_SEC * stepSec && Math.abs(turnDeg) <= STILL_TURN_DEG_PER_SEC * stepSec);
      stillSec = isStill ? stillSec + stepSec : 0;
      const settleNumber = Math.exp(-stepSec * settlePerSec);
      let mostUrgentSide = null;
      let mostUrgencyNumber = 0;
      for (const { side, sideX } of SIDES) {
        const foot = feet[side];
        // The ground stays where it is: seen from the body, each foot goes back by how far the body went and turned.
        [foot.xM, foot.zM] = turnedBack(foot.xM - travelM[0], foot.zM - travelM[1], turnDeg);
        foot.yawDeg -= turnDeg;
        if (foot.step) {
          [foot.step.fromXM, foot.step.fromZM] = turnedBack(foot.step.fromXM - travelM[0], foot.step.fromZM - travelM[1], turnDeg);
          foot.step.fromYawDeg -= turnDeg;
          continue;
        }
        foot.liftM *= settleNumber;
        foot.pitchDeg *= settleNumber;
        const [homeX, homeZ] = homeOf(sideX, measures);
        const urgencyNumber = Math.hypot(foot.xM - homeX, foot.zM - homeZ) / (STEP_FROM_M * legSizeNumber) + Math.abs(foot.yawDeg) / STEP_FROM_DEG;
        // Of two feet as far out of place, the one that didn't step last goes.
        if (urgencyNumber > mostUrgencyNumber + (side === lastSteppedSide ? 0.05 : -0.05)) [mostUrgentSide, mostUrgencyNumber] = [side, urgencyNumber];
      }
      // No foot steps while the body is still sinking into a landing.
      waitSec = Math.max(0, waitSec - stepSec);
      const isStepping = feet.left.step !== null || feet.right.step !== null || waitSec > 0;
      const isTidying = stillSec >= TIDY_AFTER_SEC || isStopping;
      const otherStep = feet.left.step ?? feet.right.step;
      const isOverlapping = isStopping && otherStep !== null && otherStep.elapsedSec >= (mostUrgencyNumber * STEP_FROM_M > LEFT_BEHIND_FROM_M ? LEFT_BEHIND_OVERLAP_FROM_NUMBER : STOP_OVERLAP_FROM_NUMBER) * otherStep.durationSec;
      if ((!isStepping || isOverlapping) && mostUrgentSide && (mostUrgencyNumber > 1 || (isTidying && mostUrgencyNumber > TIDY_FROM_NUMBER))) beginStep(mostUrgentSide, feet[mostUrgentSide], mostUrgencyNumber, measures, isOverlapping);
      else if (!isStepping) isStopping = false;

      const answer = { feet: {}, hipsShiftM: [0, 0], hipsYawDeg: 0, steppingSide: null };
      let weightShiftNumber = 0;
      for (const { side, sideX } of SIDES) {
        const foot = feet[side];
        const [homeX, homeZ] = homeOf(sideX, measures);
        if (foot.step) {
          const step = foot.step;
          step.elapsedSec += stepSec;
          const stepNumber = Math.min(1, step.elapsedSec / step.durationSec);
          const alongNumber = smooth(stepNumber);
          // Up and down gently at both ends, so a foot never leaves the ground or meets it with a jerk of the knee.
          const arcNumber = Math.sin(Math.PI * stepNumber) ** 2;
          foot.xM = step.fromXM + (homeX - step.fromXM) * alongNumber;
          foot.zM = step.fromZM + (homeZ - step.fromZM) * alongNumber;
          foot.yawDeg = step.fromYawDeg * (1 - alongNumber);
          foot.liftM = step.fromLiftM * (1 - alongNumber) + step.liftM * arcNumber;
          foot.pitchDeg = step.fromPitchDeg * (1 - alongNumber) + STEP_TOE_DOWN_DEG * arcNumber;
          answer.steppingSide = side;
          weightShiftNumber = -sideX * arcNumber;
          if (stepNumber >= 1) Object.assign(foot, { xM: homeX, zM: homeZ, yawDeg: 0, liftM: 0, pitchDeg: 0, step: null });
        }
        const { heightM, aheadM } = rolled(foot.pitchDeg, measures);
        const heading = headingOf(sideX, foot);
        answer.feet[side] = { positionM: [foot.xM + heading[0] * aheadM, heightM + foot.liftM, foot.zM + heading[1] * aheadM], pitchDeg: foot.pitchDeg, outDeg: STANCE_TOE_OUT_DEG, yawDeg: foot.yawDeg, isStepping: foot.step !== null, flatM: [foot.xM, foot.zM], isDown: foot.step === null && foot.liftM < 0.004 };
        // The hips sit half the way toward where the feet are, and turn half as far as they do.
        answer.hipsShiftM[0] += (foot.xM - homeX) / 4;
        answer.hipsShiftM[1] += (foot.zM - homeZ) / 4;
        answer.hipsYawDeg += foot.yawDeg / 4;
      }
      // Over the foot that stands, while the other is in the air.
      answer.hipsShiftM[0] += weightShiftNumber * WEIGHT_SHIFT_SHARE_NUMBER * measures.stanceAcrossM;
      return answer;
    },
  };
}
