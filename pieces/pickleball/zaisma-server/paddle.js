// The paddle. It's the phone: it's turned exactly as the phone is turned, its tip where the phone's top points and its
// face the way the screen looks. The arm is worked out to hold it there, out in front of the body at a natural height,
// the way a player's arm follows the paddle rather than the other way round. As a swing meets the ball the rally
// carries the paddle to it (carry), so it's seen hitting wherever the player's own hand is in their room.
import { carriedPose } from "./swing.js";

export const PADDLE = {
  /** The face: its length along the paddle and its width, metres; about a fifth over a real one's, so it reads on any screen. */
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

/**
 * A swing's speed at the face is never less than the paddle's own turn carries it: the arm swinging from the shoulder
 * with the paddle, its turn read from the phone, which knows it at every frame. A camera that tracks the hand sees it
 * far less often, and smoothed, so a fast swing would lose most of its speed to it. For a player's own swing, the arm's
 * reach counts this many times over, for what the body's turn and the wrist add in a real swing.
 */
const OWN_SWING_LEVER_SHARE_NUMBER = 1.3;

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
 * where a tracked hand is from the shoulder (a share of a straight arm, or null to work it out), all in the court's frame. play.js draws it from pose().
 */
export function createPaddle() {
  let before = null;
  let now = null;
  let armFlat = { x: 0, y: 0, z: -1 };
  let carried = null;

  /** The paddle's pose: the hand, the face's middle and its face. */
  function poseOf(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, handShare) {
    const reach = handShare ? reachOfHand(handShare, along) : reachOf(along, forwardWay, armFlat);
    if (reach.armFlat) armFlat = reach.armFlat;
    // The face kept square to the paddle's length.
    const normal = unit(minus(face, times(along, dot(face, along))), { x: 0, y: 1, z: 0 });
    return { shoulderM: { ...shoulderM }, handM: plus(shoulderM, reach.handM), along: { ...along }, normal, bodyVelocityMPerSec: { ...bodyVelocityMPerSec }, centerM: plus(shoulderM, reach.centerM), velocityMPerSec: { x: 0, y: 0, z: 0 } };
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
      carried = null;
    },
    /** Where the paddle is now, carried to the ball while the rally says so: { centerM, handM, along, normal, shoulderM, velocityMPerSec }, or null before its first frame. */
    pose: () => carried ?? now,
    /** Carries the paddle share of the way to meet the ball at ballM, its face toward outWay, until the next set(). */
    carry(ballM, share, outWay) {
      if (now) carried = carriedPose(now, ballM, share, outWay, { armM: PADDLE.straightArmM, gripToFaceM: PADDLE.gripToFaceM });
    },
    /** How fast the face's middle moves through the air, apart from the body's run, metres a second. */
    speedMPerSec: () => (now ? lengthOf(minus(now.velocityMPerSec, now.bodyVelocityMPerSec)) : 0),
  };
}
