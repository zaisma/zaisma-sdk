// The paddle, and the ball meeting it. The paddle is the phone: it's turned exactly as the phone is turned, its tip
// where the phone's top points and its face the way the screen looks. The arm is worked out to hold it there, out in
// front of the body at a natural height, the way a player's arm follows the paddle rather than the other way round.
// The ball has to meet that face to be hit. It then comes off it as a ball comes off a real paddle: the face's own
// speed, plus the ball's coming back off it, less what the face takes, with the spin of a face brushing past it. A
// still paddle only blocks; a paddle moving backward sends the ball backward. Either side of the face hits.
import { BALL } from "./court.js";

export const PADDLE = {
  /** The face: its length along the paddle and its width, metres; about a fifth over a real one's, so a swing lands. */
  faceLengthM: 0.36,
  faceWidthM: 0.28,
  /** From the shoulder to the hand, metres: a grown-up's arm, a little bent. */
  armM: 0.58,
  /** From the shoulder to the hand with the arm held straight, metres: a tracked hand's reach is a share of it. */
  straightArmM: 0.66,
  /** From the hand to the face's middle, metres: the handle and half the face. */
  gripToFaceM: 0.26,
};

/**
 * How the arm follows the paddle up and down: tipped up, the paddle's held at the chest; level, at the waist; pointed
 * down, low by the knees. The arm's pitch is this share of the paddle's, less this much, within these bounds.
 */
const ARM_PITCH_SHARE_NUMBER = 0.5;
const ARM_PITCH_DROP_RAD = 0.45;
const LOWEST_ARM_PITCH_RAD = -1.3;
const HIGHEST_ARM_PITCH_RAD = 0.4;
/** How far the arm leans forward of where the paddle points across: a paddle held straight up is still held in front. */
const ARM_FORWARD_LEAN_NUMBER = 0.35;

/** How much of the ball's speed into the face comes back off it. */
const FACE_BOUNCE_SHARE_NUMBER = 0.42;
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
/**
 * A swing's speed at the face is never less than the paddle's own turn carries it: the arm swinging from the shoulder
 * with the paddle, its turn read from the phone, which knows it at every frame. A camera that tracks the hand sees it
 * far less often, and smoothed, so a fast swing would lose most of its speed to it. For a player's own swing, the arm's
 * reach counts this many times over, for what the body's turn and the wrist add in a real swing.
 */
const OWN_SWING_LEVER_SHARE_NUMBER = 1.3;
/** After a hit, the same paddle can't hit again for this long, seconds: the ball is on its way. */
const HIT_COOLDOWN_SEC = 0.25;

const plus = (first, second) => ({ x: first.x + second.x, y: first.y + second.y, z: first.z + second.z });
const minus = (first, second) => ({ x: first.x - second.x, y: first.y - second.y, z: first.z - second.z });
const times = (point, scale) => ({ x: point.x * scale, y: point.y * scale, z: point.z * scale });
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
 * Where the face's middle is, from the shoulder, for a paddle pointing along: the arm out toward where it points (leaned
 * forward a touch) at a pitch that follows the paddle's, then the handle and half the face along the paddle. forwardWay
 * is straight down the court, flat; armFlat, the arm's last heading, kept when the paddle gives none.
 */
export function reachOf(along, forwardWay, armFlat = forwardWay) {
  const paddlePitchRad = Math.asin(Math.max(-1, Math.min(1, along.y)));
  const armPitchRad = Math.max(LOWEST_ARM_PITCH_RAD, Math.min(HIGHEST_ARM_PITCH_RAD, paddlePitchRad * ARM_PITCH_SHARE_NUMBER - ARM_PITCH_DROP_RAD));
  const flat = { x: along.x + forwardWay.x * ARM_FORWARD_LEAN_NUMBER, y: 0, z: along.z + forwardWay.z * ARM_FORWARD_LEAN_NUMBER };
  const flatLengthNumber = Math.hypot(flat.x, flat.z);
  const heading = flatLengthNumber > 0.15 ? times(flat, 1 / flatLengthNumber) : armFlat;
  const arm = { x: heading.x * Math.cos(armPitchRad), y: Math.sin(armPitchRad), z: heading.z * Math.cos(armPitchRad) };
  const handM = times(arm, PADDLE.armM);
  return { handM, centerM: plus(handM, times(along, PADDLE.gripToFaceM)), armFlat: heading };
}

/** Where the face's middle is, from the shoulder, for a hand the camera tracks: the hand where it is, the face out along the paddle. */
export function reachOfHand(handShare, along) {
  const handM = times(handShare, PADDLE.straightArmM);
  return { handM, centerM: plus(handM, times(along, PADDLE.gripToFaceM)), armFlat: null };
}

/**
 * A player's paddle, as it moves: set(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, deltaSec, handShare) once
 * a frame with where the shoulder is, the way the paddle's tip points and the way its face looks (each of length 1), and
 * where a tracked hand is from the shoulder (a share of a straight arm, or null to work it out), all in the court's frame. The rally meets the ball against it with meet(); play.js draws it from pose().
 */
export function createPaddle() {
  let before = null;
  let now = null;
  let armFlat = { x: 0, y: 0, z: -1 };
  let cooldownSec = 0;

  /** The paddle's pose: the hand and the face's middle, its face, and the way it sends a ball (its face, turned squarer to forwardWay). */
  function poseOf(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, handShare) {
    const reach = handShare ? reachOfHand(handShare, along) : reachOf(along, forwardWay, armFlat);
    if (reach.armFlat) armFlat = reach.armFlat;
    // The face kept square to the paddle's length.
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

  /** The paddle's turn from one way along it to the next, as radians a second about an axis. */
  function turnOf(fromWay, toWay, deltaSec) {
    const axis = cross(fromWay, toWay);
    const sineNumber = lengthOf(axis);
    if (sineNumber < 1e-9) return { x: 0, y: 0, z: 0 };
    return times(axis, Math.atan2(sineNumber, dot(fromWay, toWay)) / sineNumber / deltaSec);
  }

  return {
    /**
     * forwardWay: straight down the court for this player, flat and of length 1. isOwnSwing: a person swings it (a
     * phone, a mouse), so the swing's turn carries the face as a real arm's would (OWN_SWING_LEVER_SHARE_NUMBER).
     */
    set(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, deltaSec, handShare = null, isOwnSwing = false) {
      before = now;
      now = poseOf(shoulderM, unit(along), unit(face, { x: 0, y: 1, z: 0 }), bodyVelocityMPerSec, forwardWay, handShare);
      // How fast the face's middle moves: where it went since the last frame, or as fast as the paddle's turn swings it
      // round the shoulder, whichever is faster.
      if (before && deltaSec > 0) {
        const moved = times(minus(now.centerM, before.centerM), 1 / deltaSec);
        now.velocityMPerSec = moved;
        if (isOwnSwing) {
          const swung = plus(times(cross(turnOf(before.along, now.along, deltaSec), minus(now.centerM, now.shoulderM)), OWN_SWING_LEVER_SHARE_NUMBER), now.bodyVelocityMPerSec);
          if (lengthOf(minus(swung, now.bodyVelocityMPerSec)) > lengthOf(minus(moved, now.bodyVelocityMPerSec))) now.velocityMPerSec = swung;
        }
      }
      cooldownSec = Math.max(0, cooldownSec - deltaSec);
    },
    /** Where the paddle is now: { centerM, handM, along, normal, shoulderM, velocityMPerSec }, or null before its first frame. */
    pose: () => now,
    /** How fast the face's middle moves through the air, apart from the body's run, metres a second. */
    speedMPerSec: () => (now ? lengthOf(minus(now.velocityMPerSec, now.bodyVelocityMPerSec)) : 0),
    /**
     * Meets the ball, moved from fromM to ball.positionM over this step, against the face moving from fromShare to
     * toShare of the way through this frame. On a hit it turns the ball's velocity and spin as the face sends it, puts
     * the ball just off the face, and answers { faceSpeedMPerSec, contactM }; otherwise null.
     */
    meet(ball, fromM, fromShare, toShare) {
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
      const shareNumber = isCrossing ? distanceBeforeM / (distanceBeforeM - distanceAfterM) : Math.abs(distanceBeforeM) < Math.abs(distanceAfterM) ? 0 : 1;
      const meetPose = poseAt(fromShare + (toShare - fromShare) * shareNumber);
      const ballAtM = mix(fromM, ball.positionM, shareNumber);
      const offset = minus(ballAtM, meetPose.centerM);
      const sideWay = unit(cross(meetPose.normal, meetPose.along), { x: 1, y: 0, z: 0 });
      const isOnFace = Math.abs(dot(offset, meetPose.along)) <= PADDLE.faceLengthM / 2 + BALL.radiusM * 0.6 && Math.abs(dot(offset, sideWay)) <= PADDLE.faceWidthM / 2 + BALL.radiusM * 0.6;
      if (!isOnFace) return null;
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
      ball.spinPct = Math.max(-100, Math.min(100, brushUpMPerSec * SPIN_PER_M_PER_SEC));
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
      ball.velocityMPerSec = leaving;
      ball.positionM = plus(ballAtM, times(normal, sideSignNumber * (BALL.radiusM + 0.01)));
      ball.bounceCount = 0;
      ball.hasHitNet = false;
      cooldownSec = HIT_COOLDOWN_SEC;
      return { faceSpeedMPerSec: lengthOf(faceVelocity), contactM: ballAtM };
    },
  };
}
