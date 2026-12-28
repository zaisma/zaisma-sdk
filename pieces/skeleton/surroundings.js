// How a body answers what it stands in: the wind that blows on it, what it wades through, what pulls at it. Each frame
// it's told what touches it (surroundings) and it works out how the body braces: how far it leans and which way, how
// short its steps are and how high its feet lift, how wide it stands, whether an arm comes up before its face. The mover
// (gait.js) bends every move it makes by that, so a walk in a storm is a walk, bent, never a pose of its own; several
// at once add up. Where nothing touches it, nothing changes and nothing is worked out. No engine, no dependencies. MIT licensed.
//
//   mover.update(deltaSec, { speedMPerSec, surroundings: { airMPerSec: [0, 0, -18] } }); // a storm in its face
//
// Everything is in the body's own axes: to its left, up, and the way it faces.

import { SkeletonError } from "./index.js";

/** What a mover's surroundings may say. */
export const SURROUNDING_FIELDS = Object.freeze(["airMPerSec", "waterDepthM", "waterUpM", "waterRiseMPerSec", "groundBelowM", "pullMPerSecPerSec", "snowDepthM", "mudDepthM", "wadeDepthM", "steadyPct", "isSeenThroughEyes"]);

/** The wind a body starts to lean into, and the one it's leant its furthest in, metres a second: under the first only hair and clothes move. */
const WIND_LEANS_FROM_M_PER_SEC = 7;
const WIND_LEANS_FULL_M_PER_SEC = 21;
/** A storm: from the first the arm comes up before the face and the feet stand apart, wholly by the second. */
const WIND_SHIELDS_FROM_M_PER_SEC = 12.5;
const WIND_SHIELDS_FULL_M_PER_SEC = 18;
/** How far a body leans at most into a wind from ahead, from a side, and back against one from behind, degrees. */
const MOST_HEADWIND_LEAN_DEG = 19;
const MOST_SIDEWIND_LEAN_DEG = 14;
const MOST_TAILWIND_LEAN_DEG = 7;
/** How much less a body at a run bends into it: its run leans already. */
const RUN_LEANS_NUMBER = 0.5;
/** How much of its lean a body keeps while its own eyes look out of it. */
const THROUGH_EYES_LEAN_NUMBER = 0.4;
/** What a full wind takes off a step's length from ahead, a side and behind: the steps come that much quicker, never the body slower. */
const HEADWIND_STEP_SHARE_NUMBER = 0.3;
const SIDEWIND_STEP_SHARE_NUMBER = 0.16;
const TAILWIND_STEP_SHARE_NUMBER = 0.2;
/** How quickly a body leans into a gust, and how slowly it comes up out of one, a second. */
const BRACE_PER_SEC = 5.5;
const EASE_PER_SEC = 2.6;
/** A gale never blows evenly: how far it rocks a body that stands against it, degrees, and how often. */
const ROCK_DEG = 2.2;
const ROCK_PER_SEC = 1.15;
/** Feet set apart stay so until the wind drops well below what set them: a gust never makes a body shuffle. */
const WIDE_FROM_NUMBER = 0.45;
const WIDE_UNTIL_NUMBER = 0.15;
const TINY = 1e-3;
/** What the feet go through, metres deep on the default body: from the first it changes the stride, wholly by the second. */
const SNOW_FROM_M = 0.05, SNOW_FULL_M = 0.38;
const MUD_FROM_M = 0.02, MUD_FULL_M = 0.1;
const WADES_FROM_M = 0.08, WADES_FULL_M = 0.75;
/** Water up to here is stepped out of; deeper, the legs push through it. */
const STEPPED_OUT_OF_M = 0.34;
/** Air that changes by the first in an instant is a blow (a blast's wave), and by the second a full one, metres a second; how far it throws a body over, degrees, how long it's held there, and how long until air that still blows is wind. */
const BLOW_FROM_M_PER_SEC = 9;
const BLOW_FULL_M_PER_SEC = 38;
const MOST_BLOWN_DEG = 26;
const BLOW_HOLDS_SEC = 0.16;
const BLOW_DURATION_SEC = 0.55;
const CALM_FOLLOW_PER_SEC = 3;
/** What draws a body is leant against from the first and wholly by the second, so far over, and taken in this quickly. */
const PULL_FROM_M_PER_SEC2 = 3;
const PULL_FULL_M_PER_SEC2 = 24;
const MOST_PULLED_LEAN_DEG = 23;
const PULL_FOLLOW_PER_SEC = 7;
/** How quickly a body takes in what its feet go through, a second. */
const GROUND_FOLLOW_PER_SEC = 6;

const clamp = (value, lowest, highest) => Math.min(highest, Math.max(lowest, value));
const smooth = (amount) => {
  const share = clamp(amount, 0, 1);
  return share * share * (3 - 2 * share);
};

function checkedVector(given, field) {
  if (given === undefined || given === null) return null;
  if (!Array.isArray(given) || given.length !== 3 || !given.every(Number.isFinite)) throw new SkeletonError("bad_surroundings", `${field} isn't three numbers.`, field, "Give [to its left, up, the way it faces], in the body's own axes.");
  return given;
}

/** Nothing touching it. */
const newBrace = () => ({
  isBraced: false,
  /** How far it leans from the feet up, degrees: forward, and to its left. */
  forwardDeg: 0, leftDeg: 0,
  /** How far its back rounds over, its head goes down, and its head turns away to its left, degrees. */
  curlDeg: 0, headDownDeg: 0, headTurnDeg: 0,
  /** How much each arm is up before the face, 0 to 1, and how close to the body the arms are held. */
  shieldNumbers: { left: 0, right: 0 }, tuckNumber: 0,
  /** How the stride changes: the share of a step's length it keeps, and how much wider and lower it goes (the default body's metres). */
  stepShareNumber: 1, widerM: 0, lowerM: 0,
  /** How much higher the feet lift on their way through (the default body's metres), and how much later they come up: they stick, and pull free. */
  liftM: 0, stickNumber: 0,
  /** How far the arms are held out for balance, and up out of the water, 0 to 1. */
  balanceNumber: 0, armsUpNumber: 0,
  /** A blast's wave: how far it's thrown back by it, 0 to 1, its arms flung up. */
  flungNumber: 0,
  /** How its feet stand: set apart, and one ahead of the other. */
  stanceWiderM: 0, stanceStaggerM: 0,
});

/**
 * What surroundings do to a body, a frame at a time: update(deltaSec, surroundings, { isLeftHandBusy, isRightHandBusy })
 * answers how it braces, the same object each time.
 */
export function createBracing() {
  const brace = newBrace();
  // The wind as the body has taken it in: it leans into a gust a moment after it comes, and up again more slowly.
  const felt = [0, 0];
  // A blow is air that comes all at once: which way it goes, how hard it hit, and how long ago. It throws the body back before it can lean on anything.
  const pulled = [0, 0];
  const calm = [0, 0], blow = [0, 0];
  let [blowNumber, blowSec, shownBlowNumber] = [0, Infinity, 0];
  const under = { snowDepthM: 0, mudDepthM: 0, wadeDepthM: 0 };
  let [rockSec, isWide, shieldSide] = [0, false, "right"];
  return {
    brace,
    reset() {
      felt[0] = felt[1] = calm[0] = calm[1] = pulled[0] = pulled[1] = rockSec = blowNumber = shownBlowNumber = 0;
      blowSec = Infinity;
      under.snowDepthM = under.mudDepthM = under.wadeDepthM = 0;
      [isWide, shieldSide] = [false, "right"];
      Object.assign(brace, newBrace());
    },
    update(deltaSec, surroundings, { speedMPerSec = 0, isLeftHandBusy = false, isRightHandBusy = false } = {}) {
      if (!surroundings && !brace.isBraced) return brace;
      const air = checkedVector(surroundings?.airMPerSec, "airMPerSec");
      const looseNumber = 1 - clamp(surroundings?.steadyPct ?? 0, 0, 100) / 100;
      const pull = surroundings?.pullMPerSecPerSec;
      for (const [index, pullNow] of [[0, pull?.[0] ?? 0], [1, pull?.[2] ?? 0]]) {
        pulled[index] += (pullNow - pulled[index]) * (1 - Math.exp(-deltaSec * PULL_FOLLOW_PER_SEC));
        if (Math.abs(pulled[index]) < 0.02 && pullNow === 0) pulled[index] = 0;
      }
      takeBlow(deltaSec, air?.[0] ?? 0, air?.[2] ?? 0);
      const isBlown = blowSec < BLOW_DURATION_SEC;
      for (const [index, blownMPerSec] of [[0, isBlown ? 0 : (air?.[0] ?? 0)], [1, isBlown ? 0 : (air?.[2] ?? 0)]]) {
        const isMore = Math.abs(blownMPerSec) > Math.abs(felt[index]);
        felt[index] += (blownMPerSec - felt[index]) * (1 - Math.exp(-deltaSec * (isMore ? BRACE_PER_SEC : EASE_PER_SEC)));
        if (Math.abs(felt[index]) < TINY && blownMPerSec === 0) felt[index] = 0;
      }
      const windMPerSec = Math.hypot(felt[0], felt[1]);
      const windNumber = smooth((windMPerSec - WIND_LEANS_FROM_M_PER_SEC) / (WIND_LEANS_FULL_M_PER_SEC - WIND_LEANS_FROM_M_PER_SEC));
      let isInAnything = false;
      for (const name of Object.keys(under)) {
        const depthM = Number.isFinite(surroundings?.[name]) ? Math.max(0, surroundings[name]) : 0;
        under[name] += (depthM - under[name]) * (1 - Math.exp(-deltaSec * GROUND_FOLLOW_PER_SEC));
        if (under[name] < TINY && depthM === 0) under[name] = 0;
        isInAnything ||= under[name] > 0.03;
      }
      const isPulled = Math.hypot(pulled[0], pulled[1]) > PULL_FROM_M_PER_SEC2;
      brace.isBraced = windNumber > 0 || isInAnything || isPulled || shownBlowNumber > TINY;
      if (windNumber === 0) {
        isWide = false;
        Object.assign(brace, newBrace(), { isBraced: isInAnything || isPulled || shownBlowNumber > TINY });
        if (isPulled) holdAgainst(looseNumber, surroundings?.isSeenThroughEyes === true);
        if (isInAnything) goThrough(speedMPerSec, looseNumber, surroundings?.isSeenThroughEyes === true);
        beBlown(looseNumber, surroundings?.isSeenThroughEyes === true);
        return brace;
      }
      // Where it comes from: to its left, and ahead.
      const [fromLeftNumber, fromAheadNumber] = [-felt[0] / windMPerSec, -felt[1] / windMPerSec];
      const [headNumber, tailNumber, sideNumber] = [Math.max(0, fromAheadNumber), Math.max(0, -fromAheadNumber), Math.abs(fromLeftNumber)];
      rockSec = (rockSec + deltaSec * ROCK_PER_SEC) % 1000;
      const rock = (phase) => (Math.sin(2 * Math.PI * (rockSec + phase)) * 0.6 + Math.sin(2 * Math.PI * (rockSec * 2.37 + phase * 3)) * 0.4) * ROCK_DEG * windNumber;
      // A run leans already: into the wind it only leans on.
      const uprightNumber = 1 - RUN_LEANS_NUMBER * smooth((speedMPerSec - 2.5) / 3);
      brace.balanceNumber = brace.flungNumber = 0;
      brace.forwardDeg = looseNumber * (windNumber * (headNumber * uprightNumber * MOST_HEADWIND_LEAN_DEG - tailNumber * MOST_TAILWIND_LEAN_DEG) + rock(0) * Math.abs(fromAheadNumber));
      brace.leftDeg = looseNumber * (windNumber * fromLeftNumber * MOST_SIDEWIND_LEAN_DEG + rock(0.3) * sideNumber);
      const stormNumber = smooth((windMPerSec - WIND_SHIELDS_FROM_M_PER_SEC) / (WIND_SHIELDS_FULL_M_PER_SEC - WIND_SHIELDS_FROM_M_PER_SEC));
      // Into it, the back rounds and the head goes down behind the shoulder; from a side, the face turns out of it.
      brace.curlDeg = looseNumber * windNumber * uprightNumber * (9 * headNumber + 4 * sideNumber);
      brace.headDownDeg = looseNumber * (windNumber * 7 + stormNumber * 13) * (headNumber + 0.45 * sideNumber);
      brace.headTurnDeg = looseNumber * -Math.sign(fromLeftNumber) * sideNumber * stormNumber * 20;
      // Seen through its own eyes, the body braces and its arm comes up as ever; only what would throw the view about is held back.
      if (surroundings?.isSeenThroughEyes) {
        for (const name of ["forwardDeg", "leftDeg", "curlDeg"]) brace[name] *= THROUGH_EYES_LEAN_NUMBER;
        brace.headDownDeg = brace.headTurnDeg = 0;
      }
      brace.tuckNumber = looseNumber * windNumber * (0.75 * headNumber + 0.4 * sideNumber);
      // The arm on the wind's own side comes up, whichever hand is free; from straight ahead, the one that was up last.
      if (Math.abs(fromLeftNumber) > 0.35) shieldSide = fromLeftNumber > 0 ? "left" : "right";
      if (shieldSide === "right" ? isRightHandBusy : isLeftHandBusy) shieldSide = shieldSide === "right" ? "left" : "right";
      const isBusy = shieldSide === "right" ? isRightHandBusy : isLeftHandBusy;
      const wantedShieldNumber = isBusy ? 0 : looseNumber * stormNumber * smooth((fromAheadNumber + 0.35) / 0.6);
      const followNumber = 1 - Math.exp(-deltaSec * 7);
      for (const side of ["left", "right"]) brace.shieldNumbers[side] += ((side === shieldSide ? wantedShieldNumber : 0) - brace.shieldNumbers[side]) * followNumber;
      brace.stepShareNumber = 1 - windNumber * (HEADWIND_STEP_SHARE_NUMBER * headNumber ** 2 + SIDEWIND_STEP_SHARE_NUMBER * sideNumber ** 2 + TAILWIND_STEP_SHARE_NUMBER * tailNumber ** 2);
      brace.widerM = 0.03 * windNumber;
      brace.lowerM = 0.022 * windNumber;
      isWide = windNumber > (isWide ? WIDE_UNTIL_NUMBER : WIDE_FROM_NUMBER);
      brace.stanceWiderM = isWide ? 0.045 : 0;
      // Against a wind from ahead or behind, one foot stands well ahead of the other.
      brace.stanceStaggerM = isWide && sideNumber < 0.8 ? 0.06 * (shieldSide === "right" ? 1 : -1) : 0;
      if (isPulled) holdAgainst(looseNumber, surroundings?.isSeenThroughEyes === true);
      goThrough(speedMPerSec, looseNumber, surroundings?.isSeenThroughEyes === true);
      beBlown(looseNumber, surroundings?.isSeenThroughEyes === true);
      return brace;
    },
  };

  /** Adds what draws it (a black hole) to how it's braced: it leans the other way with its weight low and its feet dug in, one well ahead of the other. */
  function holdAgainst(looseNumber, isSeenThroughEyes) {
    const pullSize = Math.hypot(pulled[0], pulled[1]);
    const pullNumber = smooth((pullSize - PULL_FROM_M_PER_SEC2) / (PULL_FULL_M_PER_SEC2 - PULL_FROM_M_PER_SEC2));
    const [toLeftNumber, toAheadNumber] = [pulled[0] / pullSize, pulled[1] / pullSize];
    const leanDeg = MOST_PULLED_LEAN_DEG * pullNumber * looseNumber * (isSeenThroughEyes ? THROUGH_EYES_LEAN_NUMBER : 1);
    // The more it leans on a wind already, the less is left to lean.
    brace.forwardDeg = clamp(brace.forwardDeg - toAheadNumber * leanDeg, -MOST_PULLED_LEAN_DEG, MOST_PULLED_LEAN_DEG + 4);
    brace.leftDeg = clamp(brace.leftDeg - toLeftNumber * leanDeg, -MOST_PULLED_LEAN_DEG, MOST_PULLED_LEAN_DEG);
    if (!isSeenThroughEyes) brace.headDownDeg += toAheadNumber * 9 * pullNumber * looseNumber;
    brace.balanceNumber = Math.max(brace.balanceNumber, 0.8 * pullNumber * looseNumber);
    brace.stepShareNumber *= 1 - 0.22 * pullNumber;
    brace.widerM = Math.max(brace.widerM, 0.035 * pullNumber);
    brace.lowerM = Math.max(brace.lowerM, 0.05 * pullNumber);
    if (pullNumber > 0.3) {
      brace.stanceWiderM = Math.max(brace.stanceWiderM, 0.045);
      if (Math.abs(toAheadNumber) > 0.5) brace.stanceStaggerM ||= 0.08;
    }
  }

  /** Air that changes this much faster than wind ever does is a blow, for a moment: longer, and it's a wind to lean on. */
  function takeBlow(deltaSec, leftMPerSec, aheadMPerSec) {
    const suddenMPerSec = Math.hypot(leftMPerSec - calm[0], aheadMPerSec - calm[1]);
    // Each blow counts from its hardest: the air drawn back behind a wave is no second one.
    const hitNumber = Math.min(1, (suddenMPerSec - BLOW_FROM_M_PER_SEC) / (BLOW_FULL_M_PER_SEC - BLOW_FROM_M_PER_SEC));
    if (hitNumber > 0 && (blowSec >= BLOW_DURATION_SEC || (hitNumber > blowNumber && blowSec < 0.15))) {
      if (blowSec >= BLOW_DURATION_SEC) blowSec = 0;
      blowNumber = hitNumber;
      [blow[0], blow[1]] = [(leftMPerSec - calm[0]) / suddenMPerSec, (aheadMPerSec - calm[1]) / suddenMPerSec];
    } else blowSec += deltaSec;
    const calmNumber = 1 - Math.exp(-deltaSec * CALM_FOLLOW_PER_SEC);
    calm[0] += (leftMPerSec - calm[0]) * calmNumber;
    calm[1] += (aheadMPerSec - calm[1]) * calmNumber;
    // Hit at once, and up from it over the rest of a second.
    const wantedNumber = blowSec < BLOW_HOLDS_SEC ? 0.35 + 0.65 * Math.max(0, blowNumber) : 0;
    shownBlowNumber += (wantedNumber - shownBlowNumber) * (1 - Math.exp(-deltaSec * (wantedNumber > shownBlowNumber ? 34 : 5)));
    if (shownBlowNumber < TINY) shownBlowNumber = 0;
  }
  /** Adds the blow to how it's braced: thrown the way it goes, its face turned out of it and its arms flung up. */
  function beBlown(looseNumber, isSeenThroughEyes) {
    if (shownBlowNumber === 0) return;
    const thrownNumber = shownBlowNumber * (0.35 + 0.65 * looseNumber) * (isSeenThroughEyes ? THROUGH_EYES_LEAN_NUMBER : 1);
    brace.forwardDeg += thrownNumber * blow[1] * MOST_BLOWN_DEG;
    brace.leftDeg += thrownNumber * blow[0] * MOST_BLOWN_DEG;
    brace.curlDeg += thrownNumber * blow[1] * 12;
    brace.flungNumber = shownBlowNumber * looseNumber;
    if (!isSeenThroughEyes) {
      brace.headDownDeg += thrownNumber * 16 * Math.sign(blow[1] || 1);
      brace.headTurnDeg += thrownNumber * 24 * Math.sign(blow[0] || 1);
    }
    brace.widerM += 0.03 * shownBlowNumber;
    brace.lowerM += 0.03 * shownBlowNumber;
  }

  /** Adds what the feet go through to how it's braced: snow is stepped over, knees high; mud lets a foot go late; water is stepped out of while it's low, and pushed through once it isn't. */
  function goThrough(speedMPerSec, looseNumber, isSeenThroughEyes) {
    const snowNumber = smooth((under.snowDepthM - SNOW_FROM_M) / (SNOW_FULL_M - SNOW_FROM_M));
    const mudNumber = smooth((under.mudDepthM - MUD_FROM_M) / (MUD_FULL_M - MUD_FROM_M));
    const wadeNumber = smooth((under.wadeDepthM - WADES_FROM_M) / (WADES_FULL_M - WADES_FROM_M));
    const pushNumber = smooth((under.wadeDepthM - STEPPED_OUT_OF_M) / 0.25);
    const goingNumber = smooth(speedMPerSec / 1.2);
    const steppedOutM = 0.42 * under.wadeDepthM * (1 - pushNumber);
    brace.liftM = Math.min(0.24, 0.2 * snowNumber + 0.05 * mudNumber + steppedOutM);
    brace.stickNumber = mudNumber;
    brace.stepShareNumber *= (1 - 0.2 * snowNumber) * (1 - 0.24 * mudNumber) * (1 + 0.12 * pushNumber);
    brace.widerM += 0.025 * snowNumber + 0.03 * mudNumber + 0.015 * wadeNumber;
    brace.lowerM += 0.012 * snowNumber + 0.024 * mudNumber + 0.012 * pushNumber;
    brace.balanceNumber = Math.min(1, brace.balanceNumber + looseNumber * goingNumber * Math.min(1, 0.75 * snowNumber + 0.6 * mudNumber));
    brace.armsUpNumber = looseNumber * Math.max(smooth((under.wadeDepthM - 0.42) / 0.3), 0.8 * smooth((under.snowDepthM - 0.4) / 0.2));
    const leanNumber = looseNumber * goingNumber * (isSeenThroughEyes ? THROUGH_EYES_LEAN_NUMBER : 1);
    brace.forwardDeg += leanNumber * (6 * snowNumber + 5 * mudNumber + 8 * pushNumber);
    if (!isSeenThroughEyes) brace.headDownDeg += looseNumber * goingNumber * (5 * snowNumber + 6 * mudNumber);
  }
}
