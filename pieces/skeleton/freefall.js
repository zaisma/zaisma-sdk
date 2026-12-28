// How a body falls a long way: laid on the air, belly down, its arms and legs spread to balance on it. It tips the way
// it steers (head down to go forward, up to hold back, over to a side), its hands and feet shivering in the rush, and it
// comes up onto its feet in time to land, or feet first into water. Used by gait.js. No engine, no dependencies. MIT licensed.
import { poseOfMoment } from "./swim.js";
import { STANDARD_MEASURES } from "./gait.js";

/** Falling this fast for this long, with this long still to fall, it lies out on the air; with less than the last left, its feet come down. */
const LIES_FROM_M_PER_SEC = 8.5;
const LIES_AFTER_SEC = 0.55;
const LIES_WITH_LEFT_SEC = 0.75;
const LANDS_WITH_LEFT_SEC = 0.36;
/** The speed over the ground at which it's tipped its furthest. */
const TIPPED_FULL_M_PER_SEC = 5;
const TIP_FOLLOW_PER_SEC = 4.5;

const clamp = (value, lowest, highest) => Math.min(highest, Math.max(lowest, value));
const wave = (turns) => Math.sin(turns * 2 * Math.PI);

/** Laid out on the air: forwardPct and leftPct (-100 to 100) say which way it's steering, bankPct how it's turning, driftSec keeps it alive. */
export function freefallPose({ forwardPct = 0, leftPct = 0, bankPct = 0, driftSec = 0, measures = STANDARD_MEASURES } = {}) {
  const [forwardNumber, leftNumber] = [clamp(forwardPct / 100, -1, 1), clamp(leftPct / 100 + (0.6 * bankPct) / 100, -1, 1)];
  const sweptNumber = Math.max(0, forwardNumber), heldNumber = Math.max(0, -forwardNumber);
  const shiver = (offset) => 0.6 * wave(driftSec * 5.3 + offset) + 0.4 * wave(driftSec * 8.7 + offset * 2.3);
  const sway = (offset) => wave(driftSec * 0.43 + offset);
  const arm = (sideX) => {
    // The arm on the side it tips to goes down and in, the other reaches out over the air. Head down, both sweep back.
    const lowNumber = sideX * leftNumber;
    return {
      down: -14 + 44 * sweptNumber + 22 * Math.max(0, lowNumber) - 10 * Math.max(0, -lowNumber) + 5 * sway(sideX * 0.2) + 2.5 * shiver(sideX * 0.3),
      forward: -24 - 22 * sweptNumber + 26 * heldNumber + 7 * sway(0.4 + sideX * 0.17) + 3 * shiver(sideX * 0.4 + 0.2),
      bend: 46 - 26 * sweptNumber + 5 * shiver(sideX * 0.21 + 0.5),
      inward: -34 + 20 * sweptNumber,
      wrist: -16 + 5 * shiver(sideX * 0.1),
    };
  };
  const leg = (sideX) => ({
    flexDeg: -10 + 22 * heldNumber - 6 * sweptNumber + 7 * sideX * leftNumber + 4 * sway(0.1 + sideX * 0.25),
    kneeDeg: 48 - 26 * sweptNumber + 8 * heldNumber + 8 * sway(0.6 + sideX * 0.2) + 3 * shiver(sideX * 0.35),
    spreadDeg: 25 - 12 * sweptNumber,
    toesDeg: 42,
  });
  return poseOfMoment(
    {
      tipDeg: 72 + 34 * sweptNumber - 36 * heldNumber + 3 * sway(0), rollDeg: 40 * leftNumber + 3 * sway(0.3), heaveM: 0,
      spineDeg: -13, chestDeg: -13, twistDeg: -8 * leftNumber, headDeg: -34 - 8 * sweptNumber + 14 * heldNumber, headTurnDeg: 14 * leftNumber,
      arms: { left: arm(1), right: arm(-1) }, legs: { left: leg(1), right: leg(-1) },
    },
    { pitchDeg: 0, yawDeg: 0, bankDeg: 0, isAlongWay: true, measures },
  );
}

/** Follows one body's falls: whether it lies on the air, and which way it's tipped. */
export function createFaller() {
  let [isLying, forwardPct, leftPct, bankPct, driftSec] = [false, 0, 0, 0, 0];
  return {
    get isLying() {
      return isLying;
    },
    reset() {
      [isLying, forwardPct, leftPct, bankPct] = [false, 0, 0, 0];
    },
    /** groundBelowM is how far under its feet it lands, or null where nobody says: then it stays upright, ready to. Answers whether it lies out. */
    update(deltaSec, { fallMPerSec, airSec, groundBelowM, aheadMPerSec, leftMPerSec, turnSpeedDegPerSec }) {
      const leftSec = groundBelowM === null ? 0 : groundBelowM / Math.max(1, fallMPerSec);
      isLying = isLying ? fallMPerSec > LIES_FROM_M_PER_SEC * 0.6 && leftSec > LANDS_WITH_LEFT_SEC : fallMPerSec > LIES_FROM_M_PER_SEC && airSec > LIES_AFTER_SEC && leftSec > LIES_WITH_LEFT_SEC;
      driftSec = (driftSec + deltaSec) % 1000;
      const followNumber = 1 - Math.exp(-deltaSec * TIP_FOLLOW_PER_SEC);
      forwardPct += (clamp((100 * aheadMPerSec) / TIPPED_FULL_M_PER_SEC, -100, 100) - forwardPct) * followNumber;
      leftPct += (clamp((100 * leftMPerSec) / TIPPED_FULL_M_PER_SEC, -100, 100) - leftPct) * followNumber;
      bankPct += (clamp(turnSpeedDegPerSec / 1.6, -100, 100) - bankPct) * followNumber;
      return isLying;
    },
    pose: (measures) => freefallPose({ forwardPct, leftPct, bankPct, driftSec, measures }),
  };
}
