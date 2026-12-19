// How a body on the skeleton climbs: hand over hand up a ladder, its hands and feet on the rungs, and over an edge at
// the top. No engine, no dependencies. MIT licensed.
import { STANDARD_MEASURES, blendPoses, poseJoints, solvePose } from "./gait.js";
import { invertRotation, multiplyRotations, rotatePoint } from "./index.js";

const degrees = (angleDeg) => (angleDeg * Math.PI) / 180;
const pitched = (angleDeg) => [Math.sin(degrees(angleDeg) / 2), 0, 0, Math.cos(degrees(angleDeg) / 2)];
const aboutY = (angleRad) => [0, Math.sin(angleRad / 2), 0, Math.cos(angleRad / 2)];
const clamp = (givenNumber, lowestNumber, highestNumber) => Math.min(highestNumber, Math.max(lowestNumber, givenNumber));
const mix = (fromNumber, toNumber, shareNumber) => fromNumber + (toNumber - fromNumber) * shareNumber;
const mixPoints = (fromM, toM, shareNumber) => [mix(fromM[0], toM[0], shareNumber), mix(fromM[1], toM[1], shareNumber), mix(fromM[2], toM[2], shareNumber)];
const subtract = (firstM, secondM) => [firstM[0] - secondM[0], firstM[1] - secondM[1], firstM[2] - secondM[2]];
const lengthOf = (vector) => Math.hypot(vector[0], vector[1], vector[2]);
/** From 0 to 1 as a share goes from 0 to 1, starting and ending gently; 0 before and 1 after. */
const smooth = (shareNumber) => {
  const boundedNumber = clamp(shareNumber, 0, 1);
  return boundedNumber * boundedNumber * (3 - 2 * boundedNumber);
};
const wave = (turnCount) => Math.sin(turnCount * 2 * Math.PI);

const SIDES = [
  { side: "left", sideX: 1 },
  { side: "right", sideX: -1 },
];
/** An arm hanging easy, for a pose's first solve before its hands are placed. */
const EASY_ARM = Object.freeze({ down: 74, forward: 10, bend: 20 });

/**
 * The angles that put an arm's hand at a place: what solvePose takes for an arm ({ down, forward, bend }). pose is
 * the body's pose so far (its spine as it will be), targetM the place for the wrist, in the body's own space. A
 * place out of reach is pointed at with the arm straight. The elbow bends forward only, so a place straight out to
 * the side and nearer than the arm is long is come as near as that allows.
 */
export function armToward(pose, side, targetM, measures = STANDARD_MEASURES) {
  const sideX = side === "left" ? 1 : -1;
  const joints = poseJoints(pose, measures);
  const shoulder = joints[`${side}_shoulder`];
  const fromShoulderM = rotatePoint(invertRotation(shoulder.rotation), subtract(targetM, joints[`${side}_upper_arm`].positionM));
  const upperLengthM = lengthOf(measures.offsetsM[`${side}_lower_arm`]);
  const lowerLengthM = lengthOf(measures.offsetsM[`${side}_hand`]);
  const distanceM = Math.max(lengthOf(fromShoulderM), 1e-6);
  const reachM = clamp(distanceM, Math.abs(upperLengthM - lowerLengthM) + 1e-4, (upperLengthM + lowerLengthM) * 0.999);
  const towardM = [(fromShoulderM[0] * reachM) / distanceM, (fromShoulderM[1] * reachM) / distanceM, (fromShoulderM[2] * reachM) / distanceM];
  // The elbow bends forward: bent so far, the hand is alongM out along the upper arm's line and bentM ahead of it.
  const bendRad = Math.acos(clamp((reachM ** 2 - upperLengthM ** 2 - lowerLengthM ** 2) / (2 * upperLengthM * lowerLengthM), -1, 1));
  const alongM = upperLengthM + lowerLengthM * Math.cos(bendRad);
  const bentM = lowerLengthM * Math.sin(bendRad);
  // Down takes the arm's line off straight out to the side until the hand is as far out as its place; forward then swings it round to it.
  const downRad = Math.acos(clamp((sideX * towardM[0]) / Math.max(alongM, 1e-6), -1, 1));
  const forwardRad = Math.atan2(towardM[2], -towardM[1]) - Math.atan2(bentM, alongM * Math.sin(downRad));
  return { down: (downRad * 180) / Math.PI, forward: (forwardRad * 180) / Math.PI, bend: (bendRad * 180) / Math.PI };
}

/** A pose from its description, with each hand put at a place where one is given: handsM { left, right }, either left out for an easy arm. */
export function poseWithHands(description, handsM, measures) {
  const first = solvePose({ ...description, arms: { left: description.arms?.left ?? EASY_ARM, right: description.arms?.right ?? EASY_ARM } }, measures);
  const arms = {};
  for (const { side } of SIDES) arms[side] = handsM[side] ? armToward(first, side, handsM[side], measures) : description.arms?.[side] ?? EASY_ARM;
  return solvePose({ ...description, arms }, measures);
}

/** Where a ladder's rungs are, metres: the first above its foot and each above the last. What the hands and feet of a climb land on. */
export const LADDER_FIRST_RUNG_M = 0.34;
export const LADDER_RUNG_SPACING_M = 0.36;
/** How far up a ladder one whole cycle of climbing takes a body of the standard's size, in metres: a hand and a foot each side, two rungs. */
export const CLIMB_CYCLE_M = 2 * LADDER_RUNG_SPACING_M;
/** How much of its cycle a hand or a foot holds its rung, a share: the rest reaches for the next. */
const RUNG_HELD_SHARE_NUMBER = 0.5;
/** How far above the edge at a ladder's top the hands let go of the rungs for it, and the climb becomes a pull over it, shares of the body's legs. */
const OVER_TOP_FROM_M = 1.02;
const OVER_TOP_WHOLE_M = 0.74;

/** How far one cycle takes a body of these measures: two rungs, one for a body half the size, more for a giant. */
export const climbCycleM = (measures = STANDARD_MEASURES) => LADDER_RUNG_SPACING_M * Math.max(1, Math.round((2 * measures.legSizePct) / 100));

/** How high the rung is that a hand or a foot is at, against the feet, and how far into its reach for the next it is (0 holding, 1 there): its highest hold is highestM. */
function rungAt(climbedM, cycleM, offsetNumber, highestM) {
  const cycleNumber = climbedM / cycleM + offsetNumber;
  const placeNumber = cycleNumber - Math.floor(cycleNumber);
  const reachNumber = Math.max(0, (placeNumber - RUNG_HELD_SHARE_NUMBER) / (1 - RUNG_HELD_SHARE_NUMBER));
  return { heightM: highestM - cycleM * placeNumber + cycleM * smooth(reachNumber), reachNumber };
}

/**
 * The pose of a character on a ladder, facing it: a hand and the foot across from it hold their rungs while the body
 * rises past them, then reach for the next as the other two hold. climbedM is how far up the ladder its feet are:
 * hands and feet land on rungs, the first LADDER_FIRST_RUNG_M above its foot, then LADDER_RUNG_SPACING_M apart. climbedPct (0 to 100, round and
 * round) says it by the cycle instead. ladderAheadM is how far ahead of it the rungs are. topHeightM is how far above
 * its feet the ladder's top edge is and topAheadM how far ahead that is (below zero, behind it, once it's on top):
 * near it the hands take the edge, it pulls up over them and steps onto the top.
 */
export function climbPose({ climbedPct = 0, climbedM: givenClimbedM, ladderAheadM: givenLadderAheadM, topHeightM = Infinity, topAheadM = 0.3, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  const cycleM = climbCycleM(measures);
  const climbedM = givenClimbedM ?? (climbedPct / 100) * cycleM;
  const ladderAheadM = givenLadderAheadM ?? 0.32 * legSizeNumber;
  const overTopNumber = smooth((OVER_TOP_FROM_M * legSizeNumber - topHeightM) / ((OVER_TOP_FROM_M - OVER_TOP_WHOLE_M) * legSizeNumber));
  const pullUp = overTopNumber > 0 ? ledgeClimbPose({ topHeightM: Math.max(topHeightM, 0), faceDistanceM: topAheadM, scramblePct: (((climbedM / cycleM) * 100) % 100 + 100) % 100, measures }) : null;
  if (overTopNumber >= 1) return pullUp;
  const swayNumber = wave(climbedM / cycleM);
  // Close in to the ladder, the hips swaying over the foot that holds.
  const hipsPositionM = [0.018 * legSizeNumber * swayNumber, measures.standingHipsHeightM - 0.02 * legSizeNumber, measures.hipsForwardM + 0.04 * legSizeNumber];
  /** The rung nearest a height, for a body with its feet at the ladder's foot. */
  const onRung = (heightM) => LADDER_FIRST_RUNG_M + Math.max(0, Math.round((heightM - LADDER_FIRST_RUNG_M) / LADDER_RUNG_SPACING_M)) * LADDER_RUNG_SPACING_M;
  const highestHandM = onRung(1.06 * legSizeNumber);
  const hand = (sideX) => {
    const { heightM, reachNumber } = rungAt(climbedM, cycleM, sideX > 0 ? 0 : 0.5, highestHandM);
    return [sideX * 0.15 * legSizeNumber, Math.min(heightM, topHeightM), ladderAheadM - (0.02 + 0.07 * wave(reachNumber / 2)) * legSizeNumber];
  };
  const foot = (sideX) => {
    const { heightM, reachNumber } = rungAt(climbedM, cycleM, sideX > 0 ? 0.5 : 0, onRung(0.34 * legSizeNumber));
    // On the ladder's lowest rung there's only the ground under it.
    const rungM = givenClimbedM === undefined ? heightM : Math.max(heightM, -climbedM);
    return { positionM: [sideX * measures.hipWidthM * 1.1, rungM + measures.ankleHeightM, ladderAheadM - (0.1 + 0.06 * wave(reachNumber / 2)) * legSizeNumber], pitchDeg: 4 + 22 * wave(reachNumber / 2), outDeg: 8 };
  };
  const climbing = poseWithHands(
    {
      hipsPositionM,
      hipsRotation: multiplyRotations(aboutY(degrees(5 * swayNumber)), pitched(6)),
      spineRotation: pitched(3),
      chestRotation: multiplyRotations(aboutY(degrees(-9 * swayNumber)), pitched(-2)),
      headRotation: pitched(-14),
      feet: { left: foot(1), right: foot(-1) },
    },
    { left: hand(1), right: hand(-1) },
    measures,
  );
  return pullUp ? blendPoses(climbing, pullUp, 100 * overTopNumber) : climbing;
}

/**
 * The pose of a character climbing up a ledge. topHeightM is how far the ledge's top is above its feet now (it
 * rises until that's nothing, then steps on); faceDistanceM is how far ahead of it the ledge's edge is (behind it,
 * below zero, once it's on top); scramblePct (0 to 100, round and round) is where its feet are in their climb up
 * the face. Its hands take the edge, it pulls up over them, a knee comes onto the top, and it stands.
 */
export function ledgeClimbPose({ topHeightM = 1, faceDistanceM = 0.3, scramblePct = 0, measures = STANDARD_MEASURES } = {}) {
  const legSizeNumber = measures.legSizePct / 100;
  // Over the edge: how far its chest has come up past it, then how far it has stepped onto the top.
  const overNumber = smooth(1 - topHeightM / (0.55 * legSizeNumber));
  const onTopNumber = smooth(-faceDistanceM / (0.3 * legSizeNumber));
  const lowNumber = overNumber * (1 - onTopNumber);
  const hipsPositionM = [0, measures.standingHipsHeightM - (0.02 + 0.14 * lowNumber) * legSizeNumber, measures.hipsForwardM - 0.04 * legSizeNumber * lowNumber];
  // On the face the feet walk up it, one then the other; over the edge the left steps onto the top and the right follows.
  const faceFoot = (sideX) => [sideX * measures.stanceAcrossM, measures.ankleHeightM + (0.05 + 0.07 * (0.5 + 0.5 * wave(scramblePct / 100 + (sideX > 0 ? 0 : 0.5)))) * legSizeNumber, Math.min(faceDistanceM - 0.07 * legSizeNumber, measures.stanceForwardM + 0.16 * legSizeNumber)];
  const topFoot = (sideX) => [sideX * measures.stanceAcrossM, measures.ankleHeightM + Math.max(topHeightM, 0) + (sideX > 0 ? 0 : 0.05 * legSizeNumber * (1 - onTopNumber)), measures.stanceForwardM + (sideX > 0 ? 0.13 : -0.06) * legSizeNumber * (1 - onTopNumber)];
  const stepNumber = (sideX) => (sideX > 0 ? smooth((0.42 * legSizeNumber - topHeightM) / (0.3 * legSizeNumber)) : smooth((0.12 * legSizeNumber - topHeightM) / (0.12 * legSizeNumber)));
  const foot = (sideX) => ({ positionM: mixPoints(faceFoot(sideX), topFoot(sideX), stepNumber(sideX)), pitchDeg: mix(-14, 0, stepNumber(sideX)), outDeg: 8 });
  const leanDeg = mix(4, 30, lowNumber);
  const description = {
    hipsPositionM,
    hipsRotation: pitched(leanDeg * 0.6),
    spineRotation: pitched(leanDeg * 0.25),
    chestRotation: pitched(leanDeg * 0.15),
    // Hanging it looks up at the edge; over it, ahead.
    headRotation: pitched(mix(-22, -leanDeg * 0.7, overNumber)),
    feet: { left: foot(1), right: foot(-1) },
  };
  const held = (sideX) => [sideX * 0.12 * legSizeNumber, topHeightM, faceDistanceM + 0.04 * legSizeNumber];
  const free = (sideX) => [sideX * 0.21 * legSizeNumber, measures.standingHipsHeightM + 0.08 * legSizeNumber, measures.hipsForwardM + 0.06 * legSizeNumber];
  return poseWithHands(description, { left: mixPoints(held(1), free(1), onTopNumber), right: mixPoints(held(-1), free(-1), onTopNumber) }, measures);
}
