// The racket. The phone is its grip: the racket is turned exactly as the phone is turned, its head where the phone's top
// points and its strings facing the way the screen looks. The arm is worked out to hold it there, out in front of the
// body at a natural height, the way a player's arm follows the racket rather than the other way round. As a swing meets
// the ball the rally carries the racket to it (carry), so it's seen hitting wherever the player's own hand is in their room.
import { carriedPose } from "./swing.js";

export const RACKET = {
  /** The strings: their length along the racket and their width, metres; well over a real head's, so it reads on any screen. */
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
 * where a tracked hand is from the shoulder (a share of a straight arm, or null to work it out), all in the court's frame. play.js draws it from pose().
 */
export function createRacket() {
  let before = null;
  let now = null;
  let armFlat = { x: 0, y: 0, z: -1 };
  let carried = null;

  /** The racket's pose: the hand, the strings' middle and the way they face. */
  function poseOf(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, handShare) {
    const reach = handShare ? reachOfHand(handShare, along) : reachOf(along, forwardWay, armFlat);
    if (reach.armFlat) armFlat = reach.armFlat;
    // The face kept square to the racket's length.
    const normal = unit(minus(face, times(along, dot(face, along))), { x: 0, y: 1, z: 0 });
    return { shoulderM: { ...shoulderM }, handM: plus(shoulderM, reach.handM), along: { ...along }, normal, bodyVelocityMPerSec: { ...bodyVelocityMPerSec }, centerM: plus(shoulderM, reach.centerM), velocityMPerSec: { x: 0, y: 0, z: 0 } };
  }

  return {
    /** forwardWay: straight down the court for this player, flat and of length 1. */
    set(shoulderM, along, face, bodyVelocityMPerSec, forwardWay, deltaSec, handShare = null) {
      before = now;
      now = poseOf(shoulderM, unit(along), unit(face, { x: 0, y: 1, z: 0 }), bodyVelocityMPerSec, forwardWay, handShare);
      // How fast the face's middle moves: where it went since the last frame.
      if (before && deltaSec > 0) now.velocityMPerSec = times(minus(now.centerM, before.centerM), 1 / deltaSec);
      carried = null;
    },
    /** Where the racket is now, carried to the ball while the rally says so: { centerM, handM, along, normal, shoulderM, velocityMPerSec }, or null before its first frame. */
    pose: () => carried ?? now,
    /** Carries the racket share of the way to meet the ball at ballM, its strings toward outWay, until the next set(). */
    carry(ballM, share, outWay) {
      if (now) carried = carriedPose(now, ballM, share, outWay, { armM: RACKET.straightArmM, gripToFaceM: RACKET.gripToFaceM });
    },
    /** How fast the face's middle moves through the air, apart from the body's run, metres a second. */
    speedMPerSec: () => (now ? lengthOf(minus(now.velocityMPerSec, now.bodyVelocityMPerSec)) : 0),
  };
}
