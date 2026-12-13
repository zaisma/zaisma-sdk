// The fight's rules, with nothing drawn and no player in them: two fighters on a line, the walk the game gives them,
// and what a blade does when it meets a body or the other blade. The page (play.js) hands it each fighter's body and
// blade as the fit put them on its character, and draws what comes back. The game server runs the same file for a
// fight between two rooms (online.js), so change the rules here and both follow.
//
// Blades are solid: one that meets the other stays pressed on it for as long as the other is there, slides along it
// when it meets it at a slant, and goes free as soon as the other moves away, so no cut goes through a guard. Their
// strength is the arm behind them, not the tip: a guard held still is braced, and two blades pressed together push,
// the stronger arm driving the other back until that guard is beaten aside. A committed cut into a blade waved from the
// wrist beats it aside too. Cut into a guard held still and it's blocked: a little gets through, and the one who held
// gives ground; with none left to give, a full cut breaks the guard. A guard put there at the last moment is a perfect
// parry: the cutter is staggered, and a big cut parried so is knocked out of its hand. A cut on the body takes health
// by the arm behind it (how far and fast the hand went), and only when its edge leads: a flick from the wrist and a
// slap with the flat take nothing. There's no stamina: a player's own arm tires. Best of three rounds.
//
// Each fighter steps in and out along the line as its player wants (setIntent), within reach and out of it, and
// sidesteps out of a cut's line. Holding the heavy button charges the next cut: it takes more, and breaks a guard held
// still instead of stopping on it; letting go without cutting is a feint.

export const FIGHT_SETTINGS = {
  /** The health a fighter starts a round with. */
  healthPct: 100,
  /** Rounds a fighter must win to win the match. */
  roundsToWinCount: 2,
  /** Between the marks the fighters start a round on, and between them once they fight. */
  markDistanceM: 2.8,
  engageDistanceM: 0.9,
  /** How fast the game walks a fighter in, and back out when it's hit. */
  walkSpeedMPerSec: 0.9,
  /** Footwork while fighting: how near and far from the middle a fighter can stand, how close the two can come, how
   * fast a fighter steps, and how much slower while it charges a heavy cut. */
  nearestPlaceM: 0.26,
  farthestPlaceM: 0.95,
  closestGapM: 0.55,
  stepSpeedMPerSec: 1.5,
  /** How quickly a fighter's step gathers speed and loses it, metres a second each second: a body has weight, so no
   * one turns from stepping in to stepping out at once. */
  stepAccelerationMPerSecSquared: 5,
  /** A lunge (the player's body surging in): how fast the fighter darts in with it, how quickly it gets there, and how
   * near the middle and the other it may come while it lasts. Once it's over the fighter steps back out as usual. */
  lungeSpeedMPerSec: 4,
  lungeAccelerationMPerSecSquared: 40,
  lungeNearestPlaceM: 0.05,
  lungeClosestGapM: 0.4,
  /** The sidestep: how far to either side a fighter can step out of a cut's line, and how fast. */
  farthestSideM: 0.3,
  sideStepSpeedMPerSec: 3,
  chargingStepSpeedPct: 55,
  /** A cut's damage, by the arm behind it: from least (a hand that barely moved) to most (a hand that travelled
   * fullHandSwingDistanceM in the swing, fast); a heavy cut adds more. Below flickBelowDamagePct it's a flick. */
  leastCutDamagePct: 1,
  mostCutDamagePct: 12,
  fullHandSwingDistanceM: 0.45,
  /** A swing builds its power going one way: the hand's distance is counted straight from where the swing began, and
   * a tip that turns back on its way (the cosine between its way now and the swing's below this) begins a new swing
   * there. So a wrist wiggled fast from side to side is a string of tiny swings, flicks, never one long cut. How
   * much of its way now the swing's way takes each step: a cut's arc bends it gently, a wiggle reverses it at once. */
  reversedSwingCosineNumber: -0.3,
  /** The hand's first stretch of a swing puts no arm behind it: a short chop back and forth is a flick. */
  leastHandSwingDistanceM: 0.12,
  swingWayFollowShareNumber: 0.3,
  heavyExtraDamagePct: 7,
  flickBelowDamagePct: 3,
  /** A block: the share of the cut that gets through, how far the one who held gives ground, how near the back of
   * its ground it has none left to give, and how full a cut must be to break a guard there. */
  blockedDamageSharePct: 25,
  blockPushDistanceM: 0.2,
  cornerMarginM: 0.06,
  guardBreakPowerShare: 0.35,
  /** The strength of a blade is how fast its hand moves; a guard held still is braced as strong as this. A blade
   * moving this much more strongly than the other, at least beatHandSpeedMPerSec, beats it aside, and a blade pushed
   * this far from its hand in a bind is beaten aside: either way its fighter reels for beatenDurationSec. */
  bracedHandSpeedMPerSec: 3,
  beatStrengthShare: 2,
  beatHandSpeedMPerSec: 1.4,
  bindLostDistanceM: 0.32,
  beatenDurationSec: 0.6,
  /** A perfect parry of a cut with this much arm behind it knocks the sword out of the cutter's hand for this long. */
  disarmPowerShare: 0.6,
  disarmDurationSec: 1.6,
  /** The heavy cut: how long it takes to charge. */
  heavyChargeDurationSec: 0.45,
  knockBackSpeedMPerSec: 1.6,
  knockBackDistanceM: 0.35,
  /** After a hit, how long the fighter that was hit can't be hit again. */
  safeDurationSec: 0.6,
  /** The blade: where it starts up from the grip, how long it is, and how thick it counts. */
  bladeStartM: 0.08,
  bladeLengthM: 0.62,
  bladeRadiusM: 0.016,
  /** How fast the tip must be going for a touch to be a hit: a blade resting on someone is nothing. */
  hitSpeedMPerSec: 1.6,
  /** A blade going slower than this when another meets it is held: the swing into it is parried. */
  heldSpeedMPerSec: 1.4,
  /** How long a parried fighter is staggered: its blade hits nothing. */
  staggerDurationSec: 0.85,
  /** A perfect parry: a guard put in the cut's way at most this long before it lands staggers the cutter longer. */
  perfectParryWindowSec: 0.3,
  perfectStaggerDurationSec: 1.5,
  /** The edge: a cut whose way goes through the blade's flat more than this share (0 edge-on, 1 flat-on) is a slap
   * with the flat, which takes nothing. A thrust with the point always counts. */
  flatCutShare: 0.75,
  /** A cut this fast is a fast one: speed adds to the arm behind a cut. */
  fullCutSpeedMPerSec: 4.5,
  /** Forgiveness, since nothing pushes back on a swing in the air: a body counts a little thicker for a blade (never
   * for the other blade, so a parry stays exact), and a tip counts as fast for a moment after it was. */
  aimForgivenessM: 0.035,
  timingForgivenessSec: 0.15,
  /** After two blades meet, how long neither can hit. */
  clashDurationSec: 0.3,
  /** How long the fighters stand after a round before the next. */
  roundPauseDurationSec: 3,
};

/** A fighter's body as what a blade can hit: each part from one bone's joint to another's, and how thick. */
const BODY_PARTS = [
  { partName: "trunk", fromBoneName: "hips", toBoneName: "neck", radiusM: 0.11 },
  { partName: "head", fromBoneName: "neck", toBoneName: "head", radiusM: 0.1, pastM: 0.12 },
  { partName: "left_arm", fromBoneName: "left_upper_arm", toBoneName: "left_lower_arm", radiusM: 0.04 },
  { partName: "left_arm", fromBoneName: "left_lower_arm", toBoneName: "left_hand", radiusM: 0.035 },
  { partName: "right_arm", fromBoneName: "right_upper_arm", toBoneName: "right_lower_arm", radiusM: 0.04 },
  { partName: "right_arm", fromBoneName: "right_lower_arm", toBoneName: "right_hand", radiusM: 0.035 },
  { partName: "left_leg", fromBoneName: "left_upper_leg", toBoneName: "left_lower_leg", radiusM: 0.065 },
  { partName: "left_leg", fromBoneName: "left_lower_leg", toBoneName: "left_foot", radiusM: 0.05 },
  { partName: "right_leg", fromBoneName: "right_upper_leg", toBoneName: "right_lower_leg", radiusM: 0.065 },
  { partName: "right_leg", fromBoneName: "right_lower_leg", toBoneName: "right_foot", radiusM: 0.05 },
];

const plus = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const minus = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const times = (vector, number) => [vector[0] * number, vector[1] * number, vector[2] * number];
const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const mixed = (first, second, shareNumber) => plus(first, times(minus(second, first), shareNumber));
const clamp = (number, lowest, highest) => Math.min(highest, Math.max(lowest, number));
const unit = (vector) => times(vector, 1 / (Math.hypot(...vector) || 1));
const crossed = (first, second) => [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
/** Two rotations [x, y, z, w] one after the other: second, then first. */
const rotationTimes = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
/** The least rotation turning the way from onto the way to, both of length 1. */
const rotationBetween = (from, to) => {
  const alongNumber = dot(from, to);
  if (alongNumber < -0.999999) {
    const axis = unit(Math.abs(from[0]) < 0.9 ? crossed([1, 0, 0], from) : crossed([0, 1, 0], from));
    return [...axis, 0];
  }
  const [x, y, z] = crossed(from, to);
  const normNumber = Math.hypot(x, y, z, 1 + alongNumber);
  return [x / normNumber, y / normNumber, z / normNumber, (1 + alongNumber) / normNumber];
};

/** Solid blades are kept this far apart beyond touching, and push only when one goes this far past touching. */
const TOUCH_GAP_M = 0.002;
const PRESS_DEPTH_M = 0.006;

/** A point turned by a rotation [x, y, z, w]. */
export function turned([x, y, z, scalarNumber], [pointX, pointY, pointZ]) {
  const [crossX, crossY, crossZ] = [2 * (y * pointZ - z * pointY), 2 * (z * pointX - x * pointZ), 2 * (x * pointY - y * pointX)];
  return [pointX + scalarNumber * crossX + (y * crossZ - z * crossY), pointY + scalarNumber * crossY + (z * crossX - x * crossZ), pointZ + scalarNumber * crossZ + (x * crossY - y * crossX)];
}

/** Which way a fighter faces, as a turn about the upright: the near one (0) along +x, the far one (1) along -x. */
export function facingYawRad(fighterIndex) {
  return fighterIndex === 0 ? Math.PI / 2 : -Math.PI / 2;
}

/**
 * A point in a fighter's own space (+z its front, +x its left) on the fight's line, placeM from the middle and
 * sideM stepped to its right (below zero its left).
 */
export function onLine(fighterIndex, placeM, [x, y, z], sideM = 0) {
  return fighterIndex === 0 ? [z - placeM, y, sideM - x] : [placeM - z, y, x - sideM];
}

/** A point on the line in a fighter's own space: onLine turned back. */
export function offLine(fighterIndex, placeM, [x, y, z], sideM = 0) {
  return fighterIndex === 0 ? [sideM - z, y, x + placeM] : [z + sideM, y, placeM - x];
}

/** The parts of a fighter a blade can hit, on the line. joints is poseJoints' answer for its pose (@zaisma/skeleton). */
export function bodyParts(fighterIndex, placeM, joints, sideM = 0) {
  return BODY_PARTS.map((part) => {
    const fromM = joints[part.fromBoneName].positionM;
    let toM = joints[part.toBoneName].positionM;
    // The head goes on past its joint, the way the neck points.
    if (part.pastM) {
      const alongNumber = minus(toM, fromM);
      toM = plus(toM, times(alongNumber, part.pastM / (Math.hypot(...alongNumber) || 1)));
    }
    return { partName: part.partName, fromM: onLine(fighterIndex, placeM, fromM, sideM), toM: onLine(fighterIndex, placeM, toM, sideM), radiusM: part.radiusM };
  });
}

/** A blade on the line, from what the fit says the hand holds ({ positionM, rotation }): it runs up out of the fist. */
export function bladeOf(fighterIndex, placeM, held, settings = FIGHT_SETTINGS, sideM = 0) {
  const alongNumber = turned(held.rotation, [0, 1, 0]);
  return {
    fromM: onLine(fighterIndex, placeM, plus(held.positionM, times(alongNumber, settings.bladeStartM)), sideM),
    toM: onLine(fighterIndex, placeM, plus(held.positionM, times(alongNumber, settings.bladeStartM + settings.bladeLengthM)), sideM),
    // Out of the blade's flat, on the line: a sword's +x, as its edges are +z and -z.
    flatWay: onLine(fighterIndex, 0, turned(held.rotation, [1, 0, 0])),
    held: { positionM: [...held.positionM], rotation: [...held.rotation] },
  };
}

/**
 * How much of a cut goes through the blade's flat, from 0 (edge-on: a real cut) to 1 (flat-on: a slap), for a blade
 * whose tip moved moved. A thrust along the blade, and a blade that doesn't say where its flat is, count as edge-on.
 */
export function flatShareOf(blade, moved) {
  if (!blade.flatWay || !moved) return 0;
  const alongNumber = minus(blade.toM, blade.fromM);
  const alongLengthM = Math.hypot(...alongNumber) || 1;
  const alongWay = times(alongNumber, 1 / alongLengthM);
  const acrossNumber = minus(moved, times(alongWay, dot(moved, alongWay)));
  const acrossM = Math.hypot(...acrossNumber);
  const movedM = Math.hypot(...moved);
  if (movedM <= 1e-9 || acrossM < movedM * 0.4) return 0;
  return Math.abs(dot(acrossNumber, blade.flatWay)) / acrossM;
}

/** How near two stretches come to each other, and the point halfway between them where they are nearest. */
export function nearest(firstFromM, firstToM, secondFromM, secondToM) {
  const [firstAlong, secondAlong, between] = [minus(firstToM, firstFromM), minus(secondToM, secondFromM), minus(firstFromM, secondFromM)];
  const [firstSquaredNumber, secondSquaredNumber, acrossNumber] = [dot(firstAlong, firstAlong), dot(secondAlong, secondAlong), dot(secondAlong, between)];
  let firstShareNumber = 0;
  let secondShareNumber = 0;
  if (firstSquaredNumber > 1e-12 && secondSquaredNumber > 1e-12) {
    const [alongNumber, bothNumber] = [dot(firstAlong, between), dot(firstAlong, secondAlong)];
    const spreadNumber = firstSquaredNumber * secondSquaredNumber - bothNumber * bothNumber;
    firstShareNumber = spreadNumber > 1e-12 ? clamp((bothNumber * acrossNumber - alongNumber * secondSquaredNumber) / spreadNumber, 0, 1) : 0;
    secondShareNumber = (bothNumber * firstShareNumber + acrossNumber) / secondSquaredNumber;
    if (secondShareNumber < 0) [secondShareNumber, firstShareNumber] = [0, clamp(-alongNumber / firstSquaredNumber, 0, 1)];
    else if (secondShareNumber > 1) [secondShareNumber, firstShareNumber] = [1, clamp((bothNumber - alongNumber) / firstSquaredNumber, 0, 1)];
  } else if (firstSquaredNumber > 1e-12) firstShareNumber = clamp(-dot(firstAlong, between) / firstSquaredNumber, 0, 1);
  else if (secondSquaredNumber > 1e-12) secondShareNumber = clamp(acrossNumber / secondSquaredNumber, 0, 1);
  const [onFirstM, onSecondM] = [plus(firstFromM, times(firstAlong, firstShareNumber)), plus(secondFromM, times(secondAlong, secondShareNumber))];
  return { gapM: Math.hypot(...minus(onFirstM, onSecondM)), positionM: mixed(onFirstM, onSecondM, 0.5), onFirstM, onSecondM, firstShare: firstShareNumber };
}

/**
 * Makes a fight. Each frame, step(deltaSec, bodies, blades) takes each fighter's body parts (bodyParts) and blade
 * (bladeOf, or null while it holds none), and answers what happened, as a list of events:
 * - { eventKind: "clash", positionM, parriedFighterIndex, isGuardBroken, isPerfect, blockedFighterIndex, damagePct }:
 *   two blades met. parriedFighterIndex is staggered: the cutter, by a perfect parry, or with isGuardBroken the one
 *   who held, against a heavy cut or with its back to the edge; null for none. blockedFighterIndex held still and
 *   blocked the cut, losing damagePct; null when nothing was blocked.
 * - { eventKind: "hit", fighterIndex, byFighterIndex, partName, positionM, strikeKind, damagePct, fullPct, isHeavy }:
 *   strikeKind is "cut", "flick" (a cut with hardly an arm behind it) or "flat"; fullPct is how much arm was behind it.
 * - { eventKind: "round_over", winnerFighterIndex }, null when both fell together
 * - { eventKind: "round_started" } and { eventKind: "match_over", winnerFighterIndex }
 * damagePcts scales each fighter's cuts (100 as they are); healthPcts is what each starts a round with.
 * Each fighter's stoppedHeld is where its sword is held while stopped on the other's (a fit's held), or null.
 */
export function createFight(settings = FIGHT_SETTINGS, { damagePcts = [100, 100], healthPcts = [settings.healthPct, settings.healthPct] } = {}) {
  const newFighter = (fighterIndex) => ({
    /** How far from the middle it stands. */
    placeM: settings.markDistanceM / 2,
    wantedPlaceM: settings.engageDistanceM / 2,
    /** How fast the game is walking it now: above zero toward the other fighter, below zero backing away. */
    walkSpeedMPerSec: 0,
    healthPct: healthPcts[fighterIndex],
    roundWinCount: 0,
    safeForSec: 0,
    clashedForSec: 0,
    staggeredForSec: 0,
    /** Whether its blade is on the other fighter now. */
    /** Whether its blade has hit, or been stopped, and must slow or come away before it can hit again. */
    isBladeSpent: false,
    /** How far its hand has gone in this swing, straight from where the swing began: since its tip last slowed to held
     * or turned back. Where the swing began, and the way its tip goes in it. */
    handSwingDistanceM: 0,
    swingStartHandM: null,
    swingTipWay: null,
    /** Where its sword is held while stopped on the other's blade (null while it follows the hand), and how long. */
    stoppedHeld: null,
    /** The way from the other blade to this one, kept while they're apart, so a blade that jumps through between two
     * frames is put back on its own side. */
    sideWay: null,
    lastHandHeld: null,
    lastShownHeld: null,
    /** How long it's without its sword, knocked out of its hand. */
    disarmedForSec: 0,
    /** The fastest its tip went in the last timingForgivenessSec, and how long that still counts. */
    forgivenTipSpeedMPerSec: 0,
    forgivenForSec: 0,
    /** How fast its tip is going now, and how long it has been held still (a guard just put in place is a fresh one). */
    tipSpeedMPerSec: 0,
    heldForSec: 0,
    lastBlade: null,
    /** Where its player wants it to stand (null: within reach), and whether the heavy button is held. */
    intendedPlaceM: null,
    isLunging: false,
    isCharging: false,
    /** How far it has stepped to its right (below zero its left), and how far its player wants. */
    sideM: 0,
    intendedSideM: 0,
    lastBladeSideM: null,
    /** Whether it's being knocked back by a hit: its own footwork waits till it's there. */
    isKnockedBack: false,
    /** How long the heavy cut has charged; it's ready from heavyChargeDurationSec. */
    chargedForSec: 0,
    /** Whether a heavy cut is under way: it's spent when the swing ends, landed or not. */
    isHeavySwinging: false,
    /** Where the fighter stood when its blades were last measured: its own walk is no swing. */
    lastBladePlaceM: null,
  });
  /** A heavy cut is used up: landed, met a blade, or swung at the air. */
  const spendHeavy = (fighter) => {
    Object.assign(fighter, { isHeavySwinging: false, chargedForSec: 0 });
  };
  /** How much arm is behind a fighter's cut now, from 0 to 1: how far its hand went in the swing, past its first stretch, and how fast. */
  const powerShareOf = (fighter) => {
    const handShareNumber = clamp((fighter.handSwingDistanceM - settings.leastHandSwingDistanceM) / (settings.fullHandSwingDistanceM - settings.leastHandSwingDistanceM), 0, 1);
    const speedShareNumber = clamp((fighter.forgivenTipSpeedMPerSec - settings.hitSpeedMPerSec) / (settings.fullCutSpeedMPerSec - settings.hitSpeedMPerSec), 0, 1);
    return handShareNumber * (0.65 + 0.35 * speedShareNumber);
  };
  /** What a cut with powerShare behind it takes, by fighterIndex. */
  /**
   * The blades as they are, solid: each hand's blade (handBlades, bladeOf's) kept out of the other's blade as it was
   * last, by turning it about its grip (or, near the grip, shifting it), so it presses on it or slides along it. Two
   * blades pressed together push: the stronger arm (a guard held still is braced) drives the other back, and one driven
   * too far from its hand is beaten aside. A staggered fighter's reeling blade stops nothing, and a disarmed one has
   * none. Sets each fighter's stoppedHeld while its sword is kept from its hand.
   */
  const solidBlades = (handBlades, placesM, sidesM, stepSec, events) => {
    const reachNumber = settings.bladeStartM + settings.bladeLengthM;
    const shown = handBlades.map((handBlade, fighterIndex) => (fight.fighters[fighterIndex].disarmedForSec > 0 ? null : handBlade));
    const strengths = shown.map((handBlade, fighterIndex) => {
      const fighter = fight.fighters[fighterIndex];
      if (!handBlade) return 0;
      if (!handBlade.held || !fighter.lastHandHeld || stepSec <= 0) return settings.bracedHandSpeedMPerSec;
      // Its hand's own speed, and its hand's tip's: a blade the hand holds still is braced.
      const tipOf = (held) => plus(held.positionM, times(turned(held.rotation, [0, 1, 0]), reachNumber));
      const handSpeedMPerSec = Math.hypot(...minus(handBlade.held.positionM, fighter.lastHandHeld.positionM)) / stepSec;
      const handTipSpeedMPerSec = Math.hypot(...minus(tipOf(handBlade.held), tipOf(fighter.lastHandHeld))) / stepSec;
      return handTipSpeedMPerSec < settings.heldSpeedMPerSec ? Math.max(handSpeedMPerSec, settings.bracedHandSpeedMPerSec) : handSpeedMPerSec;
    });
    const isSolid = shown.map((handBlade, fighterIndex) => handBlade !== null && handBlade.held !== undefined && fight.fighters[fighterIndex].staggeredForSec <= 0 && !fight.fighters[fighterIndex].isHeavySwinging);
    // The other blade as it was last, where its fighter stands now.
    const obstacles = shown.map((handBlade, fighterIndex) => {
      const other = fight.fighters[1 - fighterIndex];
      if (!handBlade || !shown[1 - fighterIndex] || !isSolid[1 - fighterIndex] || !isSolid[fighterIndex]) return null;
      return bladeOf(1 - fighterIndex, placesM[1 - fighterIndex], other.lastShownHeld ?? shown[1 - fighterIndex].held, settings, sidesM[1 - fighterIndex]);
    });
    /** How far a blade at gripM along `along` goes into obstacle, from the side sideWay. */
    const depthOf = (gripM, alongNumber, obstacle, sideWay) => {
      const met = nearest(plus(gripM, times(alongNumber, settings.bladeStartM)), plus(gripM, times(alongNumber, reachNumber)), obstacle.fromM, obstacle.toM);
      return { met, depthM: settings.bladeRadiusM * 2 + TOUCH_GAP_M - dot(minus(met.onFirstM, met.onSecondM), sideWay) };
    };
    /** The blade kept out of obstacle by keptShare of how far it went in. */
    const keptOut = (blade, fighterIndex, obstacle, sideWay, keptShare) => {
      let gripM = onLine(fighterIndex, placesM[fighterIndex], blade.held.positionM, sidesM[fighterIndex]);
      const handAlong = unit(minus(blade.toM, blade.fromM));
      let alongNumber = handAlong;
      for (let tryIndex = 0; tryIndex < 4; tryIndex += 1) {
        const { met, depthM } = depthOf(gripM, alongNumber, obstacle, sideWay);
        const pushM = depthM * (tryIndex === 0 ? keptShare : 1);
        if (pushM <= 1e-4 || (tryIndex > 0 && keptShare < 1)) break;
        const fromGripShareNumber = (settings.bladeStartM + settings.bladeLengthM * met.firstShare) / reachNumber;
        if (fromGripShareNumber > 0.3) alongNumber = unit(minus(plus(plus(gripM, times(alongNumber, reachNumber)), times(sideWay, pushM / fromGripShareNumber)), gripM));
        else gripM = plus(gripM, times(sideWay, pushM));
      }
      const held = {
        positionM: offLine(fighterIndex, placesM[fighterIndex], gripM, sidesM[fighterIndex]),
        rotation: rotationTimes(rotationBetween(offLine(fighterIndex, 0, handAlong, 0), offLine(fighterIndex, 0, alongNumber, 0)), blade.held.rotation),
      };
      return bladeOf(fighterIndex, placesM[fighterIndex], held, settings, sidesM[fighterIndex]);
    };
    // Each blade's way from the other, as it was; where none is kept yet, as it is now.
    const sideWays = shown.map((handBlade, fighterIndex) => {
      const fighter = fight.fighters[fighterIndex];
      if (!obstacles[fighterIndex]) return (fighter.sideWay = null);
      if (fighter.sideWay) return fighter.sideWay;
      const met = nearest(handBlade.fromM, handBlade.toM, obstacles[fighterIndex].fromM, obstacles[fighterIndex].toM);
      return unit(minus(met.onFirstM, met.onSecondM));
    });
    const depthsM = shown.map((handBlade, fighterIndex) => (obstacles[fighterIndex] ? depthOf(onLine(fighterIndex, placesM[fighterIndex], handBlade.held.positionM, sidesM[fighterIndex]), unit(minus(handBlade.toM, handBlade.fromM)), obstacles[fighterIndex], sideWays[fighterIndex]).depthM : 0));
    if (obstacles[0] && obstacles[1]) {
      // The stronger first, kept out only by its share; then the weaker kept wholly out of where the stronger went.
      const strongerIndex = strengths[0] >= strengths[1] ? 0 : 1;
      const weakerIndex = 1 - strongerIndex;
      const isPressing = depthsM[strongerIndex] > PRESS_DEPTH_M && depthsM[weakerIndex] > PRESS_DEPTH_M;
      const strongerShareNumber = isPressing ? strengths[weakerIndex] / (strengths[0] + strengths[1] || 1) : 1;
      if (depthsM[strongerIndex] > PRESS_DEPTH_M) shown[strongerIndex] = keptOut(handBlades[strongerIndex], strongerIndex, obstacles[strongerIndex], sideWays[strongerIndex], strongerShareNumber);
      const weakerObstacle = shown[strongerIndex];
      const weakerMet = nearest(handBlades[weakerIndex].fromM, handBlades[weakerIndex].toM, weakerObstacle.fromM, weakerObstacle.toM);
      if (settings.bladeRadiusM * 2 - dot(minus(weakerMet.onFirstM, weakerMet.onSecondM), sideWays[weakerIndex]) > 1e-4) shown[weakerIndex] = keptOut(handBlades[weakerIndex], weakerIndex, weakerObstacle, sideWays[weakerIndex], 1);
      // Driven too far from its hand by a moving arm, a guard is beaten aside.
      const drivenM = Math.hypot(...minus(shown[weakerIndex].toM, handBlades[weakerIndex].toM));
      const isDriving = fight.fighters[strongerIndex].tipSpeedMPerSec >= settings.heldSpeedMPerSec;
      if (isPressing && isDriving && drivenM > settings.bindLostDistanceM) {
        fight.fighters[weakerIndex].staggeredForSec = settings.beatenDurationSec;
        shown[weakerIndex] = handBlades[weakerIndex];
        events.push({ eventKind: "clash", positionM: mixed(shown[weakerIndex].toM, shown[strongerIndex].toM, 0.5), parriedFighterIndex: weakerIndex, isGuardBroken: true, isPerfect: false, isDisarm: false, blockedFighterIndex: null, damagePct: 0 });
      }
    }
    // Each fighter's sword as it is, and its way from the other kept for the next step.
    shown.forEach((blade, fighterIndex) => {
      const fighter = fight.fighters[fighterIndex];
      const isKept = blade !== null && blade !== handBlades[fighterIndex];
      fighter.stoppedHeld = isKept ? blade.held : null;
      fighter.lastShownHeld = blade?.held ?? null;
      if (obstacles[fighterIndex] && blade) {
        const otherNow = shown[1 - fighterIndex];
        const met = nearest(blade.fromM, blade.toM, otherNow.fromM, otherNow.toM);
        const way = minus(met.onFirstM, met.onSecondM);
        fighter.sideWay = Math.hypot(...way) > 1e-4 && dot(way, sideWays[fighterIndex]) > 0 ? unit(way) : sideWays[fighterIndex];
      }
    });
    return shown;
  };
  const cutDamagePctOf = (powerShareNumber, fighterIndex) => ((settings.leastCutDamagePct + (settings.mostCutDamagePct - settings.leastCutDamagePct) * powerShareNumber) * damagePcts[fighterIndex]) / 100;
  const fight = {
    settings,
    damagePcts,
    healthPcts,
    fighters: [newFighter(0), newFighter(1)],
    /** "walking_in", "fighting", "round_over" or "match_over". */
    phaseName: "walking_in",
    roundNumber: 1,
    winnerFighterIndex: null,
    pauseForSec: 0,

    /**
     * What a fighter's player wants: wantedPlaceM where to stand, from the middle (null for within reach), sideM
     * how far to step to its right out of the line (below zero its left), isCharging whether the heavy button
     * is held, and isLunging whether the player's body is surging in.
     */
    setIntent(fighterIndex, { wantedPlaceM = null, isCharging = false, sideM = 0, isLunging = false }) {
      const fighter = fight.fighters[fighterIndex];
      fighter.intendedSideM = Number.isFinite(sideM) ? clamp(sideM, -settings.farthestSideM, settings.farthestSideM) : 0;
      fighter.isLunging = isLunging === true;
      fighter.intendedPlaceM = Number.isFinite(wantedPlaceM) ? clamp(wantedPlaceM, fighter.isLunging ? settings.lungeNearestPlaceM : settings.nearestPlaceM, settings.farthestPlaceM) : null;
      fighter.isCharging = isCharging === true;
    },

    step(deltaSec, bodies, blades) {
      const events = [];
      const stepSec = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, 0.1);

      // The blades given were placed where the fighters stood before this step's walk.
      const bladePlacesM = fight.fighters.map((fighter) => fighter.placeM);
      const bladeSidesM = fight.fighters.map((fighter) => fighter.sideM);
      // Solid blades: each is kept out of the other, as the other was last, pressed on it or sliding along it.
      const handBlades = blades;
      blades = solidBlades(handBlades, bladePlacesM, bladeSidesM, stepSec, events);
      // The walk: each fighter toward where it wants to be while fighting, never into the other; else where the game
      // walks it. One that was hit is knocked back, faster than it steps.
      fight.fighters.forEach((fighter, fighterIndex) => {
        const other = fight.fighters[1 - fighterIndex];
        if (fight.phaseName === "fighting" && !fighter.isKnockedBack) {
          const [closestGapM, nearestPlaceM] = fighter.isLunging ? [settings.lungeClosestGapM, settings.lungeNearestPlaceM] : [settings.closestGapM, settings.nearestPlaceM];
          fighter.wantedPlaceM = Math.max(fighter.intendedPlaceM ?? settings.engageDistanceM / 2, closestGapM - other.placeM, nearestPlaceM);
        }
        const leftM = fighter.placeM - fighter.wantedPlaceM;
        const isLunging = fighter.isLunging === true && fight.phaseName === "fighting" && !fighter.isKnockedBack;
        const stepSpeedMPerSec = isLunging ? settings.lungeSpeedMPerSec : settings.stepSpeedMPerSec * (fighter.isCharging ? settings.chargingStepSpeedPct / 100 : 1);
        const stepChangeMPerSecPerSec = isLunging ? settings.lungeAccelerationMPerSecSquared : settings.stepAccelerationMPerSecSquared;
        const speedMPerSec = fight.phaseName !== "fighting" ? settings.walkSpeedMPerSec : fighter.isKnockedBack ? settings.knockBackSpeedMPerSec : stepSpeedMPerSec;
        // A step gathers speed and slows to arrive, by the body's weight; a knock back is sudden.
        const isSudden = fighter.isKnockedBack || fight.phaseName !== "fighting";
        const wantedSpeedMPerSec = Math.sign(leftM) * Math.min(speedMPerSec, isSudden ? Infinity : Math.sqrt(2 * stepChangeMPerSecPerSec * Math.abs(leftM)));
        const lastSpeedMPerSec = fighter.walkSpeedMPerSec;
        const changeMPerSec = stepChangeMPerSecPerSec * stepSec;
        const nowSpeedMPerSec = isSudden ? wantedSpeedMPerSec : lastSpeedMPerSec + clamp(wantedSpeedMPerSec - lastSpeedMPerSec, -changeMPerSec, changeMPerSec);
        const isArriving = Math.abs(leftM) <= Math.abs(nowSpeedMPerSec) * stepSec + 1e-4 && (isSudden || Math.abs(nowSpeedMPerSec) <= changeMPerSec * 2);
        const walkedM = isArriving ? leftM : nowSpeedMPerSec * stepSec;
        fighter.placeM = isArriving ? fighter.wantedPlaceM : fighter.placeM - walkedM;
        fighter.walkSpeedMPerSec = isArriving ? 0 : nowSpeedMPerSec;
        fighter.safeForSec = Math.max(0, fighter.safeForSec - stepSec);
        fighter.clashedForSec = Math.max(0, fighter.clashedForSec - stepSec);
        fighter.staggeredForSec = Math.max(0, fighter.staggeredForSec - stepSec);
        fighter.disarmedForSec = Math.max(0, fighter.disarmedForSec - stepSec);
        if (isArriving) fighter.isKnockedBack = false;
        // The sidestep, while fighting; back on the line otherwise.
        const wantedSideM = fight.phaseName === "fighting" ? fighter.intendedSideM : 0;
        const sideLeftM = wantedSideM - fighter.sideM;
        fighter.sideM += Math.sign(sideLeftM) * Math.min(Math.abs(sideLeftM), settings.sideStepSpeedMPerSec * stepSec);
      });
      if (fight.phaseName === "walking_in" && fight.fighters.every((fighter) => fighter.placeM <= settings.engageDistanceM / 2)) fight.phaseName = "fighting";
      if (fight.phaseName === "round_over") {
        fight.pauseForSec -= stepSec;
        if (fight.pauseForSec <= 0) {
          fight.fighters.forEach((fighter, fighterIndex) => Object.assign(fighter, { healthPct: healthPcts[fighterIndex], wantedPlaceM: settings.engageDistanceM / 2, safeForSec: 0, clashedForSec: 0, staggeredForSec: 0, handSwingDistanceM: 0, swingStartHandM: null, swingTipWay: null, stoppedHeld: null, sideWay: null, lastShownHeld: null, disarmedForSec: 0, chargedForSec: 0, isHeavySwinging: false, isKnockedBack: false }));
          Object.assign(fight, { phaseName: "walking_in", roundNumber: fight.roundNumber + 1, winnerFighterIndex: null });
          events.push({ eventKind: "round_started" });
        }
      }

      // The blades, over the frame in short stretches: a fast cut passes through a body or a blade between two frames.
      const from = fight.fighters.map((fighter, fighterIndex) => (blades[fighterIndex] && fighter.lastBlade ? fighter.lastBlade : blades[fighterIndex]));
      // How fast each tip moves against its own body (a fighter knocked back isn't swinging), and how fast toward the other.
      const ownMoves = (pointName) => blades.map((blade, fighterIndex) => {
        const fighter = fight.fighters[fighterIndex];
        if (!blade || stepSec <= 0) return [0, 0, 0];
        const shiftedM = fighter.lastBladePlaceM === null ? 0 : bladePlacesM[fighterIndex] - fighter.lastBladePlaceM;
        const sidesteppedM = fighter.lastBladeSideM === null ? 0 : bladeSidesM[fighterIndex] - fighter.lastBladeSideM;
        const moved = minus(blade[pointName], from[fighterIndex][pointName]);
        moved[0] -= fighterIndex === 0 ? -shiftedM : shiftedM;
        moved[2] -= fighterIndex === 0 ? sidesteppedM : -sidesteppedM;
        return moved;
      });
      const tipMoves = ownMoves("toM");
      // The hand, for the arm behind a cut: a wrist's flick swings the tip far and the hand hardly at all. The fit
      // holds it in its fighter's own space, so its fighter's walk is no part of it.
      const handMoves = handBlades.map((blade, fighterIndex) => (blade?.held && fight.fighters[fighterIndex].lastHandHeld ? minus(blade.held.positionM, fight.fighters[fighterIndex].lastHandHeld.positionM) : [0, 0, 0]));
      const tipSpeedsMPerSec = tipMoves.map((moved) => (stepSec > 0 ? Math.hypot(...moved) / stepSec : 0));
      const handSpeedsMPerSec = handMoves.map((moved) => (stepSec > 0 ? Math.hypot(...moved) / stepSec : 0));
      const closingSpeedsMPerSec = tipMoves.map((moved, fighterIndex) => (stepSec > 0 ? (fighterIndex === 0 ? moved[0] : -moved[0]) / stepSec : 0));
      fight.fighters.forEach((fighter, fighterIndex) => {
        const speedMPerSec = tipSpeedsMPerSec[fighterIndex];
        fighter.tipSpeedMPerSec = speedMPerSec;
        fighter.heldForSec = speedMPerSec < settings.heldSpeedMPerSec ? fighter.heldForSec + stepSec : 0;
        const handM = handBlades[fighterIndex]?.held?.positionM ?? null;
        if (speedMPerSec < settings.heldSpeedMPerSec || !handM) Object.assign(fighter, { handSwingDistanceM: 0, swingStartHandM: null, swingTipWay: null });
        else {
          const tipWay = unit(tipMoves[fighterIndex]);
          const isTurnedBack = fighter.swingTipWay !== null && dot(tipWay, fighter.swingTipWay) < settings.reversedSwingCosineNumber;
          if (fighter.swingStartHandM === null || isTurnedBack) Object.assign(fighter, { swingStartHandM: minus(handM, handMoves[fighterIndex]), swingTipWay: tipWay });
          else fighter.swingTipWay = unit(plus(fighter.swingTipWay, times(minus(tipWay, fighter.swingTipWay), settings.swingWayFollowShareNumber)));
          fighter.handSwingDistanceM = Math.hypot(...minus(handM, fighter.swingStartHandM));
        }
        fighter.forgivenForSec = Math.max(0, fighter.forgivenForSec - stepSec);
        if (speedMPerSec >= fighter.forgivenTipSpeedMPerSec || fighter.forgivenForSec <= 0) Object.assign(fighter, { forgivenTipSpeedMPerSec: speedMPerSec, forgivenForSec: settings.timingForgivenessSec });
        if (fight.phaseName !== "fighting") return;
        const isSwingingNow = speedMPerSec >= settings.hitSpeedMPerSec;
        // The heavy cut charges while the button is held; a swing with it ready is heavy until the swing ends.
        const isReady = fighter.chargedForSec >= settings.heavyChargeDurationSec;
        if (isReady && isSwingingNow) fighter.isHeavySwinging = true;
        if (fighter.isHeavySwinging && speedMPerSec < settings.heldSpeedMPerSec) spendHeavy(fighter);
        fighter.chargedForSec = fighter.isCharging && !fighter.isHeavySwinging ? fighter.chargedForSec + stepSec : fighter.isHeavySwinging ? fighter.chargedForSec : 0;
      });
      const furthestM = Math.max(0, ...blades.map((blade, fighterIndex) => (blade ? Math.hypot(...minus(blade.toM, from[fighterIndex].toM)) : 0)));
      const stretchCount = clamp(Math.ceil(furthestM / 0.03), 1, 12);
      const hitFighterIndexes = new Set();
      for (let stretchIndex = 1; stretchIndex <= stretchCount && fight.phaseName === "fighting"; stretchIndex += 1) {
        const shareNumber = stretchIndex / stretchCount;
        const now = blades.map((blade, fighterIndex) => (blade && { fromM: mixed(from[fighterIndex].fromM, blade.fromM, shareNumber), toM: mixed(from[fighterIndex].toM, blade.toM, shareNumber), flatWay: blade.flatWay }));
        if (now[0] && now[1]) {
          const met = nearest(now[0].fromM, now[0].toM, now[1].fromM, now[1].toM);
          // Blades meet, but a staggered fighter's reeling blade stops nothing.
          if (met.gapM <= settings.bladeRadiusM * 2 + 0.004 && fight.fighters.every((fighter) => fighter.staggeredForSec <= 0)) {
            // Who swung into whom: the one going fast, into a blade held still, whichever way it cuts (across is a cut
            // too). A guard that has just stopped is held, however fast it came. A blade drawn back away from the other
            // isn't going at anyone.
            const isSwinging = fight.fighters.map((fighter, fighterIndex) => fighter.forgivenTipSpeedMPerSec >= settings.hitSpeedMPerSec && tipSpeedsMPerSec[fighterIndex] >= settings.heldSpeedMPerSec && closingSpeedsMPerSec[fighterIndex] > -settings.heldSpeedMPerSec);
            const isHeld = tipSpeedsMPerSec.map((speedMPerSec) => speedMPerSec < settings.heldSpeedMPerSec);
            let cutterIndex = null;
            if (isSwinging[0] && isHeld[1] && !isSwinging[1]) cutterIndex = 0;
            else if (isSwinging[1] && isHeld[0] && !isSwinging[0]) cutterIndex = 1;
            const isHeavy = cutterIndex !== null && fight.fighters[cutterIndex].isHeavySwinging;
            if (isSwinging.some(Boolean) && fight.fighters.every((fighter) => fighter.clashedForSec <= 0)) {
              let parriedFighterIndex = null;
              let isGuardBroken = false;
              let isPerfect = false;
              let blockedFighterIndex = null;
              let damagePct = 0;
              let isDisarm = false;
              // Two blades both moving: a committed arm beats one waved from the wrist aside.
              const strongerIndex = handSpeedsMPerSec[0] >= handSpeedsMPerSec[1] ? 0 : 1;
              const isBeat = cutterIndex === null && isSwinging[strongerIndex] && handSpeedsMPerSec[strongerIndex] >= settings.beatHandSpeedMPerSec && handSpeedsMPerSec[strongerIndex] >= handSpeedsMPerSec[1 - strongerIndex] * settings.beatStrengthShare;
              if (isBeat) {
                [parriedFighterIndex, isGuardBroken] = [1 - strongerIndex, true];
                fight.fighters[1 - strongerIndex].staggeredForSec = settings.beatenDurationSec;
              } else if (cutterIndex !== null) {
                const holderIndex = 1 - cutterIndex;
                const [cutter, holder] = [fight.fighters[cutterIndex], fight.fighters[holderIndex]];
                if (isHeavy) {
                  // A heavy cut breaks the guard it meets: the one who held is staggered.
                  spendHeavy(cutter);
                  [parriedFighterIndex, isGuardBroken] = [holderIndex, true];
                } else if (holder.heldForSec <= settings.perfectParryWindowSec) {
                  // A guard that arrived just in time, not one waiting there, staggers the cutter long enough to answer;
                  // a big cut parried so is knocked out of its hand.
                  spendHeavy(cutter);
                  [parriedFighterIndex, isPerfect] = [cutterIndex, true];
                  isDisarm = powerShareOf(cutter) >= settings.disarmPowerShare;
                } else {
                  // A block: a little gets through and the one who held gives ground; with its back to the edge and
                  // no ground to give, a full cut breaks its guard.
                  const powerShareNumber = powerShareOf(cutter);
                  blockedFighterIndex = holderIndex;
                  damagePct = Math.min(holder.healthPct, Math.round((cutDamagePctOf(powerShareNumber, cutterIndex) * settings.blockedDamageSharePct) / 100));
                  holder.healthPct -= damagePct;
                  if (holder.placeM >= settings.farthestPlaceM - settings.cornerMarginM && powerShareNumber >= settings.guardBreakPowerShare) [parriedFighterIndex, isGuardBroken] = [holderIndex, true];
                  else Object.assign(holder, { wantedPlaceM: Math.min(settings.farthestPlaceM, holder.placeM + settings.blockPushDistanceM), isKnockedBack: true });
                }
              }
              if (parriedFighterIndex !== null && !isBeat) fight.fighters[parriedFighterIndex].staggeredForSec = isPerfect ? settings.perfectStaggerDurationSec : settings.staggerDurationSec;
              if (isDisarm) Object.assign(fight.fighters[parriedFighterIndex], { disarmedForSec: settings.disarmDurationSec, staggeredForSec: settings.disarmDurationSec });
              events.push({ eventKind: "clash", positionM: met.positionM, parriedFighterIndex, isGuardBroken, isPerfect, isDisarm, blockedFighterIndex, damagePct });
              for (const fighter of fight.fighters) Object.assign(fighter, { clashedForSec: settings.clashDurationSec, isBladeSpent: true });
            }
          }
        }
        for (const [byFighterIndex, fighterIndex] of [[0, 1], [1, 0]]) {
          const [attacker, fighter, blade] = [fight.fighters[byFighterIndex], fight.fighters[fighterIndex], now[byFighterIndex]];
          if (!blade) continue;
          let touched = null;
          for (const part of bodies[fighterIndex]) {
            const met = nearest(blade.fromM, blade.toM, part.fromM, part.toM);
            if (met.gapM > part.radiusM + settings.bladeRadiusM + settings.aimForgivenessM) continue;
            touched = { partName: part.partName, positionM: met.positionM };
            break;
          }
          // A hit is a fast blade on the body. One that hit or was stopped has to slow down or come away first, so a
          // cut through a body is one hit; a blade resting in a body at close range cuts again as soon as it swings.
          if (touched === null || attacker.forgivenTipSpeedMPerSec < settings.heldSpeedMPerSec) attacker.isBladeSpent = false;
          const isArriving = touched !== null && !attacker.isBladeSpent;
          if (!isArriving || hitFighterIndexes.has(fighterIndex) || fighter.safeForSec > 0 || attacker.clashedForSec > 0 || attacker.staggeredForSec > 0 || attacker.forgivenTipSpeedMPerSec < settings.hitSpeedMPerSec) continue;
          hitFighterIndexes.add(fighterIndex);
          attacker.isBladeSpent = true;
          const isHeavy = attacker.isHeavySwinging;
          if (isHeavy) spendHeavy(attacker);
          // What struck, and what it takes: a cut by the arm behind it; a slap with the flat, or a flick with hardly an
          // arm behind it, nothing.
          const isFlat = flatShareOf(blade, tipMoves[byFighterIndex]) > settings.flatCutShare;
          const powerShareNumber = powerShareOf(attacker);
          const cutPct = isFlat ? 0 : cutDamagePctOf(powerShareNumber, byFighterIndex) + (isHeavy ? settings.heavyExtraDamagePct : 0);
          const strikeKind = isFlat ? "flat" : cutPct < settings.flickBelowDamagePct ? "flick" : "cut";
          events.push({ eventKind: "hit", fighterIndex, byFighterIndex, strikeKind, damagePct: strikeKind === "cut" ? Math.min(fighter.healthPct, Math.round(cutPct)) : 0, fullPct: Math.round(powerShareNumber * 100), isHeavy: isHeavy && strikeKind === "cut", ...touched });
        }
      }
      for (const event of events) {
        if (event.eventKind !== "hit") continue;
        const fighter = fight.fighters[event.fighterIndex];
        fighter.healthPct -= event.damagePct;
        // A flick or a slap only taps: it neither stops a fighter nor pushes it back.
        if (event.strikeKind !== "cut") continue;
        fighter.safeForSec = settings.safeDurationSec;
        fighter.staggeredForSec = 0;
        fighter.wantedPlaceM = Math.min(settings.farthestPlaceM, fighter.placeM + settings.knockBackDistanceM);
        fighter.isKnockedBack = true;
      }
      if (fight.phaseName === "fighting" && fight.fighters.some((fighter) => fighter.healthPct <= 0)) {
        const standing = fight.fighters.map((fighter, fighterIndex) => (fighter.healthPct > 0 ? fighterIndex : null)).filter((fighterIndex) => fighterIndex !== null);
        const winnerFighterIndex = standing.length === 1 ? standing[0] : null;
        if (winnerFighterIndex !== null) fight.fighters[winnerFighterIndex].roundWinCount += 1;
        const isMatchOver = winnerFighterIndex !== null && fight.fighters[winnerFighterIndex].roundWinCount >= settings.roundsToWinCount;
        Object.assign(fight, { phaseName: isMatchOver ? "match_over" : "round_over", winnerFighterIndex, pauseForSec: settings.roundPauseDurationSec });
        for (const fighter of fight.fighters) fighter.wantedPlaceM = settings.markDistanceM / 2;
        events.push({ eventKind: "round_over", winnerFighterIndex });
        if (isMatchOver) events.push({ eventKind: "match_over", winnerFighterIndex });
      }
      fight.fighters.forEach((fighter, fighterIndex) => Object.assign(fighter, { lastBlade: blades[fighterIndex] ?? null, lastHandHeld: handBlades[fighterIndex]?.held ?? null, lastBladePlaceM: bladePlacesM[fighterIndex], lastBladeSideM: bladeSidesM[fighterIndex] }));
      return events;
    },
  };
  return fight;
}
