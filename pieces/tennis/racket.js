// The racket, and the ball meeting it. The phone is the racket's grip: the racket is turned exactly as the phone is
// turned, its head where the phone's top points and its strings facing the way the screen looks. The arm is worked out to hold it there, out in
// front of the body at a natural height, the way a player's arm follows the racket rather than the other way round.
// The ball has to meet the strings to be hit. It then comes off them as a ball comes off a real racket: the head's own
// speed, plus the ball's coming back off the strings, less what they take, with the spin of strings brushing past it. A
// still racket only blocks; a racket moving backward sends the ball backward. Either side of the strings hits.
import { BALL } from "./court.js";

export const RACKET = {
  /** The strings: their length along the racket and their width, metres; well over a real head's, so a swing lands. */
  faceLengthM: 0.58,
  faceWidthM: 0.46,
  /** From the shoulder to the hand, metres: a grown-up's arm, a little bent. */
  armM: 0.58,
  /** From the shoulder to the hand with the arm held straight, metres: a tracked hand's reach is a share of it. */
  straightArmM: 0.66,
  /** From the hand to the strings' middle, metres: the handle, the throat and half the head. */
  gripToFaceM: 0.56,
};

/**
 * How the arm follows the racket up and down: tipped up, the racket's held at the chest; level, at the waist; pointed
 * down, low by the knees. The arm's pitch is this share of the racket's, less this much, within these bounds.
 */
const ARM_PITCH_SHARE_NUMBER = 0.5;
const ARM_PITCH_DROP_RAD = 0.45;
const LOWEST_ARM_PITCH_RAD = -1.3;
const HIGHEST_ARM_PITCH_RAD = 0.4;
/** How far the arm leans forward of where the racket points across: a racket held straight up is still held in front. */
const ARM_FORWARD_LEAN_NUMBER = 0.35;
/**
 * Raised to serve: a racket tipped up past this pitch lifts the arm with it, all the way up to this pitch by this much
 * more, and the arm leans this much more forward, so it never swings round behind the head as the racket drops behind.
 */
const SERVE_RAISE_FROM_PITCH_RAD = 0.6;
const SERVE_RAISE_OVER_RAD = 0.8;
const SERVE_ARM_PITCH_RAD = 1.25;
const SERVE_FORWARD_LEAN_NUMBER = 1.5;

/** How much of the ball's speed into the strings comes back off them. */
const FACE_BOUNCE_SHARE_NUMBER = 0.5;
/** The fastest a ball leaves the strings, metres a second: a pro's serve. */
const FASTEST_LEAVING_M_PER_SEC = 40;
/** How much of the ball's speed along the face is kept through the hit: the rest is the face's grip, and spin. */
const FACE_SLIDE_SHARE_NUMBER = 0.75;
/**
 * How much of the swing's turn away from straight down the court the face keeps when it sends the ball: a player's
 * wrist holds the face squarer than the arm through the hitting zone, so the ball goes where the swing aims it a
 * little early or late, not wherever the arm happened to point.
 */
const FACE_TURN_SHARE_NUMBER = 0.3;
/** How much topspin a face brushing up past the ball gives, per metre a second of brushing. */
const SPIN_PER_M_PER_SEC = 14;
/** The most backspin strings give, as spinPct: a slice's. A ball coming up into still strings floats no further. */
const MOST_BACKSPIN_PCT = -40;
/**
 * The sweet spot: a ball met within this share of the way from the strings' middle to their edge comes off at full
 * pace; further out it loses up to this share of its pace by the frame, the way a mishit dies off a real racket.
 */
const SWEET_SPOT_SHARE_NUMBER = 0.5;
const FRAME_PACE_LOSS_SHARE_NUMBER = 0.3;
/** After a hit, the same racket can't hit again for this long, seconds: the ball is on its way. */
const HIT_COOLDOWN_SEC = 0.25;

const plus = (first, second) => ({ x: first.x + second.x, y: first.y + second.y, z: first.z + second.z });
const minus = (first, second) => ({ x: first.x - second.x, y: first.y - second.y, z: first.z - second.z });
const times = (first, scale) => ({ x: first.x * scale, y: first.y * scale, z: first.z * scale });
const dot = (first, second) => first.x * second.x + first.y * second.y + first.z * second.z;
const cross = (first, second) => ({ x: first.y * second.z - first.z * second.y, y: first.z * second.x - first.x * second.z, z: first.x * second.y - first.y * second.x });
const lengthOf = (point) => Math.hypot(point.x, point.y, point.z);
const unit = (point, fallback = { x: 0, y: 0, z: -1 }) => {
  const lengthNumber = lengthOf(point);
  return lengthNumber > 1e-9 ? times(point, 1 / lengthNumber) : { ...fallback };
};
const mix = (from, to, share) => plus(from, times(minus(to, from), share));
export const vector = { plus, minus, times, dot, cross, lengthOf, unit, mix };

/**
 * Where the face's middle is, from the shoulder, for a racket pointing along: the arm out toward where it points (leaned
 * forward a touch) at a pitch that follows the racket's, then the handle and half the face along the racket. forwardWay
 * is straight down the court, flat; armFlat, the arm's last heading, kept when the racket gives none.
 */
export function reachOf(along, forwardWay, armFlat = forwardWay) {
  const racketPitchRad = Math.asin(Math.max(-1, Math.min(1, along.y)));
  const lowArmPitchRad = Math.max(LOWEST_ARM_PITCH_RAD, Math.min(HIGHEST_ARM_PITCH_RAD, racketPitchRad * ARM_PITCH_SHARE_NUMBER - ARM_PITCH_DROP_RAD));
  const raiseShareNumber = Math.max(0, Math.min(1, (racketPitchRad - SERVE_RAISE_FROM_PITCH_RAD) / SERVE_RAISE_OVER_RAD));
  const armPitchRad = lowArmPitchRad + (SERVE_ARM_PITCH_RAD - lowArmPitchRad) * raiseShareNumber;
  const leanNumber = ARM_FORWARD_LEAN_NUMBER + SERVE_FORWARD_LEAN_NUMBER * raiseShareNumber;
  const flat = { x: along.x + forwardWay.x * leanNumber, y: 0, z: along.z + forwardWay.z * leanNumber };
  const flatLengthNumber = Math.hypot(flat.x, flat.z);
  const heading = flatLengthNumber > 0.15 ? times(flat, 1 / flatLengthNumber) : armFlat;
  const arm = { x: heading.x * Math.cos(armPitchRad), y: Math.sin(armPitchRad), z: heading.z * Math.cos(armPitchRad) };
  const handM = times(arm, RACKET.armM);
  return { handM, centerM: plus(handM, times(along, RACKET.gripToFaceM)), armFlat: heading };
}

/** Where the face's middle is, from the shoulder, for a hand the camera tracks: the hand where it is, the face out along the racket. */
export function reachOfHand(handShare, along) {
  const handM = times(handShare, RACKET.straightArmM);
  return { handM, centerM: plus(handM, times(along, RACKET.gripToFaceM)), armFlat: null };
}

/**
 * A player's racket, as it moves: set(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, deltaSec, handShare) once
 * a frame with where the shoulder is, the way the racket's tip points and the way its face looks (each of length 1), and
 * where a tracked hand is from the shoulder (a share of a straight arm, or null to work it out), all in the court's frame. The rally meets the ball against it with meet(); play.js draws it from pose().
 */
export function createRacket() {
  let before = null;
  let now = null;
  let armFlat = { x: 0, y: 0, z: -1 };
  let cooldownSec = 0;

  /** The racket's pose: the hand and the face's middle, its face, and the way it sends a ball (its face, turned squarer to forwardWay). */
  function poseOf(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, handShare) {
    const reach = handShare ? reachOfHand(handShare, along) : reachOf(along, forwardWay, armFlat);
    if (reach.armFlat) armFlat = reach.armFlat;
    // The face kept square to the racket's length.
    const normal = unit(minus(face, times(along, dot(face, along))), { x: 0, y: 1, z: 0 });
    // The side of the face looking down the court, and the way it sends a ball: that side's heading turned toward forwardWay, its rise kept.
    const forwardNormal = normal.x * forwardWay.x + normal.z * forwardWay.z >= 0 ? normal : times(normal, -1);
    let sendWay = forwardNormal;
    const flatLengthNumber = Math.hypot(forwardNormal.x, forwardNormal.z);
    if (flatLengthNumber > 0.2) {
      const angleRad = Math.atan2(forwardWay.x * forwardNormal.z - forwardWay.z * forwardNormal.x, forwardWay.x * forwardNormal.x + forwardWay.z * forwardNormal.z) * FACE_TURN_SHARE_NUMBER;
      const cosineNumber = Math.cos(angleRad);
      const sineNumber = Math.sin(angleRad);
      sendWay = unit({ x: (forwardWay.x * cosineNumber - forwardWay.z * sineNumber) * flatLengthNumber, y: forwardNormal.y, z: (forwardWay.z * cosineNumber + forwardWay.x * sineNumber) * flatLengthNumber });
    }
    return { shoulderM: { ...shoulderM }, handM: plus(shoulderM, reach.handM), along: { ...along }, normal, sendWay, bodyVelocityMPerSec: { ...bodyVelocityMPerSec }, centerM: plus(shoulderM, reach.centerM), velocityMPerSec: { x: 0, y: 0, z: 0 } };
  }

  /** The pose share of the way from before to now. */
  function poseAt(share) {
    if (!before || share >= 1) return now;
    return { ...now, along: unit(mix(before.along, now.along, share)), normal: unit(mix(before.normal, now.normal, share)), sendWay: unit(mix(before.sendWay, now.sendWay, share)), centerM: mix(before.centerM, now.centerM, share), handM: mix(before.handM, now.handM, share), shoulderM: mix(before.shoulderM, now.shoulderM, share) };
  }

  return {
    /** forwardWay: straight down the court for this player, flat and of length 1. */
    set(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, deltaSec, handShare = null) {
      before = now;
      now = poseOf(shoulderM, unit(along), unit(face, { x: 0, y: 1, z: 0 }), bodyVelocityMPerSec, forwardWay, handShare);
      // How fast the face's middle moves: where it went since the last frame.
      if (before && deltaSec > 0) now.velocityMPerSec = times(minus(now.centerM, before.centerM), 1 / deltaSec);
      cooldownSec = Math.max(0, cooldownSec - deltaSec);
    },
    /** Where the racket is now: { centerM, handM, along, normal, shoulderM, velocityMPerSec }, or null before its first frame. */
    pose: () => now,
    /** How fast the face's middle moves through the air, apart from the body's run, metres a second. */
    speedMPerSec: () => (now ? lengthOf(minus(now.velocityMPerSec, now.bodyVelocityMPerSec)) : 0),
    /**
     * Meets the ball, moved from fromM to ball.positionM over this step, against the face moving from fromShare to
     * toShare of the way through this frame, the strings counted slackM bigger all round. On a hit it turns the ball's velocity and spin as the face sends it, puts
     * the ball just off the face, and answers { faceSpeedMPerSec, contactM, sweetShare } (sweetShare 1 in the sweet
     * spot, down to 0 off the frame); otherwise null.
     */
    meet(ball, fromM, fromShare, toShare, slackM = 0) {
      if (!now || cooldownSec > 0) return null;
      const start = poseAt(fromShare);
      const end = poseAt(toShare);
      const normal = unit(mix(start.normal, end.normal, 0.5));
      const distanceBeforeM = dot(minus(fromM, start.centerM), normal);
      const distanceAfterM = dot(minus(ball.positionM, end.centerM), normal);
      const isCrossing = Math.sign(distanceBeforeM) !== Math.sign(distanceAfterM);
      const isTouching = Math.min(Math.abs(distanceBeforeM), Math.abs(distanceAfterM)) < BALL.radiusM;
      if (!isCrossing && !isTouching) return null;
      // Where they meet: the crossing, or the nearer end when the ball only grazes the face.
      const meetShareNumber = isCrossing ? distanceBeforeM / (distanceBeforeM - distanceAfterM) : Math.abs(distanceBeforeM) < Math.abs(distanceAfterM) ? 0 : 1;
      const meetPose = poseAt(fromShare + (toShare - fromShare) * meetShareNumber);
      const ballAtM = mix(fromM, ball.positionM, meetShareNumber);
      const offset = minus(ballAtM, meetPose.centerM);
      const sideWay = unit(cross(meetPose.normal, meetPose.along), { x: 1, y: 0, z: 0 });
      const isOnFace = Math.abs(dot(offset, meetPose.along)) <= RACKET.faceLengthM / 2 + BALL.radiusM * 0.6 + slackM && Math.abs(dot(offset, sideWay)) <= RACKET.faceWidthM / 2 + BALL.radiusM * 0.6 + slackM;
      if (!isOnFace) return null;
      // How far off the middle it's met, 0 in the middle to 1 at the frame.
      const offShareNumber = Math.min(1, Math.hypot(dot(offset, meetPose.along) / (RACKET.faceLengthM / 2), dot(offset, sideWay) / (RACKET.faceWidthM / 2)));
      const sweetShareNumber = 1 - Math.max(0, offShareNumber - SWEET_SPOT_SHARE_NUMBER) / (1 - SWEET_SPOT_SHARE_NUMBER);
      // The face's own velocity where the ball meets it.
      const faceVelocity = now.velocityMPerSec;
      const relative = minus(ball.velocityMPerSec, faceVelocity);
      const intoFaceMPerSec = dot(relative, normal);
      // Only a ball coming at the face, from the side it's on, is hit.
      const sideSignNumber = Math.sign(distanceBeforeM) || Math.sign(-intoFaceMPerSec) || 1;
      if (intoFaceMPerSec * sideSignNumber >= 0) return null;
      const alongFace = minus(relative, times(normal, intoFaceMPerSec));
      const after = plus(times(alongFace, FACE_SLIDE_SHARE_NUMBER), times(normal, -intoFaceMPerSec * FACE_BOUNCE_SHARE_NUMBER));
      // The face brushing up past the ball spins it forward; brushing down spins it back.
      const brushUpMPerSec = -alongFace.y;
      ball.spinPct = Math.max(MOST_BACKSPIN_PCT, Math.min(100, brushUpMPerSec * SPIN_PER_M_PER_SEC));
      // It leaves as the wrist holds the face: its heading turned by however much squarer the face sends it.
      let leaving = plus(faceVelocity, after);
      const outNormal = times(normal, -Math.sign(intoFaceMPerSec));
      const outSend = dot(meetPose.sendWay, outNormal) > 0 ? meetPose.sendWay : times(meetPose.sendWay, -1);
      const turnRad = Math.atan2(outSend.x, outSend.z) - Math.atan2(outNormal.x, outNormal.z);
      if (Math.hypot(outNormal.x, outNormal.z) > 0.2 && Math.abs(Math.atan2(Math.sin(turnRad), Math.cos(turnRad))) < 1.2) {
        const cosineNumber = Math.cos(turnRad);
        const sineNumber = Math.sin(turnRad);
        leaving = { x: leaving.x * cosineNumber + leaving.z * sineNumber, y: leaving.y, z: leaving.z * cosineNumber - leaving.x * sineNumber };
      }
      leaving = times(leaving, 1 - FRAME_PACE_LOSS_SHARE_NUMBER * (1 - sweetShareNumber));
      const leavingSpeedMPerSec = lengthOf(leaving);
      if (leavingSpeedMPerSec > FASTEST_LEAVING_M_PER_SEC) leaving = times(leaving, FASTEST_LEAVING_M_PER_SEC / leavingSpeedMPerSec);
      ball.velocityMPerSec = leaving;
      ball.positionM = plus(ballAtM, times(normal, sideSignNumber * (BALL.radiusM + 0.01)));
      ball.bounceCount = 0;
      ball.hasHitNet = false;
      cooldownSec = HIT_COOLDOWN_SEC;
      return { faceSpeedMPerSec: lengthOf(faceVelocity), contactM: ballAtM, sweetShare: sweetShareNumber };
    },
  };
}
