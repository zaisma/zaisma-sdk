// The court and the ball, as numbers: a regulation singles court, and a ball that flies through the air with drag and
// spin, clips the net, and bounces off the hard court. No picture reaches here and no player: the rally (rally.js)
// asks it where a ball will go and to hit one somewhere, and the look (look/) draws whatever it answers.
//
// Coordinates, in metres: the net across x at z 0, the near side toward +z (the first player's baseline at
// z +11.885), the far side toward -z, y up.

export const COURT = {
  halfLengthM: 11.885,
  /** Singles lines; the doubles alleys are drawn but out. */
  halfWidthM: 4.115,
  doublesHalfWidthM: 5.485,
  /** The service line, from the net. */
  serviceLineM: 6.4,
  netMiddleHeightM: 0.914,
  netPostHeightM: 1.07,
  netPostXM: 6.4,
};

export const BALL = { radiusM: 0.033 };

/** The air: drag on a tennis ball, per metre (half of air's density times drag times its face, over its mass). */
const DRAG_PER_M = 0.0185;
const GRAVITY_M_PER_SEC_PER_SEC = 9.81;
/** Full topspin pulls the ball down this much for each metre a second it flies, per second; slice holds it up. */
const SPIN_PULL_PER_SEC = 0.17;
/** The court's bounce: how much of the fall comes back up, and of the speed along the court, by spin. */
/** Slower than this onto the court is a ball at rest settling, not a bounce. */
const RESTING_FALL_M_PER_SEC = 0.3;
const BOUNCE_UP_SHARE_NUMBER = 0.74;
const BOUNCE_ALONG_SHARE = { flat: 0.8, top: 0.9, slice: 0.68 };
/** A ball steps through the air this often, seconds; small enough that it never steps through the net's tape. */
const STEP_SEC = 1 / 240;

/** The net's height at x: higher toward the posts, as its cord sags in the middle. */
export function netHeightAt(xM) {
  const sagShareNumber = Math.min(1, Math.abs(xM) / COURT.netPostXM);
  return COURT.netMiddleHeightM + (COURT.netPostHeightM - COURT.netMiddleHeightM) * sagShareNumber * sagShareNumber;
}

/** Whether a bounce at x, z is in the singles court on the given side (0 near, 1 far), the lines counting in. */
export function isInCourt(xM, zM, side) {
  const isOnSide = side === 0 ? zM >= -BALL.radiusM : zM <= BALL.radiusM;
  return isOnSide && Math.abs(xM) <= COURT.halfWidthM + BALL.radiusM && Math.abs(zM) <= COURT.halfLengthM + BALL.radiusM;
}

/**
 * Whether a serve's bounce is in the service box it must reach: on side (0 near, 1 far), served from courtSide
 * ("deuce" or "ad") of the other side. Serving from the deuce court (the server's right) it goes across, to the
 * receiver's deuce court, which is the receiver's right too.
 */
export function isInServiceBox(xM, zM, side, courtSide) {
  const depthM = Math.abs(zM);
  const isOnSide = side === 0 ? zM >= -BALL.radiusM : zM <= BALL.radiusM;
  if (!isOnSide || depthM > COURT.serviceLineM + BALL.radiusM || Math.abs(xM) > COURT.halfWidthM + BALL.radiusM) return false;
  // The receiver's right: for the near side, facing -z, it's +x; for the far side, facing +z, it's -x.
  const rightSignNumber = side === 0 ? 1 : -1;
  const wantSignNumber = courtSide === "deuce" ? rightSignNumber : -rightSignNumber;
  return xM * wantSignNumber >= -BALL.radiusM;
}

/** A ball in flight: { positionM, velocityMPerSec, spinPct } where spinPct is -100 (slice) to 100 (topspin). */
export function createBall(positionM, velocityMPerSec, spinPct = 0) {
  return { positionM: { ...positionM }, velocityMPerSec: { ...velocityMPerSec }, spinPct, bounceCount: 0, hasHitNet: false };
}

/**
 * Moves ball by deltaSec. Answers what happened on the way, in order: { kind: "bounce", positionM } or
 * { kind: "net", positionM }.
 */
export function stepBall(ball, deltaSec) {
  const happened = [];
  let leftSec = deltaSec;
  while (leftSec > 1e-6) {
    const stepSec = Math.min(STEP_SEC, leftSec);
    leftSec -= stepSec;
    const { positionM: place, velocityMPerSec: velocity } = ball;
    const speedMPerSec = Math.hypot(velocity.x, velocity.y, velocity.z);
    const alongSpeedMPerSec = Math.hypot(velocity.x, velocity.z);
    velocity.x -= DRAG_PER_M * speedMPerSec * velocity.x * stepSec;
    velocity.z -= DRAG_PER_M * speedMPerSec * velocity.z * stepSec;
    velocity.y -= (GRAVITY_M_PER_SEC_PER_SEC + DRAG_PER_M * speedMPerSec * velocity.y + SPIN_PULL_PER_SEC * (ball.spinPct / 100) * alongSpeedMPerSec) * stepSec;
    const previousZ = place.z;
    place.x += velocity.x * stepSec;
    place.y += velocity.y * stepSec;
    place.z += velocity.z * stepSec;
    // The net: crossing z 0 below its tape stops the ball dead against it.
    if (!ball.hasHitNet && Math.sign(previousZ) !== Math.sign(place.z) && Math.abs(place.x) < COURT.netPostXM && place.y < netHeightAt(place.x) + BALL.radiusM * 0.5) {
      const isClip = place.y > netHeightAt(place.x) - BALL.radiusM * 1.5;
      ball.hasHitNet = true;
      if (isClip) {
        // A clip off the tape: it carries on over, slowed and popped up, as a net cord does.
        velocity.x *= 0.55;
        velocity.z *= 0.35;
        velocity.y = Math.abs(velocity.y) * 0.4 + 1.2;
        happened.push({ kind: "net", positionM: { ...place }, isClip: true });
      } else {
        place.z = previousZ;
        velocity.z *= -0.12;
        velocity.x *= 0.3;
        velocity.y = Math.min(velocity.y, 0) * 0.5;
        happened.push({ kind: "net", positionM: { ...place }, isClip: false });
      }
    }
    // A ball already resting on the court only rolls: gravity's pull over one step isn't a bounce, so it makes no sound
    // and doesn't count as one.
    if (place.y < BALL.radiusM && velocity.y < 0 && velocity.y > -RESTING_FALL_M_PER_SEC) {
      place.y = BALL.radiusM;
      velocity.y = 0;
    }
    if (place.y < BALL.radiusM && velocity.y < 0) {
      place.y = BALL.radiusM;
      velocity.y = -velocity.y * BOUNCE_UP_SHARE_NUMBER;
      const alongShareNumber = ball.spinPct > 20 ? BOUNCE_ALONG_SHARE.top : ball.spinPct < -20 ? BOUNCE_ALONG_SHARE.slice : BOUNCE_ALONG_SHARE.flat;
      velocity.x *= alongShareNumber;
      velocity.z *= alongShareNumber;
      ball.spinPct *= 0.5;
      ball.bounceCount += 1;
      // A ball barely rising any more just rolls.
      if (velocity.y < 0.4) velocity.y = 0;
      happened.push({ kind: "bounce", positionM: { ...place } });
    }
  }
  return happened;
}

/**
 * Where ball will be, sampled every sampleSec until it bounces twice or durationSec runs out, without moving it:
 * [{ sec, positionM, velocityMPerSec, bounceCount }].
 */
export function predictBall(ball, { sampleSec = 1 / 60, durationSec = 4 } = {}) {
  const copy = { ...ball, positionM: { ...ball.positionM }, velocityMPerSec: { ...ball.velocityMPerSec } };
  const samples = [];
  for (let sec = 0; sec <= durationSec && copy.bounceCount < 2; sec += sampleSec) {
    samples.push({ sec, positionM: { ...copy.positionM }, velocityMPerSec: { ...copy.velocityMPerSec }, bounceCount: copy.bounceCount, hasHitNet: copy.hasHitNet });
    stepBall(copy, sampleSec);
  }
  return samples;
}

/** Where a ball would bounce first, and when: { positionM, sec } or null if it never comes down in durationSec. */
function firstBounceOf(fromM, velocityMPerSec, spinPct) {
  const ball = createBall(fromM, velocityMPerSec, spinPct);
  for (let sec = 0; sec < 5; sec += 1 / 120) {
    const happened = stepBall(ball, 1 / 120);
    const bounce = happened.find((each) => each.kind === "bounce");
    if (bounce) return { positionM: bounce.positionM, sec, hasHitNet: ball.hasHitNet };
  }
  return null;
}

/**
 * The velocity that sends a ball from fromM to bounce at toM (x, z) with the given pace along the ground, metres a
 * second, and spin, clearing the net by at least clearanceM: the lift is found by halving, with the real flight. If
 * the pace is too much to come down there over the net, it keeps the pace and clears the net, so the ball lands long:
 * a ball hit too hard goes out, as it does. Answers { velocityMPerSec, landsAtM }.
 */
export function aimShot(fromM, toM, paceMPerSec, spinPct, clearanceM = 0.25) {
  const alongX = toM.x - fromM.x;
  const alongZ = toM.z - fromM.z;
  const distanceM = Math.hypot(alongX, alongZ);
  const wayX = alongX / distanceM;
  const wayZ = alongZ / distanceM;
  const velocityFor = (liftMPerSec) => ({ x: wayX * paceMPerSec, y: liftMPerSec, z: wayZ * paceMPerSec });
  const reachOf = (liftMPerSec) => {
    const bounce = firstBounceOf(fromM, velocityFor(liftMPerSec), spinPct);
    if (!bounce) return { reachM: Infinity, bounce };
    return { reachM: (bounce.positionM.x - fromM.x) * wayX + (bounce.positionM.z - fromM.z) * wayZ, bounce };
  };
  let lowLiftMPerSec = -8;
  let highLiftMPerSec = 16;
  for (let roundIndex = 0; roundIndex < 22; roundIndex += 1) {
    const middleLiftMPerSec = (lowLiftMPerSec + highLiftMPerSec) / 2;
    if (reachOf(middleLiftMPerSec).reachM < distanceM) lowLiftMPerSec = middleLiftMPerSec;
    else highLiftMPerSec = middleLiftMPerSec;
  }
  let liftMPerSec = (lowLiftMPerSec + highLiftMPerSec) / 2;
  // Over the net with room to spare: lift it until it clears, wherever that lands.
  const crossesNet = Math.sign(fromM.z) !== Math.sign(toM.z);
  if (crossesNet) {
    for (let roundIndex = 0; roundIndex < 40 && !clearsNet(fromM, velocityFor(liftMPerSec), spinPct, clearanceM); roundIndex += 1) liftMPerSec += 0.25;
  }
  const landing = firstBounceOf(fromM, velocityFor(liftMPerSec), spinPct);
  return { velocityMPerSec: velocityFor(liftMPerSec), landsAtM: landing?.positionM ?? null };
}

/** Whether a ball from fromM with this velocity passes over the net with clearanceM to spare. */
function clearsNet(fromM, velocityMPerSec, spinPct, clearanceM) {
  const ball = createBall(fromM, velocityMPerSec, spinPct);
  ball.hasHitNet = true; // Only watching: the net shouldn't stop it here.
  for (let sec = 0; sec < 4; sec += 1 / 240) {
    const previousZ = ball.positionM.z;
    stepBall(ball, 1 / 240);
    if (Math.sign(previousZ) !== Math.sign(ball.positionM.z)) return ball.positionM.y >= netHeightAt(ball.positionM.x) + clearanceM;
    if (ball.bounceCount > 0) return false;
  }
  return false;
}
