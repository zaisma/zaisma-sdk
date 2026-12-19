// The court and the ball, as numbers: a regulation pickleball court, and a ball that flies through the air with drag
// and spin, stops in the net or clips over it, and bounces off the court. No picture reaches here and no player: the
// rally (rally.js) steps the ball, and the look (look/) draws whatever it answers.
//
// Coordinates, in metres: the net across x at z 0, the near side toward +z (the first player's baseline at z +6.706),
// the far side toward -z, y up.

export const COURT = {
  halfLengthM: 6.706,
  halfWidthM: 3.048,
  /** The non-volley zone, the kitchen: this far from the net on each side. */
  kitchenM: 2.134,
  netMiddleHeightM: 0.864,
  netPostHeightM: 0.914,
  netPostXM: 3.353,
};

/** The ball, drawn and struck at this size: a little over a real one's, so it reads on any screen. */
export const BALL = { radiusM: 0.045 };

/** The air: a holed plastic ball slows quickly, per metre of its flight (half of air's density times drag times its face, over its mass). */
const DRAG_PER_M = 0.033;
const GRAVITY_M_PER_SEC_PER_SEC = 9.81;
/** Full topspin pulls the ball down this much for each metre a second it flies, per second; backspin holds it up. */
const SPIN_PULL_PER_SEC = 0.08;
/** The court's bounce: how much of the fall comes back up, and of the speed along the court, by spin. */
/** Slower than this onto the court is a ball at rest settling, not a bounce. */
const RESTING_FALL_M_PER_SEC = 0.3;
const BOUNCE_UP_SHARE_NUMBER = 0.62;
const BOUNCE_ALONG_SHARE = { flat: 0.76, top: 0.84, back: 0.62 };
/** A ball steps through the air this often, seconds; small enough that it never steps through the net's tape. */
const STEP_SEC = 1 / 240;

/** The net's height at x: higher toward the posts, as its cord sags in the middle. */
export function netHeightAt(xM) {
  const shareNumber = Math.min(1, Math.abs(xM) / COURT.netPostXM);
  return COURT.netMiddleHeightM + (COURT.netPostHeightM - COURT.netMiddleHeightM) * shareNumber * shareNumber;
}

/** +1 for the near side, -1 for the far: the near side's right is +x and its baseline at +z. */
export const signOf = (side) => (side === 0 ? 1 : -1);

/** Whether a bounce at x, z is in the court on the given side (0 near, 1 far), the lines counting in. */
export function isInCourt(xM, zM, side) {
  const isOnSide = side === 0 ? zM >= -BALL.radiusM : zM <= BALL.radiusM;
  return isOnSide && Math.abs(xM) <= COURT.halfWidthM + BALL.radiusM && Math.abs(zM) <= COURT.halfLengthM + BALL.radiusM;
}

/** Whether a place on the given side is in its kitchen, the line counting as in it. */
export function isInKitchen(zM, side) {
  return zM * signOf(side) <= COURT.kitchenM + BALL.radiusM;
}

/**
 * Whether a serve's bounce is in the service court it must reach: on side (0 near, 1 far), past the kitchen line
 * (which is short), across from the server's courtSide ("right" or "left"). The server's right court serves to the
 * receiver's right court, which is the receiver's right too.
 */
export function isInServiceCourt(xM, zM, side, courtSide) {
  const signNumber = signOf(side);
  if (!isInCourt(xM, zM, side)) return false;
  if (zM * signNumber <= COURT.kitchenM + BALL.radiusM) return false;
  const wantSignNumber = courtSide === "right" ? signNumber : -signNumber;
  return xM * wantSignNumber >= -BALL.radiusM;
}

/** A ball in flight: { positionM, velocityMPerSec, spinPct } where spinPct is -100 (backspin) to 100 (topspin). */
export function createBall(positionM, velocityMPerSec, spinPct = 0) {
  return { positionM: { ...positionM }, velocityMPerSec: { ...velocityMPerSec }, spinPct, bounceCount: 0, hasHitNet: false, firstBounceUpShare: null };
}

/**
 * Moves ball by deltaSec, in steps short enough to catch the net. Answers what happened on the way, in order:
 * { kind: "bounce", positionM } or { kind: "net", positionM, isClip }.
 */
export function stepBall(ball, deltaSec) {
  const happened = [];
  let leftSec = deltaSec;
  while (leftSec > 1e-7) {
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
    // The net: crossing z 0 below its tape stops the ball against it; brushing the tape pops it over.
    if (!ball.hasHitNet && Math.sign(previousZ) !== Math.sign(place.z) && Math.abs(place.x) < COURT.netPostXM && place.y < netHeightAt(place.x) + BALL.radiusM * 0.5) {
      const isClip = place.y > netHeightAt(place.x) - BALL.radiusM * 1.2;
      ball.hasHitNet = true;
      if (isClip) {
        velocity.x *= 0.6;
        velocity.z *= 0.4;
        velocity.y = Math.abs(velocity.y) * 0.4 + 1;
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
      // A dropped serve's first bounce may be livelier (rally.js); every other is the court's.
      velocity.y = -velocity.y * (ball.bounceCount === 0 && ball.firstBounceUpShare ? ball.firstBounceUpShare : BOUNCE_UP_SHARE_NUMBER);
      const shareNumber = ball.spinPct > 20 ? BOUNCE_ALONG_SHARE.top : ball.spinPct < -20 ? BOUNCE_ALONG_SHARE.back : BOUNCE_ALONG_SHARE.flat;
      velocity.x *= shareNumber;
      velocity.z *= shareNumber;
      ball.spinPct *= 0.4;
      ball.bounceCount += 1;
      // A ball barely rising any more just rolls.
      if (velocity.y < 0.35) velocity.y = 0;
      happened.push({ kind: "bounce", positionM: { ...place } });
    }
  }
  return happened;
}

/**
 * Where ball will be, sampled every sampleSec until it bounces twice or durationSec runs out, without moving it:
 * [{ sec, positionM, velocityMPerSec, bounceCount }].
 */
export function predictBall(ball, { sampleSec = 1 / 120, durationSec = 4 } = {}) {
  const copy = { ...ball, positionM: { ...ball.positionM }, velocityMPerSec: { ...ball.velocityMPerSec } };
  const samples = [];
  for (let sec = 0; sec <= durationSec && copy.bounceCount < 2; sec += sampleSec) {
    samples.push({ sec, positionM: { ...copy.positionM }, velocityMPerSec: { ...copy.velocityMPerSec }, bounceCount: copy.bounceCount, hasHitNet: copy.hasHitNet });
    stepBall(copy, sampleSec);
  }
  return samples;
}

/** Where a ball would bounce first: { positionM, sec } or null if it never comes down in 5 s. */
function firstBounceOf(fromM, velocityMPerSec, spinPct) {
  const ball = createBall(fromM, velocityMPerSec, spinPct);
  for (let sec = 0; sec < 5; sec += 1 / 120) {
    const bounce = stepBall(ball, 1 / 120).find((each) => each.kind === "bounce");
    if (bounce) return { positionM: bounce.positionM, sec };
  }
  return null;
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

/**
 * The velocity that sends a ball from fromM to bounce at toM (x, z) with the given pace along the ground, metres a
 * second, and spin, clearing the net by at least clearanceM: the lift is found by halving, with the real flight. Too
 * much pace to come down there over the net is eased off until it does. The rivals aim with it, and a player's shot
 * is helped over the net with it; a player's own shots are sent by how they swung (rally.js).
 */
export function aimShot(fromM, toM, paceMPerSec, spinPct, clearanceM = 0.2) {
  let pace = paceMPerSec;
  let shot = aimAtPace(fromM, toM, pace, spinPct, clearanceM);
  for (let roundIndex = 0; roundIndex < 10 && shot.isLong; roundIndex += 1) {
    pace *= 0.88;
    shot = aimAtPace(fromM, toM, pace, spinPct, clearanceM);
  }
  return { velocityMPerSec: shot.velocityMPerSec };
}

/** aimShot at one pace: { velocityMPerSec, isLong }, isLong when clearing the net carries it past toM. */
function aimAtPace(fromM, toM, paceMPerSec, spinPct, clearanceM) {
  const alongX = toM.x - fromM.x;
  const alongZ = toM.z - fromM.z;
  const distanceM = Math.hypot(alongX, alongZ);
  const wayX = alongX / distanceM;
  const wayZ = alongZ / distanceM;
  const velocityFor = (liftMPerSec) => ({ x: wayX * paceMPerSec, y: liftMPerSec, z: wayZ * paceMPerSec });
  const reachOf = (liftMPerSec) => {
    const bounce = firstBounceOf(fromM, velocityFor(liftMPerSec), spinPct);
    return bounce ? (bounce.positionM.x - fromM.x) * wayX + (bounce.positionM.z - fromM.z) * wayZ : Infinity;
  };
  let lowLiftMPerSec = -6;
  let highLiftMPerSec = 14;
  for (let roundIndex = 0; roundIndex < 22; roundIndex += 1) {
    const middleLiftMPerSec = (lowLiftMPerSec + highLiftMPerSec) / 2;
    if (reachOf(middleLiftMPerSec) < distanceM) lowLiftMPerSec = middleLiftMPerSec;
    else highLiftMPerSec = middleLiftMPerSec;
  }
  let liftMPerSec = (lowLiftMPerSec + highLiftMPerSec) / 2;
  if (Math.sign(fromM.z) !== Math.sign(toM.z)) {
    for (let roundIndex = 0; roundIndex < 40 && !clearsNet(fromM, velocityFor(liftMPerSec), spinPct, clearanceM); roundIndex += 1) liftMPerSec += 0.2;
  }
  return { velocityMPerSec: velocityFor(liftMPerSec), isLong: reachOf(liftMPerSec) > distanceM + 0.5 };
}
