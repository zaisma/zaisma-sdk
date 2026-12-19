// A player's swing, read from how they move what they hold, and the help that carries it to the ball. The player gives
// three things: when (the swing's fastest moment), how hard (how sharp it was, never how far it went, so a flick of a
// bent arm in a small room is as good as a full one) and which way (where it went and where the face looked). The
// rally does the reaching: it strikes the ball at its own place, and the paddle is drawn carried there (carriedPose).
//
// Everything here is in the player's own frame, as they face the screen: x to their right, y up, z toward them. It's
// the same file in the pickleball and tennis starters (npm run template:server-copies writes tennis's from
// pickleball's), and their game servers run it too, so it never touches a browser.

/** What's held reaches this far past the hand, metres, for how fast its tip moves: a turn of the wrist counts as it looks. */
const TIP_LEVER_M = 0.6;
/** How quickly the movement is followed, a second: the tremble between two readings goes, a swing is kept. */
const MOVEMENT_FOLLOW_PER_SEC = 50;
/** A hand the camera sees is followed more slowly: its pictures come less often, and tremble more. */
const HAND_FOLLOW_PER_SEC = 22;
/** A movement that goes less far than this, metres at the tip, is a tremble and no swing. */
const SHORTEST_SWING_M = 0.12;
/** A hand moves no faster than this, metres a second: a faster step is the camera finding it somewhere else. */
const FASTEST_HAND_M_PER_SEC = 8;
/** What's held turns no faster than this, metres a second at its tip: a faster step is a hold put somewhere else, like a key's swing starting. */
const FASTEST_TIP_M_PER_SEC = 32;
/** A movement this fast, metres a second at the tip, is a swing; it's over below this share of its own fastest. */
const SWING_STARTS_M_PER_SEC = 1.3;
const SWING_OVER_SHARE_NUMBER = 0.35;
/** A swing this fast at the tip is as hard as any: a sharp flick, well short of what an arm can do. */
const FULL_SWING_M_PER_SEC = 8.5;
/** Turned back on itself by more than this (the cosine), the movement is a new one: the draw back is over, the swing begins. */
const TURNED_BACK_COSINE_NUMBER = -0.1;
/** A swing not faster for this long has had its fastest moment, seconds. */
const PEAK_SETTLED_SEC = 0.025;
/** A movement that looks like a draw back counts as the swing only once it's been over this long with none after it, seconds. */
const DRAW_BACK_WAIT_SEC = 0.12;
/** Serving, the player draws back when they like, and may hold it there: it waits longer. */
const SERVE_DRAW_BACK_WAIT_SEC = 0.4;
const KEPT_SWING_COUNT = 8;

/** A swing within this of the ball's moment, seconds, is clean; then it weakens, until past these it misses. */
const CLEAN_WITHIN_SEC = 0.055;
/** How steeply a shot weakens past clean: above 1, a little off already tells. */
const WEAKENING_NUMBER = 1.5;
export const EARLIEST_SWING_SEC = 0.3;
export const LATEST_SWING_SEC = 0.32;
/** A swing timed by eye comes this much after the moment it's for, seconds: the picture and the phone each take a little. */
const EYE_DELAY_SEC = 0.03;
/** A gentle swing (strengthOf) before the ball's moment may be a wobble: it waits to see whether a real one follows. */
const GENTLE_STRENGTH_NUMBER = 0.15;
/** What's held is drawn toward the ball this much as it nears, over this long before, seconds; and all the way on a swing. */
const NEARING_SHARE_NUMBER = 0.35;
const NEARING_SEC = 0.35;
const CARRY_IN_PER_SEC = 14;
const CARRY_OUT_PER_SEC = 4.5;
/** It stays on the way the ball left for this long after a hit, seconds, so the hit is seen. */
const HIT_SHOWN_SEC = 0.07;

const plus = (first, second) => ({ x: first.x + second.x, y: first.y + second.y, z: first.z + second.z });
const minus = (first, second) => ({ x: first.x - second.x, y: first.y - second.y, z: first.z - second.z });
const times = (vector, scale) => ({ x: vector.x * scale, y: vector.y * scale, z: vector.z * scale });
const dot = (first, second) => first.x * second.x + first.y * second.y + first.z * second.z;
const lengthOf = (vector) => Math.hypot(vector.x, vector.y, vector.z);
const mix = (from, to, share) => plus(from, times(minus(to, from), share));
const unit = (vector, fallback) => {
  const lengthNumber = lengthOf(vector);
  return lengthNumber > 1e-6 ? times(vector, 1 / lengthNumber) : { ...fallback };
};
const clamp = (number, lowest, highest) => Math.max(lowest, Math.min(highest, number));

/**
 * Reads one player's swings. read({ way, face, handM, isPlaced, deltaSec, nowSec }) once a frame: the way what they hold
 * points, the way its face looks, and where a tracked hand is from its shoulder (metres, or null without a camera).
 * isPlaced: it was put there afresh, as by a finger landing on the screen, so getting there was no swing.
 * strikeFor({ nowSec, fromSec, readySec, acrossSignNumber, isOverhead }) answers the swing to strike with, or null: of those
 * whose fastest moment came since fromSec, the hardest and best timed for readySec, the ball's moment (null for a serve,
 * whose moment is the player's own). acrossSignNumber is the way across a swing at this ball goes (-1 to the left, 1 to the
 * right, 0 either), which tells it from the draw back before it; isOverhead, for a serve over the head, takes a rise
 * for the arm going up. use(swing) after a strike, so one swing never strikes twice.
 */
export function createSwingReader() {
  let previousWay = null;
  let previousHandM = null;
  let turnVelocity = { x: 0, y: 0, z: 0 };
  let handVelocity = { x: 0, y: 0, z: 0 };
  let swings = [];
  let current = null;

  const directionOf = (swing) => unit(swing.travelM, { x: 0, y: 0, z: -1 });

  /** Whether a swing goes at the ball, or could as well be the draw back before one. */
  function isAtBall(swing, acrossSignNumber, isOverhead) {
    const direction = directionOf(swing);
    if (isOverhead) return -direction.z > 0.25 && direction.y < 0.5;
    return -direction.z > 0.25 || direction.x * acrossSignNumber > 0.5 || (direction.y > 0.55 && direction.z < 0.3);
  }

  return {
    read({ way, face, handM, isPlaced = false, deltaSec, nowSec }) {
      if (!(deltaSec > 0)) return;
      if (previousWay && !isPlaced) {
        const tipMoved = times(minus(way, previousWay), TIP_LEVER_M / deltaSec);
        if (lengthOf(tipMoved) < FASTEST_TIP_M_PER_SEC) turnVelocity = mix(turnVelocity, tipMoved, 1 - Math.exp(-deltaSec * MOVEMENT_FOLLOW_PER_SEC));
        const handMoved = handM && previousHandM ? times(minus(handM, previousHandM), 1 / deltaSec) : { x: 0, y: 0, z: 0 };
        if (lengthOf(handMoved) < FASTEST_HAND_M_PER_SEC) handVelocity = mix(handVelocity, handMoved, 1 - Math.exp(-deltaSec * HAND_FOLLOW_PER_SEC));
      }
      previousWay = { ...way };
      previousHandM = handM ? { ...handM } : null;
      const velocity = plus(turnVelocity, handVelocity);
      const speedMPerSec = lengthOf(velocity);
      if (current) {
        const isTurnedBack = dot(unit(velocity, current.travelM), directionOf(current)) < TURNED_BACK_COSINE_NUMBER;
        if (isTurnedBack || speedMPerSec < Math.max(current.peakSpeedMPerSec * SWING_OVER_SHARE_NUMBER, SWING_STARTS_M_PER_SEC * 0.6)) {
          current.isOver = true;
          current.overAtSec = nowSec;
          current = null;
        }
      }
      if (!current && speedMPerSec > SWING_STARTS_M_PER_SEC) {
        current = { startedAtSec: nowSec, peakAtSec: nowSec, peakSpeedMPerSec: 0, travelM: { x: 0, y: 0, z: 0 }, way, face, isOver: false, overAtSec: null, isUsed: false };
        swings = [...swings, current].slice(-KEPT_SWING_COUNT);
      }
      if (!current) return;
      current.travelM = plus(current.travelM, times(velocity, deltaSec));
      if (speedMPerSec > current.peakSpeedMPerSec) {
        current.peakSpeedMPerSec = speedMPerSec;
        current.peakAtSec = nowSec;
        current.way = { ...way };
        current.face = { ...face };
      }
    },
    strikeFor({ nowSec, fromSec, readySec = null, acrossSignNumber = 0, isOverhead = false }) {
      let best = null;
      let bestNumber = 0;
      for (const swing of swings) {
        if (swing.isUsed || swing.peakAtSec < fromSec || lengthOf(swing.travelM) < SHORTEST_SWING_M) continue;
        if (!isAtBall(swing, acrossSignNumber, isOverhead)) {
          const isWaitedOut = swing.isOver && nowSec - swing.overAtSec >= (readySec === null ? SERVE_DRAW_BACK_WAIT_SEC : DRAW_BACK_WAIT_SEC);
          if (!isWaitedOut || (readySec !== null && nowSec < readySec + DRAW_BACK_WAIT_SEC)) continue;
        }
        const cleanNumber = readySec === null ? 1 : timingOf(swing, readySec).cleanShareNumber;
        const worthNumber = swing.peakSpeedMPerSec * (0.3 + cleanNumber);
        if (worthNumber > bestNumber) {
          best = swing;
          bestNumber = worthNumber;
        }
      }
      return best;
    },
    /** Whether a swing has had its fastest moment, and can be judged: when it came and how hard it was. */
    isPeaked: (swing, nowSec) => swing.isOver || nowSec - swing.peakAtSec >= PEAK_SETTLED_SEC,
    /** When the latest swing since fromSec was at its fastest, or null with none: for saying how a miss was missed. */
    lastPeakSec(fromSec) {
      const last = swings.findLast((swing) => swing.peakAtSec >= fromSec && lengthOf(swing.travelM) >= SHORTEST_SWING_M);
      return last ? last.peakAtSec : null;
    },
    use() {
      for (const swing of swings) swing.isUsed = true;
    },
  };
}

/** How hard a swing was: from 0, the gentlest that counts, to 1. */
export const strengthOf = (swing) => clamp((swing.peakSpeedMPerSec - SWING_STARTS_M_PER_SEC) / (FULL_SWING_M_PER_SEC - SWING_STARTS_M_PER_SEC), 0, 1);

/**
 * How well a swing was timed for a ball whose moment is readySec: { offSec (below 0 early), cleanShareNumber (1 clean, down to
 * 0 at the edge of a miss), timingKind "clean", "early" or "late" }.
 */
export function timingOf(swing, readySec) {
  const offSec = swing.peakAtSec - readySec - EYE_DELAY_SEC;
  const edgeSec = offSec < 0 ? EARLIEST_SWING_SEC : LATEST_SWING_SEC;
  const cleanShareNumber = clamp(1 - (Math.abs(offSec) - CLEAN_WITHIN_SEC) / (edgeSec - CLEAN_WITHIN_SEC), 0, 1) ** WEAKENING_NUMBER;
  return { offSec, cleanShareNumber, timingKind: cleanShareNumber === 1 ? "clean" : offSec < 0 ? "early" : "late" };
}

/**
 * Which way a swing sends the ball across: -1 hard left to 1 hard right, 0 straight. Where the face looked at the
 * swing's fastest moment, where the swing went, and its timing: early pulls the ball the way the swing goes, late
 * pushes it the other.
 */
export function aimOf(swing, offSec) {
  const direction = directionOfTravel(swing);
  const { way, face } = swing;
  // The face square to its length, the side of it looking at the net.
  let normal = minus(face, times(way, dot(face, way)));
  if (normal.z > 0) normal = times(normal, -1);
  // A face lying flat looks up, not across: it says nothing about which way.
  const flatNumber = Math.min(1, Math.hypot(normal.x, normal.z));
  const faceRad = Math.atan2(normal.x, -normal.z);
  const pullNumber = clamp(-offSec / CLEAN_WITHIN_SEC, -1, 1) * Math.sign(direction.x) * Math.min(1, Math.abs(direction.x) * 2);
  return clamp(clamp(faceRad / 0.9, -1, 1) * flatNumber * 0.45 + direction.x * 0.3 + pullNumber * 0.25, -1, 1);
}
/** The way a swing went, of length 1. */
export const directionOfTravel = (swing) => unit(swing.travelM, { x: 0, y: 0, z: -1 });

/**
 * A paddle's pose carried share of the way to where it meets the ball at ballM, so what's drawn hitting is what hit.
 * The whole paddle moves, the hand with it; where the arm (armM) can't hold it there it's turned to reach along the arm.
 * outWay is the way the ball leaves, which the face turns toward, or null. All in the court's frame, as pose is.
 */
export function carriedPose(pose, ballM, share, outWay, { armM, gripToFaceM }) {
  if (share <= 0) return pose;
  const fromShoulder = minus(ballM, pose.shoulderM);
  const toBall = unit(fromShoulder, pose.along);
  const handFor = (along) => minus(ballM, times(along, gripToFaceM));
  // Its own way as far as the arm allows; turned toward the ball until the hand is within reach.
  let along = pose.along;
  for (let stepIndex = 1; stepIndex <= 8 && lengthOf(minus(handFor(along), pose.shoulderM)) > armM; stepIndex += 1) along = unit(mix(pose.along, toBall, stepIndex / 8), toBall);
  along = unit(mix(pose.along, along, share), along);
  const centerM = mix(pose.centerM, ballM, share);
  const square = (way) => minus(way, times(along, dot(way, along)));
  const ownNormal = unit(square(pose.normal), { x: 0, y: 1, z: 0 });
  const outNormal = outWay ? unit(square(outWay), ownNormal) : ownNormal;
  const facing = dot(ownNormal, outNormal) < 0 ? times(outNormal, -1) : outNormal;
  return { ...pose, along, centerM, handM: minus(centerM, times(along, gripToFaceM)), normal: unit(mix(ownNormal, facing, share * 0.8), ownNormal) };
}

/**
 * One player's swings put to the balls that come to them: read() as a swing reader's, then, once a frame, strikeAt()
 * answers the strike that's due, if one is, and carry() where what they hold is drawn toward.
 */
export function createStriker() {
  const reader = createSwingReader();
  let carryShareNumber = 0;
  let hit = null;
  let lastAimM = null;

  /** The swings a ball of this moment may be struck with: none before it was sent, or too early to be meant for it. */
  const fromSecOf = ({ readySec, sentAtSec }) => (readySec === null ? sentAtSec + 0.05 : Math.max(sentAtSec, readySec - EARLIEST_SWING_SEC + EYE_DELAY_SEC));

  return {
    read: reader.read,
    /**
     * The strike due now, or null: { swing, strengthNumber, aimNumber, travelWay, offSec, cleanShareNumber, timingKind }. The
     * ball is { readySec, sentAtSec, acrossSignNumber, isOverhead }: the moment it's best struck (null for a serve) and when
     * it was sent. isNear: it's close enough to strike before its moment.
     */
    strikeAt(coming, nowSec, isNear) {
      const swing = reader.strikeFor({ nowSec, fromSec: fromSecOf(coming), ...coming });
      if (!swing || !reader.isPeaked(swing, nowSec)) return null;
      const timing = coming.readySec === null ? { offSec: 0, cleanShareNumber: 1, timingKind: "clean" } : timingOf(swing, coming.readySec);
      if (coming.readySec !== null && timing.offSec > LATEST_SWING_SEC) return null;
      const strengthNumber = strengthOf(swing);
      if (coming.readySec !== null && nowSec < coming.readySec && (!isNear || strengthNumber < GENTLE_STRENGTH_NUMBER)) return null;
      return { swing, strengthNumber, aimNumber: aimOf(swing, timing.offSec), travelWay: directionOfTravel(swing), ...timing };
    },
    /** A strike was made: its swing is spent, and what's held stays at ballM a moment, its face toward outWay. */
    struck(ballM, outWay, nowSec) {
      reader.use();
      hit = { atSec: nowSec, ballM: { ...ballM }, outWay };
      carryShareNumber = 1;
    },
    /** How the swing at a ball missed was missed: "early", "late" or "no_swing". */
    missReasonFor({ readySec, sentAtSec }) {
      const peakSec = reader.lastPeakSec(sentAtSec);
      return peakSec === null ? "no_swing" : peakSec < readySec ? "early" : "late";
    },
    /**
     * Where what's held is drawn to: { ballM, share, outWay } or null. The ball coming is { readySec, sentAtSec, … } and
     * meetM where it'll be met, its own place once it's there; both null with none.
     */
    carry(coming, meetM, nowSec, deltaSec) {
      if (hit && nowSec - hit.atSec <= HIT_SHOWN_SEC) return { ballM: hit.ballM, share: 1, outWay: hit.outWay };
      let wantShareNumber = 0;
      if (coming && meetM) {
        hit = null;
        const swing = reader.strikeFor({ nowSec, fromSec: fromSecOf(coming), ...coming });
        const leftSec = coming.readySec === null ? 0 : Math.max(0, coming.readySec - nowSec);
        wantShareNumber = NEARING_SHARE_NUMBER * Math.max(0, 1 - leftSec / NEARING_SEC);
        if (swing && leftSec < 0.12) wantShareNumber = 1;
        lastAimM = { ...meetM };
      }
      const ratePerSec = wantShareNumber > carryShareNumber ? CARRY_IN_PER_SEC : CARRY_OUT_PER_SEC;
      carryShareNumber += clamp(wantShareNumber - carryShareNumber, -ratePerSec * deltaSec, ratePerSec * deltaSec);
      const ballM = hit?.ballM ?? lastAimM;
      if (carryShareNumber <= 0 || !ballM) {
        hit = null;
        return null;
      }
      const easedShareNumber = carryShareNumber * carryShareNumber * (3 - 2 * carryShareNumber);
      return { ballM, share: easedShareNumber, outWay: hit?.outWay ?? null };
    },
    /** Between points: nothing's coming and nothing's carried. */
    rest() {
      reader.use();
      carryShareNumber = 0;
      hit = null;
    },
  };
}
