// How a body swims: strokes, each a whole cycle of its own, and a swimmer that plays the one its way through the water
// asks for. On the surface it treads water, crawls, swims a slower breaststroke, or turns over on its back to go backwards;
// under it, it hovers, pulls and glides, dives with its legs together and rises with its arms sweeping down. It leans into its
// turns, lies along its way whichever way that goes, and goes from one stroke into another without stopping either.
// Everything is a curve that never stops at its keys, so nothing in a stroke is stepped. Used by gait.js (movementMode
// "swim"). No engine, no dependencies. MIT licensed.
import { solvePose, STANDARD_MEASURES } from "./gait.js";
import { multiplyRotations, rotatePoint } from "./index.js";
import { createCarryOver } from "./layers.js";

/** The strokes, by name: treading, crawl, breaststroke and backstroke on the surface; hovering, glide, dolphin and rising under it; sinking, as it's come in from a fall. */
export const SWIM_STROKE_NAMES = Object.freeze(["treading", "crawl", "breaststroke", "backstroke", "hovering", "glide", "dolphin", "rising", "sinking"]);

const degrees = (angleDeg) => (angleDeg * Math.PI) / 180;
const aboutX = (angleRad) => [Math.sin(angleRad / 2), 0, 0, Math.cos(angleRad / 2)];
const aboutY = (angleRad) => [0, Math.sin(angleRad / 2), 0, Math.cos(angleRad / 2)];
const aboutZ = (angleRad) => [0, 0, Math.sin(angleRad / 2), Math.cos(angleRad / 2)];
const turned = (...rotations) => rotations.reduce(multiplyRotations);
const add = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const scale = (vector, factor) => [vector[0] * factor, vector[1] * factor, vector[2] * factor];
const mix = (from, to, amount) => from + (to - from) * amount;
const clamp = (given, lowest, highest) => Math.min(Math.max(given, lowest), highest);
const smooth = (amount) => {
  const boundedNumber = clamp(amount, 0, 1);
  return boundedNumber * boundedNumber * (3 - 2 * boundedNumber);
};
const wave = (turns) => Math.sin(turns * 2 * Math.PI);
const wrapDeg = (angleDeg) => angleDeg - 360 * Math.round(angleDeg / 360);

/**
 * A curve round a cycle through [place, value] keys (places 0 to 1, in order): it goes through each on its way to the
 * next, never stopping there. turnedDeg is what a value that goes round and round (an arm, all the way over) has gained by the cycle's end.
 */
function curve(keys, turnedDeg = 0) {
  const count = keys.length;
  const keyAt = (index) => {
    const roundCount = Math.floor(index / count), [place, value] = keys[index - roundCount * count];
    return [place + roundCount, value + roundCount * turnedDeg];
  };
  const slopeAt = (index) => {
    const [before, here, after] = [keyAt(index - 1), keyAt(index), keyAt(index + 1)];
    const [cameNumber, goesNumber] = [(here[1] - before[1]) / (here[0] - before[0]), (after[1] - here[1]) / (after[0] - here[0])];
    // It turns round where the keys do, and between them keeps to the slower side, so it never swings past them.
    return cameNumber * goesNumber <= 0 ? 0 : (2 * cameNumber * goesNumber) / (cameNumber + goesNumber);
  };
  const spans = keys.map((unused, index) => {
    const [from, to] = [keyAt(index), keyAt(index + 1)];
    return { from, to, longNumber: to[0] - from[0], leaves: slopeAt(index), arrives: slopeAt(index + 1) };
  });
  return (turns) => {
    let place = turns - Math.floor(turns);
    if (place < keys[0][0]) place += 1;
    const { from, to, longNumber, leaves, arrives } = spans.find(({ to: end }) => place < end[0]) ?? spans[count - 1];
    const along = (place - from[0]) / longNumber, square = along * along, cube = square * along;
    return (2 * cube - 3 * square + 1) * from[1] + (cube - 2 * square + along) * longNumber * leaves + (3 * square - 2 * cube) * to[1] + (cube - square) * longNumber * arrives;
  };
}

// ---- The strokes. Each answers one moment of itself, described in the body's own axes as if it stood ----
// tipDeg: how far it's tipped forward along its way (90 lies flat on its front); rollDeg over to its left; heaveM up.
// spineDeg and chestDeg bend it forward, headDeg down; headTurnDeg to its left. An arm is solvePose's; a leg is flexDeg (the
// thigh forward), kneeDeg (its bend), spreadDeg (out to its side) and toesDeg (pointed).

/** The crawl's arm, from the hand going in ahead (0): pulls down and back under the body, comes out by the hip and swings over, elbow high. */
const CRAWL_ARM = {
  forward: curve([[0, 176], [0.16, 162], [0.34, 100], [0.5, 28], [0.62, -28], [0.8, -108], [0.92, -160]], -360),
  bend: curve([[0, 8], [0.16, 16], [0.34, 58], [0.5, 34], [0.62, 26], [0.78, 88], [0.92, 40]]),
  inward: curve([[0, 0], [0.18, 40], [0.36, 66], [0.52, 22], [0.64, 0], [0.8, -26]]),
  down: curve([[0, 88], [0.34, 80], [0.55, 80], [0.76, 58], [0.9, 78]]),
};
function crawl({ place, effortNumber, cycleNumber }) {
  const arm = (offset) => ({ down: CRAWL_ARM.down(place + offset), forward: CRAWL_ARM.forward(place + offset), bend: CRAWL_ARM.bend(place + offset), inward: CRAWL_ARM.inward(place + offset), wrist: -8 });
  // Six beats of the legs to a stroke, a thigh's whip that reaches the foot last.
  const leg = (offset) => ({ flexDeg: 4 + (13 + 5 * effortNumber) * wave(3 * place + offset), kneeDeg: 20 + 17 * wave(3 * place + offset - 0.22), spreadDeg: 3, toesDeg: 52 + 10 * wave(3 * place + offset - 0.35) });
  // It rolls onto the arm that reaches, and breathes to one side every third stroke, the other side the next time.
  const rollDeg = -(24 + 6 * effortNumber) * wave(place + 0.06);
  const breathCycle = (((cycleNumber % 6) + 6) % 6) + place, breathNumber = Math.max(smooth(1 - Math.abs(breathCycle - 1.72) / 0.34), 0), otherNumber = smooth(1 - Math.abs(breathCycle - 4.22) / 0.34);
  return { tipDeg: 84, rollDeg, heaveM: 0.012 * wave(2 * place + 0.1), spineDeg: -5, chestDeg: -6, twistDeg: -0.35 * rollDeg, headDeg: mix(-40, -12, Math.max(breathNumber, otherNumber)), headTurnDeg: 58 * (otherNumber - breathNumber), headRollDeg: -0.75 * rollDeg, arms: { left: arm(0), right: arm(0.5) }, legs: { left: leg(0), right: leg(0.5) } };
}

/** The breaststroke's arms and legs: glide, sweep out and round, shoot ahead as the legs draw up, kick and glide again. */
const BREAST_ARM = {
  forward: curve([[0, 172], [0.12, 166], [0.3, 128], [0.42, 92], [0.52, 104], [0.66, 160]]),
  down: curve([[0, 88], [0.12, 80], [0.3, 34], [0.42, 56], [0.52, 84], [0.66, 90]]),
  bend: curve([[0, 4], [0.12, 6], [0.3, 40], [0.42, 96], [0.52, 104], [0.66, 28]]),
  inward: curve([[0, 0], [0.3, 12], [0.44, 46], [0.56, 30], [0.7, 0]]),
};
const FROG_LEG = {
  flexDeg: curve([[0, -2], [0.3, 0], [0.44, 22], [0.58, 52], [0.68, 34], [0.8, 2]]),
  kneeDeg: curve([[0, 5], [0.3, 12], [0.44, 74], [0.58, 122], [0.68, 58], [0.8, 8]]),
  spreadDeg: curve([[0, 3], [0.32, 5], [0.46, 16], [0.58, 34], [0.69, 42], [0.82, 5]]),
  toesDeg: curve([[0, 62], [0.32, 58], [0.5, 14], [0.6, -18], [0.7, 10], [0.82, 60]]),
};
const frogLeg = (place, shareNumber = 1) => ({ flexDeg: FROG_LEG.flexDeg(place) * shareNumber, kneeDeg: 5 + (FROG_LEG.kneeDeg(place) - 5) * shareNumber, spreadDeg: FROG_LEG.spreadDeg(place) * shareNumber, toesDeg: FROG_LEG.toesDeg(place) });
const BREAST_RISE = curve([[0, 0], [0.18, 0.1], [0.4, 1], [0.56, 0.45], [0.74, -0.18]]);
function breaststroke({ place }) {
  const arm = { down: BREAST_ARM.down(place), forward: BREAST_ARM.forward(place), bend: BREAST_ARM.bend(place), inward: BREAST_ARM.inward(place), wrist: 0 };
  const riseNumber = BREAST_RISE(place);
  return { tipDeg: 80 - 20 * riseNumber, rollDeg: 0, heaveM: 0.035 * riseNumber, spineDeg: -5 - 9 * riseNumber, chestDeg: -6 - 8 * riseNumber, headDeg: -30 - 6 * riseNumber, arms: { left: arm, right: arm }, legs: { left: frogLeg(place), right: frogLeg(place) } };
}

/** Under water the pull goes all the way back to the hips, and it glides long on it. */
const GLIDE_ARM = {
  forward: curve([[0, 174], [0.16, 168], [0.32, 116], [0.44, 46], [0.54, -12], [0.68, -16], [0.8, 74], [0.9, 150]]),
  down: curve([[0, 90], [0.16, 78], [0.3, 38], [0.44, 44], [0.54, 74], [0.68, 80], [0.8, 84], [0.9, 90]]),
  bend: curve([[0, 4], [0.16, 8], [0.32, 52], [0.44, 40], [0.54, 6], [0.68, 10], [0.8, 112], [0.9, 48]]),
  inward: curve([[0, 0], [0.3, 20], [0.46, 26], [0.58, 0], [0.8, 44], [0.92, 6]]),
};
const GLIDE_LEG_PLACE = curve([[0, 0], [0.46, 0.3], [0.68, 0.5], [0.88, 0.7]], 1);
function glide({ place, driftTurns }) {
  const arm = { down: GLIDE_ARM.down(place), forward: GLIDE_ARM.forward(place), bend: GLIDE_ARM.bend(place), inward: GLIDE_ARM.inward(place), wrist: 0 };
  const pullNumber = smooth(1 - Math.abs(place - 0.36) / 0.22);
  const leg = frogLeg(GLIDE_LEG_PLACE(place));
  return { tipDeg: 88 - 7 * pullNumber, rollDeg: 5 * wave(driftTurns * 0.31), heaveM: 0.02 * wave(place - 0.2), spineDeg: -4 + 8 * wave(place - 0.55) * 0.6, chestDeg: -5 - 6 * pullNumber, headDeg: -29 + 5 * wave(place + 0.23), headTurnDeg: 7 * wave(driftTurns * 0.23), arms: { left: arm, right: arm }, legs: { left: leg, right: leg } };
}

/** Arms ahead, one wave from the chest to the toes: how it goes down, and how it goes fast under water. */
function dolphin({ place, effortNumber }) {
  const strongNumber = 1 + 0.3 * effortNumber;
  const arm = { down: 92 + 1.5 * wave(place), forward: 176 + 5 * wave(place + 0.12), bend: 5, inward: 0, wrist: -6 * wave(place + 0.05) };
  const leg = { flexDeg: 5 + 20 * strongNumber * wave(place - 0.3), kneeDeg: 26 + 25 * strongNumber * wave(place - 0.5), spreadDeg: 1.5, toesDeg: 56 + 16 * wave(place - 0.62) };
  return { tipDeg: 88 + 11 * strongNumber * wave(place - 0.12), rollDeg: 0, heaveM: 0.045 * strongNumber * wave(place - 0.36), spineDeg: -13 * strongNumber * wave(place - 0.2), chestDeg: -10 * strongNumber * wave(place - 0.08), headDeg: -24 - 7 * wave(place + 0.02), arms: { left: arm, right: arm }, legs: { left: leg, right: leg } };
}

/** Up: the arms sweep down from over the head to the sides and slip up again in front, the legs flutter, the face to the light. */
const RISE_ARM = {
  forward: curve([[0, 172], [0.2, 120], [0.44, 22], [0.6, 26], [0.8, 128]]),
  down: curve([[0, 86], [0.14, 34], [0.3, 14], [0.46, 66], [0.6, 84], [0.8, 92]]),
  bend: curve([[0, 8], [0.2, 18], [0.44, 14], [0.62, 92], [0.8, 84]]),
  inward: curve([[0, 0], [0.4, 0], [0.62, 40], [0.82, 14]]),
};
function rising({ place }) {
  const arm = { down: RISE_ARM.down(place), forward: RISE_ARM.forward(place), bend: RISE_ARM.bend(place), inward: RISE_ARM.inward(place), wrist: 0 };
  const leg = (offset) => ({ flexDeg: 7 + 19 * wave(3 * place + offset), kneeDeg: 22 + 18 * wave(3 * place + offset - 0.22), spreadDeg: 4, toesDeg: 56 });
  return { tipDeg: 84, rollDeg: 0, heaveM: 0.04 * wave(place - 0.12), spineDeg: -4 + 4 * wave(place), chestDeg: -7 - 5 * wave(place - 0.1), headDeg: -26, arms: { left: arm, right: arm }, legs: { left: leg(0), right: leg(0.5) } };
}

/** On its back, going the way its head points: one arm over after the other, the hips up, the legs fluttering under the surface. */
const BACK_ARM = {
  forward: curve([[0, -178], [0.2, -128], [0.36, -70], [0.5, -4], [0.62, 44], [0.78, 118]], 360),
  down: curve([[0, 86], [0.2, 52], [0.36, 50], [0.5, 80], [0.66, 86], [0.84, 88]]),
  bend: curve([[0, 4], [0.2, 26], [0.36, 58], [0.5, 12], [0.7, 4]]),
};
function backstroke({ place }) {
  const arm = (offset) => ({ down: BACK_ARM.down(place + offset), forward: BACK_ARM.forward(place + offset), bend: BACK_ARM.bend(place + offset), inward: 0, wrist: 0 });
  const leg = (offset) => ({ flexDeg: 8 + 13 * wave(3 * place + offset), kneeDeg: 20 + 16 * wave(3 * place + offset + 0.24), spreadDeg: 3, toesDeg: 50 });
  const rollDeg = 20 * wave(place + 0.06);
  return { tipDeg: -76, rollDeg, heaveM: 0.01 * wave(2 * place), spineDeg: 3, chestDeg: 5, twistDeg: -0.3 * rollDeg, headDeg: 20, headRollDeg: -0.8 * rollDeg, arms: { left: arm(0), right: arm(0.5) }, legs: { left: leg(0), right: leg(0.5) } };
}

/** How much higher than its feet's depth would have it a body treading water rides, so its mouth and chin are clear of the surface between its own bobs. */
const TREADING_LIFT_M = 0.18;
/** Upright at the surface: the hands draw flat eights, the shins go round one after the other, and the body rides a little on each. */
function treading({ place, driftTurns }) {
  const arm = (sideX) => {
    const turns = place + (sideX > 0 ? 0 : 0.46);
    return { down: 32 + 7 * wave(2 * turns + 0.1) + 5 * wave(driftTurns * 0.37 + sideX * 0.2), forward: 40 + 27 * wave(turns), bend: 40 - 17 * wave(turns + 0.2), inward: 6 + 20 * wave(turns + 0.25), wrist: 11 * wave(turns - 0.12) };
  };
  const leg = (offset) => ({ flexDeg: 36 + 15 * wave(place + offset), kneeDeg: 62 + 33 * wave(place + offset + 0.27), spreadDeg: 19 + 12 * wave(place + offset + 0.5), toesDeg: 22 + 20 * wave(place + offset + 0.1) });
  return { tipDeg: 9 + 3 * wave(driftTurns * 0.29), rollDeg: 3.5 * wave(place + 0.1) + 3 * wave(driftTurns * 0.21), heaveM: TREADING_LIFT_M + 0.022 * wave(2 * place + 0.15), spineDeg: -2 + 2 * wave(2 * place), chestDeg: -4 + 2 * wave(2 * place - 0.1), twistDeg: 5 * wave(place + 0.2), headDeg: -5 - 3 * wave(2 * place), headTurnDeg: 9 * wave(driftTurns * 0.17), headRollDeg: -3 * wave(place + 0.1), arms: { left: arm(1), right: arm(-1) }, legs: { left: leg(0), right: leg(0.5) } };
}

/** Still, under the water: hanging there a little forward, knees loose, the arms opening and closing slowly, hair and all adrift. */
function hovering({ place, driftTurns }) {
  const openNumber = wave(place);
  const arm = (sideX) => ({ down: 20 + 13 * openNumber + 5 * wave(driftTurns * 0.33 + sideX * 0.17), forward: 34 - 24 * wave(place + 0.12), bend: 34 - 14 * wave(place + 0.2), inward: 8 * wave(place + 0.3), wrist: -13 * wave(place - 0.14) });
  const leg = (offset) => ({ flexDeg: 24 + 13 * wave(place * 1 + offset), kneeDeg: 50 + 17 * wave(place + offset - 0.2), spreadDeg: 8 + 4 * wave(driftTurns * 0.27 + offset), toesDeg: 44 + 8 * wave(place + offset - 0.3) });
  return { tipDeg: 22 + 5 * wave(driftTurns * 0.23), rollDeg: 6 * wave(driftTurns * 0.19 + 0.3), heaveM: 0.035 * wave(place - 0.25), spineDeg: 4 + 4 * openNumber, chestDeg: 1 + 3 * wave(place - 0.08), twistDeg: 5 * wave(driftTurns * 0.31), headDeg: -20 - 4 * openNumber, headTurnDeg: 11 * wave(driftTurns * 0.16), arms: { left: arm(1), right: arm(-1) }, legs: { left: leg(0), right: leg(0.5) } };
}

/** Come in from a fall: feet first, the water throws the arms up and draws the knees in. */
function sinking({ place }) {
  const arm = (sideX) => ({ down: -46 + 8 * wave(place * 2 + sideX * 0.2), forward: 24 + 10 * wave(place * 2), bend: 26, inward: 0, wrist: -18 });
  const leg = (offset) => ({ flexDeg: 34 + 12 * wave(place * 2 + offset), kneeDeg: 58 + 14 * wave(place * 2 + offset - 0.2), spreadDeg: 11, toesDeg: 30 });
  return { tipDeg: 4, rollDeg: 0, heaveM: 0, spineDeg: 8, chestDeg: 4, headDeg: 8, arms: { left: arm(1), right: arm(-1) }, legs: { left: leg(0), right: leg(0.4) } };
}

/** Each stroke's moment, how long its cycle takes gently and with all its effort, and where in it it's taken up. */
const STROKES = {
  treading: { momentOf: treading, cycleDurationsSec: [1.7, 1.5], fromPlace: 0 },
  crawl: { momentOf: crawl, cycleDurationsSec: [1.35, 0.92], fromPlace: 0.05 },
  breaststroke: { momentOf: breaststroke, cycleDurationsSec: [1.75, 1.35], fromPlace: 0.12 },
  backstroke: { momentOf: backstroke, cycleDurationsSec: [1.6, 1.15], fromPlace: 0.1 },
  hovering: { momentOf: hovering, cycleDurationsSec: [2.7, 2.4], fromPlace: 0 },
  glide: { momentOf: glide, cycleDurationsSec: [2.1, 1.5], fromPlace: 0.14 },
  dolphin: { momentOf: dolphin, cycleDurationsSec: [0.95, 0.68], fromPlace: 0 },
  rising: { momentOf: rising, cycleDurationsSec: [1.5, 1.15], fromPlace: 0 },
  sinking: { momentOf: sinking, cycleDurationsSec: [1.4, 1.4], fromPlace: 0 },
};

/** A stroke's moment as a pose: laid along a way that rises pitchDeg, turned yawDeg to the body's left. */
export function poseOfMoment(moment, { pitchDeg, yawDeg, bankDeg, isAlongWay, tiltForwardDeg = 0, tiltLeftDeg = 0, headUpDeg = 0, measures }) {
  const legSizeNumber = measures.legSizePct / 100;
  const { tipDeg: ownTipDeg, rollDeg, heaveM, spineDeg, chestDeg, twistDeg = 0, headDeg, headTurnDeg = 0, headRollDeg = 0, arms, legs } = moment;
  // Lying flat, its stroke's own tip; the steeper its way, the more it's the way's.
  const tipDeg = isAlongWay ? ownTipDeg - pitchDeg * (ownTipDeg < 0 ? -1 : 1) : ownTipDeg;
  const flatNumber = isAlongWay ? Math.abs(Math.sin(degrees(tipDeg))) * (Math.abs(tipDeg) > 90 ? 1 : smooth(Math.abs(tipDeg) / 80)) : 0;
  const yaw = aboutY(degrees(yawDeg));
  const hipsRotation = turned(aboutZ(degrees(-tiltLeftDeg)), aboutX(degrees(tiltForwardDeg)), yaw, aboutX(degrees(tipDeg)), aboutY(degrees(-(rollDeg + bankDeg) * (isAlongWay ? 1 : 0))), aboutZ(degrees(isAlongWay ? 0 : -(rollDeg + 0.6 * bankDeg))));
  // Lying along its way, the body's middle sits where the capsule's is: the hips come up, and back along the way.
  const backM = 0.2 * legSizeNumber * flatNumber * (tipDeg < 0 ? -1 : 1);
  const [offX, , offZ] = rotatePoint(yaw, [0, 0, measures.hipsForwardM - backM]);
  const headDownNumber = isAlongWay ? smooth((-pitchDeg - 20) / 60) : 0;
  const hipsPositionM = [offX, measures.standingHipsHeightM + (0.4 * flatNumber + 0.62 * headDownNumber + heaveM) * legSizeNumber, offZ];
  const footOf = (side, sideX) => {
    const { flexDeg, kneeDeg, spreadDeg, toesDeg } = legs[side];
    const outward = aboutZ(degrees(sideX * spreadDeg));
    const thigh = turned(outward, aboutX(degrees(-flexDeg))), shin = turned(outward, aboutX(degrees(kneeDeg - flexDeg)));
    const alongLeg = add(scale(rotatePoint(thigh, [0, -1, 0]), measures.upperLegLengthM), scale(rotatePoint(shin, [0, -1, 0]), measures.lowerLegLengthM));
    const hipJoint = add(hipsPositionM, rotatePoint(hipsRotation, measures.offsetsM[`${side}_upper_leg`]));
    // The knee points out ahead of the thigh, and to the side as the leg opens.
    return { positionM: add(hipJoint, rotatePoint(hipsRotation, alongLeg)), rotation: turned(hipsRotation, shin, aboutX(degrees(toesDeg))), kneeForward: rotatePoint(hipsRotation, rotatePoint(turned(aboutY(degrees(sideX * spreadDeg * 0.9)), thigh), [0, 0, 1])) };
  };
  return solvePose({
    hipsPositionM,
    hipsRotation,
    spineRotation: turned(aboutY(degrees(0.5 * twistDeg)), aboutZ(degrees(-0.12 * bankDeg)), aboutX(degrees(spineDeg))),
    chestRotation: turned(aboutY(degrees(0.5 * twistDeg)), aboutZ(degrees(-0.14 * bankDeg)), aboutX(degrees(chestDeg))),
    neckRotation: turned(aboutY(degrees(0.35 * headTurnDeg)), aboutX(degrees(0.42 * (headDeg - headUpDeg)))),
    headRotation: turned(aboutY(degrees(0.65 * headTurnDeg - headRollDeg * (isAlongWay ? 1 : 0))), aboutX(degrees(0.58 * (headDeg - headUpDeg)))),
    arms,
    feet: { left: footOf("left", 1), right: footOf("right", -1) },
  }, measures);
}

/** Which strokes lie along the way; the others hang upright whatever way it drifts. */
const isAlongWayOf = (strokeName) => strokeName !== "treading" && strokeName !== "hovering" && strokeName !== "sinking";

/** One moment of a stroke: strokePct (0 to 100) of the way round it, along a way that rises pitchDeg, turned yawDeg to the body's left. */
export function strokePose({ strokeName, strokePct = 0, pitchDeg = 0, yawDeg = 0, bankDeg = 0, effortPct = 50, cycleNumber = 0, driftTurns = 0, tiltForwardDeg = 0, tiltLeftDeg = 0, headUpDeg = 0, measures = STANDARD_MEASURES }) {
  const placeNumber = strokePct / 100;
  const moment = STROKES[strokeName].momentOf({ place: placeNumber - Math.floor(placeNumber), effortNumber: effortPct / 100, cycleNumber, driftTurns });
  return poseOfMoment(moment, { pitchDeg, yawDeg, bankDeg, isAlongWay: isAlongWayOf(strokeName), tiltForwardDeg, tiltLeftDeg, headUpDeg, measures });
}

/** Two poses, amount of the way from the first to the second, each bone the shorter way round. */
export function mixPoses(first, second, amount) {
  const rotations = {};
  for (const boneName of new Set([...Object.keys(first.rotations), ...Object.keys(second.rotations)])) {
    const from = first.rotations[boneName] ?? NO_ROTATION, to = second.rotations[boneName] ?? NO_ROTATION;
    const alikeNumber = from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + from[3] * to[3];
    const signNumber = alikeNumber < 0 ? -1 : 1;
    const halfTurnRad = Math.acos(clamp(signNumber * alikeNumber, -1, 1)), sineNumber = Math.sin(halfTurnRad);
    const [fromNumber, toNumber] = sineNumber < 1e-3 ? [1 - amount, amount] : [Math.sin((1 - amount) * halfTurnRad) / sineNumber, Math.sin(amount * halfTurnRad) / sineNumber];
    const mixed = from.map((part, index) => part * fromNumber + signNumber * to[index] * toNumber), lengthNumber = Math.hypot(...mixed) || 1;
    rotations[boneName] = mixed.map((part) => part / lengthNumber);
  }
  return { hipsPositionM: first.hipsPositionM.map((placeM, index) => mix(placeM, second.hipsPositionM[index], amount)), rotations };
}
const NO_ROTATION = [0, 0, 0, 1];

// ---- The swimmer ----

/** Slower than the first it stays upright, and it swims from the second, metres a second. */
const [UPRIGHT_BELOW_M_PER_SEC, SWIMS_FROM_M_PER_SEC] = [0.35, 0.55];
/** The crawl takes over from the breaststroke at the first and gives back under the second; all its effort comes by the third. */
const [CRAWLS_FROM_M_PER_SEC, CRAWLS_UNTIL_M_PER_SEC, FULL_EFFORT_M_PER_SEC] = [1.5, 1.2, 3.6];
/** Water this far over the feet of a body of the default height covers its head, and this far leaves it out again. */
const [UNDER_FROM_M, SURFACED_BELOW_M] = [1.42, 1.26];
/** Ways this steep are a dive and a rise, degrees, and how much less they come back to level at. */
const [DIVE_FROM_DEG, RISE_FROM_DEG, LEVEL_AGAIN_DEG] = [38, 42, 12];
/** Going further round behind it than the first it turns on its back, and over again under the second. */
const [BACK_FROM_DEG, BACK_UNTIL_DEG] = [118, 96];
/** Water is wholly rough from this steep a swell, or one that lifts and drops this fast; it's ridden up to the third, tilted at most so far, and strokes come this much quicker in it. */
const ROUGH_FULL_DEG = 17;
const ROUGH_FULL_M_PER_SEC = 1.1;
const RIDES_AT_MOST_M_PER_SEC = 4;
const MOST_TILT_DEG = 32;
const TILT_FOLLOW_PER_SEC = 7;
const ROUGH_QUICKER_NUMBER = 0.22;
/** It came in from a fall this fast, and sinks until it's this slow or tries to swim. */
const [SINKS_FROM_M_PER_SEC, SINKS_UNTIL_M_PER_SEC] = [3, 0.7];
/** How long one stroke takes to give way to another, and how quickly its way, its turn and its effort follow. */
const STROKE_CHANGE_DURATION_SEC = 0.5;
const [PITCH_FOLLOW_PER_SEC, YAW_FOLLOW_PER_SEC, BANK_FOLLOW_PER_SEC, SPEED_FOLLOW_PER_SEC] = [5, 6, 4, 5];
const [BANK_DEG_PER_DEG_PER_SEC, MOST_BANK_DEG] = [0.2, 34];

/** A body's swimming as it goes: which stroke it's in, and how far round. */
export function createSwimmer() {
  const carryOver = createCarryOver();
  let strokeName, strokeTurns, pitchDeg, yawDeg, bankDeg, speedMPerSec, driftTurns, isUnder, isOnBack, isSinking, roughNumber, tiltForwardDeg, tiltLeftDeg;
  const swimmer = {
    get strokeName() {
      return strokeName;
    },
    /** How far round its stroke it is, 0 to 100. */
    get strokePct() {
      return 100 * (strokeTurns - Math.floor(strokeTurns));
    },
    reset() {
      carryOver.reset();
      [strokeName, strokeTurns, pitchDeg, yawDeg, bankDeg, speedMPerSec, driftTurns, isUnder, isOnBack, isSinking, roughNumber, tiltForwardDeg, tiltLeftDeg] = [null, 0, 0, 0, 0, 0, 0, false, false, false, 0, 0, 0];
    },
    /** Into the water, going up or down this fast. */
    enter(riseSpeedMPerSec) {
      swimmer.reset();
      isSinking = riseSpeedMPerSec < -SINKS_FROM_M_PER_SEC;
    },
    update(deltaSec, { alongMPerSec, riseMPerSec, moveDirectionDeg, turnSpeedDegPerSec, waterDepthM, waterUpM = null, waterRiseMPerSec = 0, isSeenThroughEyes = false, measures }) {
      const followed = (from, to, perSec) => from + (to - from) * (1 - Math.exp(-deltaSec * perSec));
      // What a swell lifts it by isn't its own way: on the surface it rides that.
      const isRiding = waterDepthM !== null && waterDepthM !== undefined && !isUnder && !isSinking;
      const ownRiseMPerSec = isRiding ? riseMPerSec - clamp(waterRiseMPerSec, -RIDES_AT_MOST_M_PER_SEC, RIDES_AT_MOST_M_PER_SEC) : riseMPerSec;
      const givenMPerSec = Math.hypot(alongMPerSec, isRiding && Math.abs(ownRiseMPerSec) < 0.7 ? 0 : ownRiseMPerSec);
      const [slopeLeftDeg, slopeForwardDeg] = isRiding && waterUpM ? [waterUpM[0], waterUpM[2]].map((alongNumber) => (Math.atan2(alongNumber, Math.max(0.2, waterUpM[1])) * 180) / Math.PI) : [0, 0];
      const heavingNumber = isRiding ? clamp(Math.max(Math.hypot(slopeLeftDeg, slopeForwardDeg) / ROUGH_FULL_DEG, Math.abs(waterRiseMPerSec) / ROUGH_FULL_M_PER_SEC), 0, 1) : 0;
      roughNumber = followed(roughNumber, heavingNumber, heavingNumber > roughNumber ? 5 : 0.5);
      if (isSinking && (riseMPerSec > -SINKS_UNTIL_M_PER_SEC || alongMPerSec > 1.2)) isSinking = false;
      speedMPerSec = followed(speedMPerSec, givenMPerSec, SPEED_FOLLOW_PER_SEC);
      driftTurns += deltaSec;
      // Not told how deep it is, it's under the water when its way goes well up or down.
      const depthM = waterDepthM ?? null;
      const wayDeg = givenMPerSec > 0.25 ? (Math.atan2(ownRiseMPerSec, alongMPerSec) * 180) / Math.PI : pitchDeg;
      if (depthM === null) isUnder = Math.abs(wayDeg) > (isUnder ? 8 : 25);
      else isUnder = depthM > (isUnder ? SURFACED_BELOW_M : UNDER_FROM_M) * (measures.legSizePct / 200 + 0.5);
      const isMoving = strokeName !== null && isAlongWayOf(strokeName) ? speedMPerSec > UPRIGHT_BELOW_M_PER_SEC : speedMPerSec > SWIMS_FROM_M_PER_SEC;
      const wantedDeg = alongMPerSec > 0.3 ? wrapDeg(moveDirectionDeg) : 0;
      if (alongMPerSec > 0.3) isOnBack = Math.abs(wantedDeg) > (isOnBack ? BACK_UNTIL_DEG : BACK_FROM_DEG);
      else if (!isMoving) isOnBack = false;
      const slackDeg = (name) => (strokeName === name ? LEVEL_AGAIN_DEG : 0);
      let wantedName;
      if (isSinking) wantedName = "sinking";
      else if (!isMoving) wantedName = isUnder ? "hovering" : "treading";
      else if (isUnder && wayDeg < -DIVE_FROM_DEG + slackDeg("dolphin")) wantedName = "dolphin";
      else if (isUnder && wayDeg > RISE_FROM_DEG - slackDeg("rising")) wantedName = "rising";
      // On its back its own eyes would look down its collar: seen through them it paddles backwards upright.
      else if (isOnBack) wantedName = !isSeenThroughEyes ? "backstroke" : isUnder ? "hovering" : "treading";
      else if (isUnder) wantedName = speedMPerSec > FULL_EFFORT_M_PER_SEC ? "dolphin" : "glide";
      else wantedName = speedMPerSec > (strokeName === "crawl" ? CRAWLS_UNTIL_M_PER_SEC : CRAWLS_FROM_M_PER_SEC) ? "crawl" : strokeName === null || !isAlongWayOf(strokeName) ? (givenMPerSec > CRAWLS_FROM_M_PER_SEC ? "crawl" : "breaststroke") : "breaststroke";
      if (wantedName !== strokeName) {
        // From just how it is into the new stroke, however far through the last it was.
        if (strokeName !== null) carryOver.begin(STROKE_CHANGE_DURATION_SEC);
        [strokeName, strokeTurns] = [wantedName, STROKES[wantedName].fromPlace];
      }
      const isUpright = !isAlongWayOf(strokeName);
      // At the surface it lies level whatever the swell lifts it by; under it, along its way.
      const wantedPitchDeg = isUpright ? 0 : isUnder || depthM === null ? clamp(wayDeg, -88, 88) : clamp(wayDeg, -88, 0) * smooth((-wayDeg - 12) / 30);
      pitchDeg = followed(pitchDeg, wantedPitchDeg, PITCH_FOLLOW_PER_SEC);
      const wantedYawDeg = isUpright ? 0 : isOnBack ? wrapDeg(wantedDeg - 180) : wantedDeg;
      yawDeg = followed(yawDeg, wantedYawDeg, YAW_FOLLOW_PER_SEC);
      bankDeg = followed(bankDeg, clamp(turnSpeedDegPerSec * BANK_DEG_PER_DEG_PER_SEC, -MOST_BANK_DEG, MOST_BANK_DEG) * clamp(speedMPerSec / 1.5, 0.2, 1), BANK_FOLLOW_PER_SEC);
      // It lies along the swell's slope, and hanging upright it only rocks with it. Rough, it strokes harder and keeps its head up out of it.
      const tiltNumber = isUpright ? 0.4 : 0.85;
      tiltForwardDeg = followed(tiltForwardDeg, clamp(slopeForwardDeg * tiltNumber, -MOST_TILT_DEG, MOST_TILT_DEG), TILT_FOLLOW_PER_SEC);
      tiltLeftDeg = followed(tiltLeftDeg, clamp(slopeLeftDeg * tiltNumber, -MOST_TILT_DEG, MOST_TILT_DEG), TILT_FOLLOW_PER_SEC);
      const headUpDeg = isUnder ? 0 : roughNumber * (isUpright ? 10 : isOnBack ? -8 : 20);
      const effortNumber = Math.max(smooth((speedMPerSec - 0.5) / (FULL_EFFORT_M_PER_SEC - 0.5)), 0.95 * roughNumber);
      const [gentleSec, hardSec] = STROKES[strokeName].cycleDurationsSec;
      strokeTurns += (deltaSec * (1 + ROUGH_QUICKER_NUMBER * roughNumber)) / mix(gentleSec, hardSec, effortNumber);
      const cycleNumber = Math.floor(strokeTurns);
      return carryOver.apply(strokePose({ strokeName, strokePct: 100 * (strokeTurns - cycleNumber), pitchDeg, yawDeg, bankDeg, effortPct: 100 * effortNumber, cycleNumber, driftTurns, tiltForwardDeg, tiltLeftDeg, headUpDeg, measures }), deltaSec);
    },
  };
  swimmer.reset();
  return swimmer;
}
