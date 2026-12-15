// A kart, as numbers: how it speeds up, steers, grips, slides into a drift and shoots out of one, slows on the grass,
// glances off the barrier and bumps the other karts. The same for the player's kart and every rival's: only who drives
// differs (hands.js reads a person, rivals.js drives a rival). No picture reaches here.
//
// Each kart is stepped at a fixed rate (STEP_SEC), so it drives the same on any screen.
import { TRACK, placeOn } from "./track.js";

export const KART = {
  /** Flat out on the road, metres a second; a boost lifts it to boostTopMPerSec for a moment. */
  topMPerSec: 24,
  boostTopMPerSec: 31,
  /** Flat out on the grass. */
  grassTopMPerSec: 11,
  reverseTopMPerSec: 6,
  /** How hard the engine pulls from rest, metres a second each second; it fades toward the top speed. */
  pullMPerSecPerSec: 15,
  boostPullMPerSecPerSec: 26,
  brakeMPerSecPerSec: 26,
  /** Rolling with no gas, metres a second each second. */
  coastMPerSecPerSec: 4,
  /** Full lock: how fast the kart turns, radians a second, at the speed it turns best (turnBestMPerSec). */
  turnRadPerSec: 1.8,
  turnBestMPerSec: 12,
  /** How much of its turn a gripping kart loses from turnBestMPerSec up to a boost's top speed. */
  fastTurnLossShare: 0.6,
  /** How fast sideways sliding dies, per second: gripping, and drifting. */
  gripPerSec: 9,
  driftGripPerSec: 1.6,
  /** A drift starts above this speed, with the wheel turned at least this far. */
  driftFromMPerSec: 9,
  driftFromSteerShare: 0.25,
  /** In a drift the kart turns this share of full lock into it on its own; the wheel adds or takes back driftSteerShare. */
  driftLeanShare: 0.62,
  driftSteerShare: 0.5,
  /** A drift held this long, seconds, charges the first boost (blue sparks), and this long the second (orange). */
  firstChargeSec: 0.9,
  secondChargeSec: 1.9,
  /** How long each boost lasts, seconds: from a blue drift, from an orange one, and from a perfect start. */
  firstBoostSec: 0.7,
  secondBoostSec: 1.3,
  startBoostSec: 1.2,
  /** The kart's size for bumping: a circle this wide round its middle, metres. */
  radiusM: 1.05,
  /** Hitting the barrier: the speed kept along it, and how hard it pushes back off. */
  barrierKeptShare: 0.72,
  barrierBounceShare: 0.35,
};

/** The step the karts are moved by, seconds: fine enough that a fast kart never passes through the barrier. */
export const STEP_SEC = 1 / 120;

/**
 * A kart on the grid: { x, z, headingRad, forwardMPerSec, sidewaysMPerSec, ... }. headingRad 0 faces +z; the race sets
 * off at headingRad π, toward -z.
 */
export function createKart({ x, z, headingRad }) {
  return {
    x,
    z,
    headingRad,
    /** Where it was the step before, to draw it smoothly between steps. */
    previousX: x,
    previousZ: z,
    previousHeadingRad: headingRad,
    forwardMPerSec: 0,
    sidewaysMPerSec: 0,
    /** How fast it's turning, radians a second, turning right above 0: the look leans the kart and its driver by it. */
    turnRadPerSec: 0,
    steerShare: 0,
    /** The drift: null, or { side: -1 left or 1 right, heldSec }. */
    drift: null,
    boostLeftSec: 0,
    isOnGrass: false,
    /** Where it is on the circuit (track.js placeOn), kept up to date. */
    place: placeOn(x, z),
    /** Things that happened in the last step, for the sound and the look: "barrier", "boost", "drift_start". */
    events: [],
  };
}

const forwardOf = (headingRad) => ({ x: Math.sin(headingRad), z: Math.cos(headingRad) });
/** The kart's right: forward turned a quarter clockwise seen from above (y up). */
const rightOf = (headingRad) => ({ x: -Math.cos(headingRad), z: Math.sin(headingRad) });
/** The kart's velocity over the ground, metres a second: { x, z }. */
function velocityOf(kart) {
  const ahead = forwardOf(kart.headingRad);
  const right = rightOf(kart.headingRad);
  return { x: ahead.x * kart.forwardMPerSec + right.x * kart.sidewaysMPerSec, z: ahead.z * kart.forwardMPerSec + right.z * kart.sidewaysMPerSec };
}
/** Sets the kart's velocity over the ground, metres a second, split along it and sideways. */
function setVelocity(kart, velocityX, velocityZ) {
  const ahead = forwardOf(kart.headingRad);
  const right = rightOf(kart.headingRad);
  kart.forwardMPerSec = velocityX * ahead.x + velocityZ * ahead.z;
  kart.sidewaysMPerSec = velocityX * right.x + velocityZ * right.z;
}

/** Its speed over the ground, metres a second. */
export const speedOf = (kart) => Math.hypot(kart.forwardMPerSec, kart.sidewaysMPerSec);
/** The drift's charge: 0 none, 1 blue, 2 orange. */
export const chargeOf = (kart) => (!kart.drift ? 0 : kart.drift.heldSec >= KART.secondChargeSec ? 2 : kart.drift.heldSec >= KART.firstChargeSec ? 1 : 0);

/** Gives the kart a boost of this long, seconds (a longer one already going is kept). */
export function boost(kart, durationSec) {
  kart.boostLeftSec = Math.max(kart.boostLeftSec, durationSec);
  kart.events.push("boost");
}

/**
 * One step of driving. controls: { steerShare -1 (full left) to 1 (full right), gasShare 0 to 1, isBraking,
 * isDriftHeld, topShare }: topShare, 1 if left out, scales the kart's top speeds (a rival's own pace).
 */
export function stepKart(kart, controls, stepSec = STEP_SEC) {
  kart.previousX = kart.x;
  kart.previousZ = kart.z;
  kart.previousHeadingRad = kart.headingRad;
  const steerShareNumber = Math.max(-1, Math.min(1, controls.steerShare || 0));
  kart.steerShare = steerShareNumber;
  kart.isOnGrass = Math.abs(kart.place.acrossM) > TRACK.widthM / 2 + TRACK.kerbWidthM;
  const isBoosting = kart.boostLeftSec > 0;
  kart.boostLeftSec = Math.max(0, kart.boostLeftSec - stepSec);

  // Speed along the kart: the engine pulls toward the top speed, the brake slows and then backs up.
  const topMPerSec = (controls.topShare ?? 1) * (kart.isOnGrass ? (isBoosting ? KART.grassTopMPerSec * 1.5 : KART.grassTopMPerSec) : isBoosting ? KART.boostTopMPerSec : KART.topMPerSec);
  let accelerationMPerSecPerSec = 0;
  if (controls.isBraking) {
    accelerationMPerSecPerSec = kart.forwardMPerSec > 0.5 ? -KART.brakeMPerSecPerSec : -KART.pullMPerSecPerSec * 0.6;
    if (kart.forwardMPerSec < -KART.reverseTopMPerSec) accelerationMPerSecPerSec = 0;
  } else {
    const gasShareNumber = isBoosting ? 1 : Math.max(0, Math.min(1, controls.gasShare || 0));
    const enginePullMPerSecPerSec = isBoosting ? KART.boostPullMPerSecPerSec : KART.pullMPerSecPerSec;
    accelerationMPerSecPerSec = gasShareNumber * enginePullMPerSecPerSec * Math.max(0, 1 - Math.max(0, kart.forwardMPerSec) / topMPerSec);
    if (gasShareNumber < 0.05) accelerationMPerSecPerSec = -Math.sign(kart.forwardMPerSec) * Math.min(Math.abs(kart.forwardMPerSec) / stepSec, KART.coastMPerSecPerSec);
  }
  kart.forwardMPerSec += accelerationMPerSecPerSec * stepSec;
  // Over the top speed (off a boost, or onto the grass): eased back down, not cut.
  if (kart.forwardMPerSec > topMPerSec) kart.forwardMPerSec = Math.max(topMPerSec, kart.forwardMPerSec - (kart.isOnGrass ? 30 : 9) * stepSec);

  // The drift: held with the wheel turned at speed, it slides into the turn; let go, its charge is a boost.
  const speedMPerSec = kart.forwardMPerSec;
  if (controls.isDriftHeld && !kart.drift && speedMPerSec > KART.driftFromMPerSec && Math.abs(steerShareNumber) > KART.driftFromSteerShare && !kart.isOnGrass) {
    kart.drift = { side: Math.sign(steerShareNumber), heldSec: 0 };
    kart.events.push("drift_start");
  }
  if (kart.drift && (!controls.isDriftHeld || speedMPerSec < KART.driftFromMPerSec * 0.7 || kart.isOnGrass)) {
    const chargeLevel = chargeOf(kart);
    if (chargeLevel > 0 && controls.isDriftHeld === false && !kart.isOnGrass) boost(kart, chargeLevel === 2 ? KART.secondBoostSec : KART.firstBoostSec);
    kart.drift = null;
  }

  // Turning: best at middling speeds, slower at a crawl (a kart doesn't spin on the spot) and a little less flat out.
  const speedShareNumber = Math.min(1, Math.abs(speedMPerSec) / KART.turnBestMPerSec);
  // A drift keeps its bite at speed: it's the sharp way round a corner flat out.
  const fadeShareNumber = kart.drift ? 1 : 1 - KART.fastTurnLossShare * Math.max(0, (Math.abs(speedMPerSec) - KART.turnBestMPerSec) / (KART.boostTopMPerSec - KART.turnBestMPerSec));
  let turnShareNumber = steerShareNumber;
  if (kart.drift) {
    kart.drift.heldSec += stepSec;
    turnShareNumber = kart.drift.side * KART.driftLeanShare + steerShareNumber * KART.driftSteerShare;
  }
  const wantedTurnRadPerSec = turnShareNumber * KART.turnRadPerSec * speedShareNumber * fadeShareNumber * Math.sign(speedMPerSec || 1);
  kart.turnRadPerSec += (wantedTurnRadPerSec - kart.turnRadPerSec) * (1 - Math.exp(-stepSec * 14));
  // Turning right is the heading going down (headingRad 0 faces +z, and right of +z is -x).
  const turnRad = kart.turnRadPerSec * stepSec;
  kart.headingRad -= turnRad;
  // The kart turns but its weight carries on: the speed it had swings partly sideways, then the tyres take it back.
  const cosineNumber = Math.cos(turnRad);
  const sineNumber = Math.sin(turnRad);
  const turnedForwardMPerSec = kart.forwardMPerSec * cosineNumber + kart.sidewaysMPerSec * sineNumber;
  const turnedSidewaysMPerSec = kart.sidewaysMPerSec * cosineNumber - kart.forwardMPerSec * sineNumber;
  kart.forwardMPerSec = turnedForwardMPerSec;
  kart.sidewaysMPerSec = turnedSidewaysMPerSec * Math.exp(-stepSec * (kart.drift ? KART.driftGripPerSec : kart.isOnGrass ? KART.gripPerSec * 0.6 : KART.gripPerSec));
  // What the tyres take back of the slide goes mostly on along the kart, so a drift doesn't bleed speed away.
  if (kart.drift) kart.forwardMPerSec += Math.abs(turnedSidewaysMPerSec - kart.sidewaysMPerSec) * 0.55;

  const ahead = forwardOf(kart.headingRad);
  const right = rightOf(kart.headingRad);
  kart.x += (ahead.x * kart.forwardMPerSec + right.x * kart.sidewaysMPerSec) * stepSec;
  kart.z += (ahead.z * kart.forwardMPerSec + right.z * kart.sidewaysMPerSec) * stepSec;
  kart.place = placeOn(kart.x, kart.z, kart.place.index);
  keepInsideBarrier(kart);
}

/** The barrier: a kart past it is put back against it, keeps some speed along it and is pushed back off. */
function keepInsideBarrier(kart) {
  const limitM = TRACK.barrierFromMiddleM - KART.radiusM;
  const acrossM = kart.place.acrossM;
  if (Math.abs(acrossM) <= limitM) return;
  const sideNumber = Math.sign(acrossM);
  const outward = { x: -kart.place.tangentZ * sideNumber, z: kart.place.tangentX * sideNumber };
  const overM = Math.abs(acrossM) - limitM;
  kart.x -= outward.x * overM;
  kart.z -= outward.z * overM;
  // The velocity, split along the barrier and into it.
  const velocity = velocityOf(kart);
  const intoMPerSec = velocity.x * outward.x + velocity.z * outward.z;
  if (intoMPerSec <= 0) return;
  const newX = (velocity.x - outward.x * intoMPerSec) * KART.barrierKeptShare - outward.x * intoMPerSec * KART.barrierBounceShare;
  const newZ = (velocity.z - outward.z * intoMPerSec) * KART.barrierKeptShare - outward.z * intoMPerSec * KART.barrierBounceShare;
  setVelocity(kart, newX, newZ);
  kart.drift = null;
  kart.place = placeOn(kart.x, kart.z, kart.place.index);
  if (intoMPerSec > 2) kart.events.push("barrier");
  kart.lastHitMPerSec = intoMPerSec;
}

/** Karts that touch push apart and trade some of their speed, the lighter touch the more they're side by side. */
export function bumpKarts(karts) {
  for (let firstIndex = 0; firstIndex < karts.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < karts.length; secondIndex += 1) {
      const firstKart = karts[firstIndex];
      const secondKart = karts[secondIndex];
      const gapX = secondKart.x - firstKart.x;
      const gapZ = secondKart.z - firstKart.z;
      const distanceM = Math.hypot(gapX, gapZ);
      const touchM = KART.radiusM * 2;
      if (distanceM >= touchM || distanceM < 1e-6) continue;
      const normal = { x: gapX / distanceM, z: gapZ / distanceM };
      const overM = (touchM - distanceM) / 2;
      firstKart.x -= normal.x * overM;
      firstKart.z -= normal.z * overM;
      secondKart.x += normal.x * overM;
      secondKart.z += normal.z * overM;
      const firstVelocity = velocityOf(firstKart);
      const secondVelocity = velocityOf(secondKart);
      const closingMPerSec = (firstVelocity.x - secondVelocity.x) * normal.x + (firstVelocity.z - secondVelocity.z) * normal.z;
      if (closingMPerSec <= 0) continue;
      const kickMPerSec = closingMPerSec * 0.6;
      setVelocity(firstKart, firstVelocity.x - normal.x * kickMPerSec, firstVelocity.z - normal.z * kickMPerSec);
      setVelocity(secondKart, secondVelocity.x + normal.x * kickMPerSec, secondVelocity.z + normal.z * kickMPerSec);
      if (closingMPerSec > 1.5) {
        firstKart.events.push("bump");
        secondKart.events.push("bump");
      }
    }
  }
}
