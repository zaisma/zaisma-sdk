// The rivals: each drives its physics kart as a person would, looking down the road to a point ahead, lifting for the
// corners it sees coming, and drifting through the tight ones for the boost. Each has its own line across the road and
// its own pace, set by the race's level, so the pack spreads out and swaps places.
import { KART, chargeOf, speedOf } from "./kart.js";
import { LINE, TRACK, pointAt } from "./track.js";

/** The race's levels: how fast the rivals take the corners, how near flat out, and how cleanly. */
export const RIVAL_LEVELS = {
  easy: { title: "Easy", cornerShare: 0.78, topShare: 0.82, wobbleShare: 0.16, driftEnabled: false },
  club: { title: "Club", cornerShare: 1.0, topShare: 0.94, wobbleShare: 0.08, driftEnabled: true },
  pro: { title: "Pro", cornerShare: 1.22, topShare: 1.0, wobbleShare: 0.03, driftEnabled: true },
};

/** How sideways a kart can be pushed in a corner before it slides, metres a second each second. */
const CORNER_GRIP_M_PER_SEC_PER_SEC = 22;
/** How far ahead a rival looks to steer, metres, at a standstill and for each metre a second. */
const LOOK_AHEAD_M = 4.5;
const LOOK_AHEAD_M_PER_M_PER_SEC = 0.45;
/** How far down the road it reads the corners coming, metres. */
const CORNER_READ_M = 48;
/** A rival this far behind the player, metres, drives this much harder at most. */
const CATCH_UP_FROM_M = 60;
const MOST_CATCH_UP_SHARE_NUMBER = 0.06;

/** How sharp the line turns at this distance round, radians a metre. */
function bendAt(distanceM) {
  const before = pointAt(distanceM - 3);
  const after = pointAt(distanceM + 3);
  const turnRad = Math.atan2(before.tangentX * after.tangentZ - before.tangentZ * after.tangentX, before.tangentX * after.tangentX + before.tangentZ * after.tangentZ);
  return turnRad / 6;
}

/** The bends round the whole loop, every metre, worked out once. */
const BENDS = Array.from({ length: Math.ceil(LINE.lengthM) }, (_, metreIndex) => bendAt(metreIndex));
const bendNear = (distanceM) => BENDS[((Math.floor(distanceM) % BENDS.length) + BENDS.length) % BENDS.length];

/**
 * A rival's driver for one kart: drive(kart, context) answers { steerShare, gasShare, isBraking, isDriftHeld }.
 * lane is where across the road it likes to run (-1 left kerb to 1 right kerb), and seed makes its wobble its own.
 */
export function createRivalDriver({ level, lane, seed }) {
  const setting = RIVAL_LEVELS[level] ?? RIVAL_LEVELS.club;
  let clockSec = seed * 7.3;
  let laneShare = lane;
  return {
    drive(kart, { stepSec, playerDistanceM = null, ownDistanceM = 0, isRacing = true }) {
      clockSec += stepSec;
      if (!isRacing) return { steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false };
      const speedMPerSec = speedOf(kart);
      const behindM = playerDistanceM === null ? 0 : playerDistanceM - ownDistanceM;
      const catchUpShareNumber = Math.max(0, Math.min(1, (behindM - CATCH_UP_FROM_M) / 120)) * MOST_CATCH_UP_SHARE_NUMBER;
      const distanceM = kart.place.distanceM;
      let bendSumRadPerM = 0;
      for (let aheadM = 6; aheadM <= 30; aheadM += 6) bendSumRadPerM += bendNear(distanceM + aheadM);
      const insideShareNumber = Math.max(-1, Math.min(1, bendSumRadPerM * 18));
      const wobbleShareNumber = Math.sin(clockSec * 0.7) * setting.wobbleShare + Math.sin(clockSec * 1.9 + seed) * setting.wobbleShare * 0.5;
      const wantedLaneShareNumber = Math.max(-0.78, Math.min(0.78, lane * 0.5 + insideShareNumber * 0.6 + wobbleShareNumber));
      laneShare += (wantedLaneShareNumber - laneShare) * Math.min(1, stepSec * 1.5);
      const lookM = LOOK_AHEAD_M + speedMPerSec * LOOK_AHEAD_M_PER_M_PER_SEC;
      const target = pointAt(distanceM + lookM);
      const halfWidthM = TRACK.widthM / 2 - 1.4;
      const targetX = target.x - target.tangentZ * laneShare * halfWidthM;
      const targetZ = target.z + target.tangentX * laneShare * halfWidthM;
      const aheadX = Math.sin(kart.headingRad);
      const aheadZ = Math.cos(kart.headingRad);
      const toX = targetX - kart.x;
      const toZ = targetZ - kart.z;
      const crossY = aheadZ * toX - aheadX * toZ;
      const angleRad = Math.atan2(-crossY, aheadX * toX + aheadZ * toZ);
      let steerShareNumber = Math.max(-1, Math.min(1, angleRad * 2.4));
      let safeMPerSec = KART.topMPerSec * (setting.topShare + catchUpShareNumber);
      for (let aheadM = 4; aheadM <= CORNER_READ_M; aheadM += 4) {
        const radPerM = Math.abs(bendNear(distanceM + aheadM));
        if (radPerM < 1e-4) continue;
        const cornerMPerSec = Math.sqrt((CORNER_GRIP_M_PER_SEC_PER_SEC * (setting.cornerShare + catchUpShareNumber)) / radPerM);
        const reachableMPerSec = Math.sqrt(cornerMPerSec ** 2 + 2 * KART.brakeMPerSecPerSec * 0.5 * aheadM);
        safeMPerSec = Math.min(safeMPerSec, reachableMPerSec);
      }
      const isBraking = speedMPerSec > safeMPerSec + 2.5;
      const gasShareNumber = speedMPerSec > safeMPerSec ? 0 : Math.min(1, setting.topShare + catchUpShareNumber + 0.08);
      const tightAheadRadPerM = Math.abs(bendNear(distanceM + 8)) + Math.abs(bendNear(distanceM + 16));
      let isDriftHeld = false;
      if (setting.driftEnabled && !kart.isAirborne) {
        if (kart.drift) isDriftHeld = tightAheadRadPerM > 0.03 && chargeOf(kart) < 2;
        else isDriftHeld = tightAheadRadPerM > 0.05 && speedMPerSec > KART.driftFromMPerSec + 3 && Math.abs(steerShareNumber) > 0.35;
      }
      if (kart.drift) steerShareNumber = Math.max(-1, Math.min(1, (steerShareNumber - kart.drift.side * 0.3) * 1.5));
      return { steerShare: steerShareNumber, gasShare: gasShareNumber, isBraking, isDriftHeld };
    },
  };
}
