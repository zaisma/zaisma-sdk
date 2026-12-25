// Who throws, and how: a phone held like the ball, or the mouse or a finger standing in. Each hand answers the same
// few things every frame (where the bowler stands, whether the ball is held, how the arm swings) and, once, the
// throw itself: its speed, its line and its spin. The lane (lane.js) never sees a phone.
//
// A phone: point it at the screen to pick a spot on the approach; hold the big button to pick the ball up; swing the
// arm back and through, as with a real ball, and let go of the button to let the ball go. How fast the arm swings is
// how fast the ball rolls and a sideways sweep pulls its line. The curve is picked while aiming, before the swing:
// tip the phone left or right, held by its sides like a small wheel, and the lane shows the line the ball will bend
// along; picking the ball up keeps that curve. A hand at rest holds a phone a little tipped, a right hand one way and a
// left hand the other, so the tip counts from how the phone rests as each aim starts: at rest, the ball rolls straight. The phone's own turn says all of it, so it plays without a camera. Where the camera
// tracks the phone too, the throw is the arm's: a wrist flicked forward turns the phone as fast as a full swing, but
// barely moves the hand, so the ball's speed is held to the speed the hand itself let it go at.
import { LANE, curvePath } from "./lane.js";

/** The buttons that hold the ball: the big one under the thumb, and the trigger. */
const GRIP_BUTTON_NAMES = ["face_bottom", "face_right"];
/**
 * How a swing's turn becomes the ball's speed: a start, and so much more for each radian a second the arm turns. A
 * real arm swings about 9 a second, and a phone swung gently about 5; both should bowl, the harder one harder.
 */
const SPEED_START_M_PER_SEC = 2.2;
const SPEED_PER_RAD_PER_SEC = 0.8;
/** A tip of the phone this far, degrees, is the most curve; a tip under the still one is none, so a hand needn't be level. */
const FULL_TIP_DEG = 30;
const STILL_TIP_DEG = 8;
/**
 * How long the phone's rest is read for, seconds: the tip it rests at rolls straight. It's read only once the phone
 * is up and aimed (pointing no more than this far up or down, as a share of straight) and held still (turning slower
 * than this), never hanging at the side, where a tip means nothing. Dropped down past this share, it's read again.
 */
const REST_READ_DURATION_SEC = 0.35;
const AIMED_UPDOWN_SHARE_NUMBER = 0.55;
const STILL_TURN_RAD_PER_SEC = 1.2;
const DROPPED_DOWN_SHARE_NUMBER = 0.75;
/** How fast the curve follows the phone's tip, per second: steady enough to read, quick enough to feel. */
const TIP_FOLLOW_PER_SEC = 9;
/** How much a sideways sweep turns the ball's line, and the most it may, degrees. */
const SWEEP_SHARE_NUMBER = 0.32;
const WIDEST_LINE_DEG = 4.5;
/** How long before the release the swing is read over, seconds: the forward swing, and the wrist's last turn. */
const SWING_WINDOW_SEC = 0.6;
/** A tracked hand lets the ball go at its own speed, a little more: the fingers' last push. Seen in this share of the swing's frames, it counts. */
const HAND_SPEED_SHARE_NUMBER = 1.15;
const SEEN_SHARE_NUMBER = 0.5;
/** The approach's width the bowler may stand anywhere in, metres either side of the middle. */
export const WIDEST_SPOT_M = 0.42;
/**
 * The release, judged. The arm lets the ball go best a little past the bottom of the swing, this far forward,
 * degrees; how far either side still rolls true narrows as the swing gets faster. Early pushes the ball out toward
 * the bowling hand's side, late pulls it across, and the error grows past the true part, up to the most, degrees.
 */
const BEST_RELEASE_DEG = 15;
const SLOW_RELEASE_WINDOW_DEG = 34;
const FAST_RELEASE_WINDOW_DEG = 18;
const TRUE_RELEASE_SHARE_NUMBER = 0.35;
const RELEASE_LINE_DEG_PER_SHARE = 0.5;
const WORST_RELEASE_LINE_DEG = 0.9;
/** The wrist's turn as the ball goes: how much spin each radian a second of turn about the arm adds, and the most. */
const WRIST_SPIN_PCT_PER_RAD_PER_SEC = 7;
const WIDEST_WRIST_SPIN_PCT = 35;
/** How long before the release the wrist's turn is read, seconds. */
const WRIST_WINDOW_SEC = 0.15;
/**
 * The body, where the camera sees it. A step sideways moves the bowler on the approach by as much, up to the most,
 * metres. Leaning into the throw by at least this much, degrees, lets it go clean; standing up straight wobbles the
 * line by up to this much, degrees.
 */
const WIDEST_BODY_STEP_M = 0.3;
const GOOD_LEAN_DEG = 12;
const STIFF_WOBBLE_DEG = 0.25;

/** q's turn, as a rotation from prev to it, in the room's frame: radians a second about x, y and z. */
function turnRate(previous, next, deltaSec) {
  // r = next * conjugate(previous)
  const [nextX, nextY, nextZ, nextScalarNumber] = [next.x, next.y, next.z, next.w];
  const [inverseX, inverseY, inverseZ, inverseScalarNumber] = [-previous.x, -previous.y, -previous.z, previous.w];
  let x = nextScalarNumber * inverseX + nextX * inverseScalarNumber + nextY * inverseZ - nextZ * inverseY;
  let y = nextScalarNumber * inverseY - nextX * inverseZ + nextY * inverseScalarNumber + nextZ * inverseX;
  let z = nextScalarNumber * inverseZ + nextX * inverseY - nextY * inverseX + nextZ * inverseScalarNumber;
  let scalarNumber = nextScalarNumber * inverseScalarNumber - nextX * inverseX - nextY * inverseY - nextZ * inverseZ;
  if (scalarNumber < 0) [x, y, z, scalarNumber] = [-x, -y, -z, -scalarNumber];
  const sineNumber = Math.hypot(x, y, z);
  if (sineNumber < 1e-9 || deltaSec <= 0) return { x: 0, y: 0, z: 0 };
  const angleRad = 2 * Math.atan2(sineNumber, scalarNumber);
  const scaleNumber = angleRad / sineNumber / deltaSec;
  return { x: x * scaleNumber, y: y * scaleNumber, z: z * scaleNumber };
}

/** The way the phone points, in the room: its own -z, turned. */
/**
 * How far the phone is tipped about the way it points, degrees, + with its right edge down (a clockwise tip, seen
 * from behind): how high its own +x stands in the room.
 */
function tipDegOf(rotation) {
  const rightUpShareNumber = 2 * (rotation.x * rotation.y + rotation.z * rotation.w);
  return (-Math.asin(Math.max(-1, Math.min(1, rightUpShareNumber))) * 180) / Math.PI;
}

/** A tip in degrees as a curve, -100 (hooks left) to 100 (hooks right). */
function curveOfTip(tipDeg) {
  const pastStillDeg = Math.sign(tipDeg) * Math.max(0, Math.abs(tipDeg) - STILL_TIP_DEG);
  return Math.max(-100, Math.min(100, (pastStillDeg / (FULL_TIP_DEG - STILL_TIP_DEG)) * 100));
}

function pointingOf(rotation) {
  return { x: -2 * (rotation.x * rotation.z + rotation.w * rotation.y), y: -2 * (rotation.y * rotation.z - rotation.w * rotation.x), z: -(1 - 2 * (rotation.x * rotation.x + rotation.y * rotation.y)) };
}

/** A turn of angleRad about the room's x (forward swing positive), as a rotation. */
function swingRotation(angleRad, twistRad = 0) {
  // The phone pointing down along the arm, swung about x, then twisted about the arm.
  const halfSwingRad = angleRad / 2;
  const swing = { x: Math.sin(halfSwingRad), y: 0, z: 0, w: Math.cos(halfSwingRad) };
  // Pointing down: -z turned to -y is a quarter turn about +x... the arm hangs, so start from that.
  const hang = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
  const halfTwistRad = twistRad / 2;
  const twist = { x: 0, y: 0, z: Math.sin(halfTwistRad), w: Math.cos(halfTwistRad) };
  return multiply(multiply(swing, hang), twist);
}

function multiply(first, second) {
  return {
    x: first.w * second.x + first.x * second.w + first.y * second.z - first.z * second.y,
    y: first.w * second.y - first.x * second.z + first.y * second.w + first.z * second.x,
    z: first.w * second.z + first.x * second.y - first.y * second.x + first.z * second.w,
    w: first.w * second.w - first.x * second.x - first.y * second.y - first.z * second.z,
  };
}

/**
 * One phone's hand. read(player, heldButtons, deltaSec) once a frame with that phone's motion player and the buttons
 * it holds, and whether the bowler is aiming; answers { spotPct, curvePct, isGripped, player, released } where
 * released is the throw, once, as the button goes.
 */
export function createPhoneHand() {
  let previousRotation = null;
  let isGripped = false;
  let spotPct = 0;
  let curvePct = 0;
  let wasAiming = false;
  /** The phone's tip at rest, degrees, once read for this aim; and the readings toward it. */
  let restTipDeg = null;
  let restSec = 0;
  let restTipSumDeg = 0;
  let restReadingCount = 0;
  /** The last moments of the swing: each frame's turn and time, for the release. */
  let recent = [];
  let gripSec = 0;

  return {
    kind: "phone",
    read(player, heldButtons, deltaSec, isAiming = true) {
      if (isAiming && !wasAiming) {
        restTipDeg = null;
        restSec = 0;
        restTipSumDeg = 0;
        restReadingCount = 0;
        curvePct = 0;
      }
      wasAiming = isAiming;
      const hand = player?.right_hand ?? null;
      const rotation = hand?.rotation ?? null;
      const turnRadPerSec = rotation && previousRotation ? turnRate(previousRotation, rotation, deltaSec) : { x: 0, y: 0, z: 0 };
      previousRotation = rotation;
      const isHeld = GRIP_BUTTON_NAMES.some((name) => heldButtons.includes(name));
      let released = null;
      if (!isGripped && isHeld) {
        isGripped = true;
        recent = [];
        gripSec = 0;
      } else if (isGripped && isHeld) {
        gripSec += deltaSec;
        const pointing = rotation ? pointingOf(rotation) : { x: 0, y: 0, z: -1 };
        const tool = player?.tool ?? null;
        const handVelocity = tool?.is_seen && tool.velocity_m_per_sec && Number.isFinite(tool.velocity_m_per_sec.x) ? tool.velocity_m_per_sec : null;
        recent.push({ sec: gripSec, rate: turnRadPerSec, pointing, handVelocity });
        while (recent.length && recent[0].sec < gripSec - SWING_WINDOW_SEC) recent.shift();
      } else if (isGripped && !isHeld) {
        isGripped = false;
        released = { ...releaseOf(recent, gripSec), plannedSpinPct: curvePct };
      }
      if (!isGripped && player?.pointer) spotPct = Math.max(-100, Math.min(100, player.pointer.x * 100));
      if (!isGripped && isAiming && rotation) {
        const tipDeg = tipDegOf(rotation);
        const pointing = pointingOf(rotation);
        const isAimed = Math.abs(pointing.y) < AIMED_UPDOWN_SHARE_NUMBER && Math.hypot(turnRadPerSec.x, turnRadPerSec.y, turnRadPerSec.z) < STILL_TURN_RAD_PER_SEC;
        // Hanging at the side again: the rest is read afresh once it's raised.
        if (pointing.y < -DROPPED_DOWN_SHARE_NUMBER) restTipDeg = null;
        if (restTipDeg === null) {
          curvePct *= Math.exp(-deltaSec * TIP_FOLLOW_PER_SEC);
          if (isAimed) {
            restSec += deltaSec;
            restTipSumDeg += tipDeg;
            restReadingCount += 1;
            if (restSec >= REST_READ_DURATION_SEC) restTipDeg = restTipSumDeg / restReadingCount;
          } else {
            restSec = 0;
            restTipSumDeg = 0;
            restReadingCount = 0;
          }
        } else {
          curvePct += (curveOfTip(tipDeg - restTipDeg) - curvePct) * (1 - Math.exp(-deltaSec * TIP_FOLLOW_PER_SEC));
        }
      }
      return { spotPct, curvePct, isGripped, player, released };
    },
  };
}

/**
 * The throw, from the swing: its speed from the arm's fastest turn forward, its line from the sweep sideways as it
 * came through, when it let go (degrees past the bottom of the swing) and how the wrist turned as it did.
 */
function releaseOf(recent, gripSec) {
  if (!recent.length) return { speedMPerSec: 0, angleDeg: 0, isFumble: true, releaseDeg: BEST_RELEASE_DEG, wristRadPerSec: 0 };
  const twistOf = (each) => each.rate.x * each.pointing.x + each.rate.y * each.pointing.y + each.rate.z * each.pointing.z;
  const forward = recent.filter((each) => each.rate.x > 0.5);
  const swingRadPerSec = Math.max(0, ...recent.map((each) => each.rate.x));
  // The sweep is the turn about the upright that isn't the wrist turning about the arm.
  const sweepRadPerSec = forward.length ? -forward.reduce((sum, each) => sum + (each.rate.y - twistOf(each) * each.pointing.y), 0) / forward.length : 0;
  let speedMPerSec = swingRadPerSec > 1.5 ? SPEED_START_M_PER_SEC + swingRadPerSec * SPEED_PER_RAD_PER_SEC : 0;
  const seen = recent.filter((each) => each.handVelocity);
  if (speedMPerSec > 0 && seen.length >= recent.length * SEEN_SHARE_NUMBER) {
    const handMPerSec = Math.max(...seen.map((each) => Math.hypot(each.handVelocity.x, each.handVelocity.y, each.handVelocity.z)));
    speedMPerSec = Math.min(speedMPerSec, handMPerSec * HAND_SPEED_SHARE_NUMBER);
    if (speedMPerSec < SPEED_START_M_PER_SEC) speedMPerSec = 0;
  }
  const angleDeg = Math.max(-WIDEST_LINE_DEG, Math.min(WIDEST_LINE_DEG, ((Math.atan2(sweepRadPerSec, Math.max(1, swingRadPerSec)) * 180) / Math.PI) * SWEEP_SHARE_NUMBER));
  const last = recent[recent.length - 1];
  const releaseDeg = (Math.atan2(-last.pointing.z, -last.pointing.y) * 180) / Math.PI;
  const wristReadings = recent.filter((each) => each.sec >= gripSec - WRIST_WINDOW_SEC);
  const wristRadPerSec = wristReadings.length ? wristReadings.reduce((sum, each) => sum + twistOf(each), 0) / wristReadings.length : 0;
  return { speedMPerSec, angleDeg, isFumble: speedMPerSec === 0 || gripSec < 0.25, releaseDeg, wristRadPerSec };
}

/**
 * Where the camera sees the bowler's body: { read(player, isAiming) } answering { stepM, leanDeg } (the step
 * sideways since this aim began, + to the right, and how far the trunk leans toward the lane), or null with no body.
 */
export function createBodyReader() {
  let restHipsXM = null;
  let wasAiming = false;
  return {
    read(player, isAiming) {
      if (isAiming && !wasAiming) restHipsXM = null;
      wasAiming = isAiming;
      const positionsM = player?.body?.positions_m;
      if (!positionsM || positionsM.length < 6) return null;
      // The standard body's joints: the hips first, then the chest; x to the player's right, y up, z toward them.
      const [hipsX, hipsY, hipsZ, chestX, chestY, chestZ] = positionsM;
      if (![hipsX, hipsY, hipsZ, chestY, chestZ].every(Number.isFinite)) return null;
      restHipsXM ??= hipsX;
      const stepM = Math.max(-WIDEST_BODY_STEP_M, Math.min(WIDEST_BODY_STEP_M, hipsX - restHipsXM));
      const leanDeg = (Math.atan2(hipsZ - chestZ, Math.max(0.05, chestY - hipsY)) * 180) / Math.PI;
      return { stepM, leanDeg, chestXM: chestX };
    },
  };
}

/**
 * The throw as it really goes, from what the hand did: the line the release timing and the body's form give it, and
 * the spin the planned curve and the wrist's turn give it. handSide is the bowling hand ("left" or "right"), form is
 * the body reader's at the release or null. Answers the throw, with timingShare (0 on time, - early, + late, 1 at the
 * window's edge) for the speed box.
 */
export function judgeRelease(released, { handSide = "right", form = null, random = Math.random } = {}) {
  const speedShareNumber = Math.max(0, Math.min(1, (released.speedMPerSec - 3.2) / (10.5 - 3.2)));
  let timingShareNumber = 0;
  if (Number.isFinite(released.releaseDeg)) {
    const windowDeg = SLOW_RELEASE_WINDOW_DEG + (FAST_RELEASE_WINDOW_DEG - SLOW_RELEASE_WINDOW_DEG) * speedShareNumber;
    timingShareNumber = (released.releaseDeg - BEST_RELEASE_DEG) / windowDeg;
  } else if (Number.isFinite(released.lateShare)) timingShareNumber = released.lateShare;
  timingShareNumber = Math.max(-2, Math.min(2, timingShareNumber));
  const pastTrueShareNumber = Math.sign(timingShareNumber) * Math.max(0, Math.abs(timingShareNumber) - TRUE_RELEASE_SHARE_NUMBER);
  const handSignNumber = handSide === "left" ? -1 : 1;
  // Late pulls the ball across the body, early pushes it out to the hand's side.
  let lineDeg = Math.max(-WORST_RELEASE_LINE_DEG, Math.min(WORST_RELEASE_LINE_DEG, -handSignNumber * pastTrueShareNumber * RELEASE_LINE_DEG_PER_SHARE));
  if (form) {
    const stiffShareNumber = Math.max(0, Math.min(1, (GOOD_LEAN_DEG - form.leanDeg) / GOOD_LEAN_DEG));
    lineDeg += (random() * 2 - 1) * STIFF_WOBBLE_DEG * stiffShareNumber;
  }
  const wristSpinPct = Number.isFinite(released.wristRadPerSec) ? Math.max(-WIDEST_WRIST_SPIN_PCT, Math.min(WIDEST_WRIST_SPIN_PCT, released.wristRadPerSec * WRIST_SPIN_PCT_PER_RAD_PER_SEC)) : 0;
  const plannedSpinPct = released.plannedSpinPct ?? released.spinPct ?? 0;
  return {
    speedMPerSec: released.speedMPerSec,
    angleDeg: released.angleDeg + lineDeg,
    spinPct: Math.max(-100, Math.min(100, plannedSpinPct + wristSpinPct)),
    isFumble: released.isFumble,
    timingShare: timingShareNumber,
  };
}

/**
 * The mouse or a finger in the phone's place. Before the ball is picked up, moving across the screen picks the spot
 * (or the arrow keys), and the wheel or Q and E pick the curve. Then: press and hold, pull back (down the screen) for
 * the backswing, and push up and let go; how fast it goes up is the ball's speed, its slant the line, and a curl at
 * the end adds to the curve. It makes the arm a
 * swinging phone would, so the bowler moves the same either way.
 */
export function createPointerHand(element) {
  let isGripped = false;
  let spotPct = 0;
  let downY = 0;
  let swingRad = 0;
  let trail = [];
  let released = null;
  let keySpotDirectionNumber = 0;
  let keyCurveDirectionNumber = 0;
  let curvePct = 0;
  const swingOf = (yPx) => Math.max(-1.6, Math.min(1.4, ((downY - yPx) / Math.max(200, innerHeight * 0.45)) * 1.6));
  const onDown = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined || event.button > 0) return;
    isGripped = true;
    downY = event.clientY;
    trail = [{ x: event.clientX, y: event.clientY, ms: performance.now() }];
    element.setPointerCapture?.(event.pointerId);
  };
  const onMove = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined) return;
    if (!isGripped) {
      spotPct = Math.max(-100, Math.min(100, ((event.clientX / innerWidth) * 2 - 1) * 140));
      return;
    }
    trail.push({ x: event.clientX, y: event.clientY, ms: performance.now() });
    if (trail.length > 40) trail.shift();
    swingRad = swingOf(event.clientY);
  };
  const onUp = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined || !isGripped) return;
    isGripped = false;
    const nowMs = performance.now();
    const end = trail[trail.length - 1];
    // The flick: its fastest tenth of a second in the last third of one, so holding on after it is a late release,
    // not no throw.
    let flick = { upPxPerSec: 0, acrossPxPerSec: 0 };
    for (let index = trail.length - 1; index > 0 && nowMs - trail[index].ms < 330; index -= 1) {
      const until = trail[index];
      const from = trail.find((point) => until.ms - point.ms < 110) ?? trail[0];
      const durationSec = Math.max(0.016, (until.ms - from.ms) / 1000);
      const upPxPerSec = (from.y - until.y) / durationSec;
      if (upPxPerSec > flick.upPxPerSec) flick = { upPxPerSec, acrossPxPerSec: (until.x - from.x) / durationSec };
    }
    const { upPxPerSec, acrossPxPerSec } = flick;
    // Speed by how fast the hand flicks up, against the screen's size, so a phone and a laptop throw alike.
    const speedMPerSec = (upPxPerSec / Math.max(320, innerHeight)) * 3.2;
    // A curl at the end: the last stretch bends away from the line of the one before.
    const middle = trail[Math.max(0, trail.length - 8)];
    const earlier = trail[Math.max(0, trail.length - 16)];
    const bendPx = (end.x - middle.x) - (middle.x - earlier.x);
    const spinPct = Math.max(-100, Math.min(100, (bendPx / Math.max(240, innerWidth * 0.2)) * 260));
    const angleDeg = Math.max(-WIDEST_LINE_DEG, Math.min(WIDEST_LINE_DEG, (Math.atan2(acrossPxPerSec, Math.max(1, upPxPerSec)) * 180) / Math.PI * 0.4));
    // When it let go: on the flick, or after the hand had already slowed (late, like a ball held too long).
    const lastPoints = trail.filter((point) => nowMs - point.ms < 45);
    const lastUpPxPerSec = lastPoints.length > 1 ? (lastPoints[0].y - end.y) / Math.max(0.008, (end.ms - lastPoints[0].ms) / 1000) : 0;
    const lateShareNumber = Math.max(0, Math.min(2, (0.8 - lastUpPxPerSec / Math.max(1, upPxPerSec)) / 0.5));
    released = { speedMPerSec, angleDeg, plannedSpinPct: Math.max(-100, Math.min(100, curvePct + spinPct)), isFumble: upPxPerSec < 120, lateShare: lateShareNumber };
    swingRad = 0;
  };
  const onKey = (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") keySpotDirectionNumber = event.type === "keydown" ? -1 : 0;
    if (event.code === "ArrowRight" || event.code === "KeyD") keySpotDirectionNumber = event.type === "keydown" ? 1 : 0;
    if (event.code === "KeyQ") keyCurveDirectionNumber = event.type === "keydown" ? -1 : 0;
    if (event.code === "KeyE") keyCurveDirectionNumber = event.type === "keydown" ? 1 : 0;
  };
  const onWheel = (event) => {
    if (isGripped) return;
    curvePct = Math.max(-100, Math.min(100, curvePct + Math.sign(event.deltaY) * 10));
  };
  element.addEventListener("pointerdown", onDown);
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  addEventListener("wheel", onWheel, { passive: true });
  return {
    kind: "pointer",
    read(givenPlayer, givenHeldButtons, deltaSec) {
      if (!isGripped) {
        spotPct = Math.max(-100, Math.min(100, spotPct + keySpotDirectionNumber * 90 * deltaSec));
        curvePct = Math.max(-100, Math.min(100, curvePct + keyCurveDirectionNumber * 120 * deltaSec));
        swingRad *= Math.exp(-deltaSec * 6);
      }
      const rotation = swingRotation(swingRad);
      const player = { seat_index: null, person_index: null, source_kind: "phone", calibration_status: "none", body: null, left_hand: null, right_hand: { position_m: { x: 0.2, y: 1, z: 0 }, velocity_m_per_sec: { x: 0, y: 0, z: 0 }, rotation, turn_rate_rad_per_sec: { x: 0, y: 0, z: 0 }, position_confidence_pct: 40, rotation_confidence_pct: 100, source_kind: "phone" }, remote_hand_side: "right", pointer: null, remote: null };
      const answer = { spotPct, curvePct, isGripped, player, released };
      released = null;
      return answer;
    },
    /** Lets go of the page's events. */
    stop() {
      element.removeEventListener("pointerdown", onDown);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      removeEventListener("wheel", onWheel);
    },
  };
}

/** How long a phone's readings may stop before a lower reading number means it began again, not a late reading. */
const PHONE_RESTART_MS = 2000;

/**
 * Every phone's held buttons, from the phone link: { heldButtons(seatIndex), onPress(listener) }. Each phone is told
 * what its buttons do: bowling, both big ones hold the ball; on the game's menus (setMode), Select and Next.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  const held = new Map();
  const readingNumbers = new Map();
  const pressListeners = [];
  if (!link) return { heldButtons: () => [], seats: () => [], buzz() {}, tellControls() {}, setMode() {}, onPress() {} };
  link.onMessage((seatIndex, channelName, text) => {
    if (channelName !== "motion" || typeof text !== "string" || !text.startsWith('{"type":"pad"')) return;
    try {
      const reading = JSON.parse(text);
      if (!Array.isArray(reading.held_buttons)) return;
      // Readings come as they can, some late or twice: an older one says nothing new.
      const last = readingNumbers.get(seatIndex);
      const nowMs = performance.now();
      if (last && Number.isFinite(reading.reading_number) && reading.reading_number <= last.readingNumber && nowMs - last.heardAtMs < PHONE_RESTART_MS) return;
      readingNumbers.set(seatIndex, { readingNumber: reading.reading_number, heardAtMs: nowMs });
      const before = held.get(seatIndex) ?? [];
      const now = reading.held_buttons.filter((name) => typeof name === "string");
      held.set(seatIndex, now);
      for (const buttonName of now) if (!before.includes(buttonName)) for (const listener of pressListeners) listener(seatIndex, buttonName);
    } catch {
      // A reading that isn't one is dropped.
    }
  });
  link.hidePointer?.();
  // What the phone's buttons say: on the game's menus, Select and Next; bowling, both big ones hold the ball.
  const controlsByMode = {
    play: JSON.stringify({ type: "set_controls", buttons: [{ button_name: "face_bottom", label: "Hold ball" }, { button_name: "face_right", label: "Hold ball" }, { button_name: "start", label: null }], has_look_stick: false }),
    menu: JSON.stringify({ type: "set_controls", buttons: [{ button_name: "face_bottom", label: "Select" }, { button_name: "face_right", label: "Next" }, { button_name: "start", label: null }], has_look_stick: false }),
  };
  let mode = "menu";
  const told = new Set();
  return {
    heldButtons: (seatIndex) => held.get(seatIndex) ?? [],
    seats: () => link.seats().filter((seat) => seat.is_connected),
    /** Tells each phone that hasn't heard yet what its buttons do. */
    tellControls() {
      for (const seat of link.seats()) {
        // A phone that has gone is forgotten: the next one in its seat is told too.
        if (!seat.is_connected) told.delete(seat.seat_index);
        if (!seat.is_connected || told.has(seat.seat_index)) continue;
        if (link.send(seat.seat_index, "control", controlsByMode[mode])) told.add(seat.seat_index);
      }
    },
    /** Whether the phones are on the game's menus ("menu") or bowling ("play"): their buttons say so. */
    setMode(nextMode) {
      if (nextMode === mode) return;
      mode = nextMode;
      told.clear();
      this.tellControls();
    },
    /** Hears each press of a phone's button: listener(seatIndex, buttonName). */
    onPress(listener) {
      pressListeners.push(listener);
    },
    /** A buzz in that phone's hand: strongPct 0 to 100, for durationMs. */
    buzz(seatIndex, durationMs, strongPct) {
      link.send(seatIndex, "control", JSON.stringify({ type: "rumble", duration_ms: Math.round(durationMs), strong_pct: Math.round(strongPct), weak_pct: Math.round(strongPct * 0.6) }));
    },
  };
}

/** A house bowler's turn: how long they take over their aim, how long after picking the ball up the swing starts, its backswing and its follow through, seconds and radians. */
const HOUSE_AIM_DURATION_SEC = 1.6;
const HOUSE_SWING_START_SEC = 0.55;
const HOUSE_BACKSWING_DURATION_SEC = 0.6;
const HOUSE_FORWARD_DURATION_SEC = 0.42;
const HOUSE_BACKSWING_RAD = -1.35;
const HOUSE_RELEASE_RAD = 0.3;
/** Where a house bowler wants the ball at the head pin on a full rack, metres right of the middle: the pocket a hook rolls into. */
const POCKET_X_M = 0.1;
/** Where the ball leaves a bowler's hand, metres right of where they stand: the bowling hand's side. */
const HAND_SIDE_M = 0.24;

/** A number from a bell curve around 0, spread wide. */
function bellOf(random, spread) {
  const uniformNumber = Math.max(1e-9, random());
  return Math.sqrt(-2 * Math.log(uniformNumber)) * Math.cos(2 * Math.PI * random()) * spread;
}

/**
 * One of the house's own bowlers, playing: their style is { speedMPerSec, speedSpreadMPerSec, spinPct,
 * releaseSpreadDeg, spotSpreadM, learnShare } (look/bowlers.js). They read the lane as a bowler does: aim(map) before
 * each throw with the lane's monitor (which pins stand, the last throw's path) picks a target and a spot; then read()
 * answers like a hand, standing still a moment, picking the ball up, swinging and letting go, with a release as
 * true as their style. learn(map) after the throw corrects where they stand by how far the ball missed.
 */
export function createHouseHand(style, random = Math.random) {
  /** How far the lane moved their ball from what the plan said, metres at the pins, learned throw by throw. */
  let correctionM = 0;
  let plan = null;
  let elapsedSec = 0;
  let swingRad = 0;
  let isGripped = false;
  let isThrown = false;
  const endXOf = (pointsM) => {
    const atPins = pointsM.filter((point) => point.zM >= -LANE.lengthM - 0.05);
    return atPins.length ? atPins[atPins.length - 1].xM : null;
  };
  return {
    kind: "house",
    /** Picks this throw's target and spot from the lane's monitor: the pocket on a full rack, else the middle of what stands. */
    aim(map) {
      const standing = (map?.pins ?? []).filter((pin) => pin.isStanding);
      const targetXPositionM = standing.length && standing.length < 10 ? standing.reduce((sum, pin) => sum + pin.xM, 0) / standing.length : POCKET_X_M;
      const planned = curvePath(HAND_SIDE_M, style.spinPct, 30);
      const driftM = planned[planned.length - 1].xM - HAND_SIDE_M;
      const spotXPositionM = Math.max(-WIDEST_SPOT_M, Math.min(WIDEST_SPOT_M, targetXPositionM - driftM - HAND_SIDE_M - correctionM + bellOf(random, style.spotSpreadM)));
      plan = { targetXM: targetXPositionM, spotXM: spotXPositionM, predictedEndXM: spotXPositionM + HAND_SIDE_M + driftM };
      elapsedSec = 0;
      swingRad = 0;
      isGripped = false;
      isThrown = false;
    },
    /** Learns from the throw just made: how far its path ended from where the plan said it would. */
    learn(map) {
      const endXM = map?.lastPathPointsM ? endXOf(map.lastPathPointsM) : null;
      if (plan && endXM !== null) correctionM += (endXM - plan.predictedEndXM - correctionM) * style.learnShare;
    },
    read(givenPlayer, givenHeldButtons, deltaSec, isAiming = true) {
      elapsedSec += deltaSec;
      let released = null;
      if (plan && isAiming && !isGripped && !isThrown && elapsedSec > HOUSE_AIM_DURATION_SEC) {
        isGripped = true;
        elapsedSec = 0;
      } else if (isGripped) {
        const swingSec = elapsedSec - HOUSE_SWING_START_SEC;
        if (swingSec > 0 && swingSec < HOUSE_BACKSWING_DURATION_SEC) swingRad = HOUSE_BACKSWING_RAD * Math.sin((swingSec / HOUSE_BACKSWING_DURATION_SEC) * (Math.PI / 2));
        else if (swingSec >= HOUSE_BACKSWING_DURATION_SEC) {
          const forwardShareNumber = Math.min(1, (swingSec - HOUSE_BACKSWING_DURATION_SEC) / HOUSE_FORWARD_DURATION_SEC);
          swingRad = HOUSE_BACKSWING_RAD + (HOUSE_RELEASE_RAD - HOUSE_BACKSWING_RAD) * (1 - Math.cos(forwardShareNumber * Math.PI)) / 2;
          if (forwardShareNumber >= 1) {
            isGripped = false;
            isThrown = true;
            released = {
              speedMPerSec: Math.max(4, style.speedMPerSec + bellOf(random, style.speedSpreadMPerSec)),
              angleDeg: 0,
              plannedSpinPct: style.spinPct,
              isFumble: false,
              releaseDeg: BEST_RELEASE_DEG + bellOf(random, style.releaseSpreadDeg),
              wristRadPerSec: 0,
            };
          }
        }
      } else swingRad *= Math.exp(-deltaSec * 4);
      const spotPct = plan ? (plan.spotXM / WIDEST_SPOT_M) * 100 : 0;
      const rotation = swingRotation(swingRad);
      const player = { seat_index: null, person_index: null, source_kind: "phone", calibration_status: "none", body: null, left_hand: null, right_hand: { position_m: { x: 0.2, y: 1, z: 0 }, velocity_m_per_sec: { x: 0, y: 0, z: 0 }, rotation, turn_rate_rad_per_sec: { x: 0, y: 0, z: 0 }, position_confidence_pct: 40, rotation_confidence_pct: 100, source_kind: "phone" }, remote_hand_side: "right", pointer: null, remote: null };
      return { spotPct, curvePct: style.spinPct, isGripped, player, released };
    },
  };
}
