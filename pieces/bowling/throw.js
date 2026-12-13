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
const STILL_TIP_DEG = 5;
/** How long the phone's rest is read for as each aim starts, seconds: the tip it rests at rolls straight. */
const REST_READ_DURATION_SEC = 0.4;
/** How fast the curve follows the phone's tip, per second: steady enough to read, quick enough to feel. */
const TIP_FOLLOW_PER_SEC = 9;
/** How much a sideways sweep turns the ball's line, and the most it may, degrees. */
const SWEEP_SHARE = 0.32;
const WIDEST_LINE_DEG = 4.5;
/** How long before the release the swing is read over, seconds: the forward swing, and the wrist's last turn. */
const SWING_WINDOW_SEC = 0.6;
/** A tracked hand lets the ball go at its own speed, a little more: the fingers' last push. Seen in this share of the swing's frames, it counts. */
const HAND_SPEED_SHARE_NUMBER = 1.15;
const SEEN_SHARE_NUMBER = 0.5;
/** The approach's width the bowler may stand anywhere in, metres either side of the middle. */
export const WIDEST_SPOT_M = 0.42;

/** q's turn, as a rotation from prev to it, in the room's frame: radians a second about x, y and z. */
function turnRate(previous, next, deltaSec) {
  // r = next * conjugate(previous)
  const [ax, ay, az, aw] = [next.x, next.y, next.z, next.w];
  const [bx, by, bz, bw] = [-previous.x, -previous.y, -previous.z, previous.w];
  let x = aw * bx + ax * bw + ay * bz - az * by;
  let y = aw * by - ax * bz + ay * bw + az * bx;
  let z = aw * bz + ax * by - ay * bx + az * bw;
  let w = aw * bw - ax * bx - ay * by - az * bz;
  if (w < 0) [x, y, z, w] = [-x, -y, -z, -w];
  const sine = Math.hypot(x, y, z);
  if (sine < 1e-9 || deltaSec <= 0) return { x: 0, y: 0, z: 0 };
  const angleRad = 2 * Math.atan2(sine, w);
  const scale = angleRad / sine / deltaSec;
  return { x: x * scale, y: y * scale, z: z * scale };
}

/** The way the phone points, in the room: its own -z, turned. */
/**
 * How far the phone is tipped about the way it points, degrees, + with its right edge down (a clockwise tip, seen
 * from behind): how high its own +x stands in the room.
 */
function tipDegOf(q) {
  const rightUpShare = 2 * (q.x * q.y + q.z * q.w);
  return (-Math.asin(Math.max(-1, Math.min(1, rightUpShare))) * 180) / Math.PI;
}

/** A tip in degrees as a curve, -100 (hooks left) to 100 (hooks right). */
function curveOfTip(tipDeg) {
  const pastStillDeg = Math.sign(tipDeg) * Math.max(0, Math.abs(tipDeg) - STILL_TIP_DEG);
  return Math.max(-100, Math.min(100, (pastStillDeg / (FULL_TIP_DEG - STILL_TIP_DEG)) * 100));
}

function pointingOf(q) {
  return { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) };
}

/** A turn of angleRad about the room's x (forward swing positive), as a rotation. */
function swingRotation(angleRad, twistRad = 0) {
  // The phone pointing down along the arm, swung about x, then twisted about the arm.
  const half = angleRad / 2;
  const swing = { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) };
  // Pointing down: -z turned to -y is a quarter turn about +x... the arm hangs, so start from that.
  const hang = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
  const twistHalf = twistRad / 2;
  const twist = { x: 0, y: 0, z: Math.sin(twistHalf), w: Math.cos(twistHalf) };
  return multiply(multiply(swing, hang), twist);
}

function multiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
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
      const rate = rotation && previousRotation ? turnRate(previousRotation, rotation, deltaSec) : { x: 0, y: 0, z: 0 };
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
        recent.push({ sec: gripSec, rate, pointing, handVelocity });
        while (recent.length && recent[0].sec < gripSec - SWING_WINDOW_SEC) recent.shift();
      } else if (isGripped && !isHeld) {
        isGripped = false;
        released = { ...releaseOf(recent, gripSec), spinPct: curvePct };
      }
      if (!isGripped && player?.pointer) spotPct = Math.max(-100, Math.min(100, player.pointer.x * 100));
      if (!isGripped && isAiming && rotation) {
        const tipDeg = tipDegOf(rotation);
        if (restTipDeg === null) {
          restSec += deltaSec;
          restTipSumDeg += tipDeg;
          restReadingCount += 1;
          if (restSec >= REST_READ_DURATION_SEC) restTipDeg = restTipSumDeg / restReadingCount;
        } else {
          curvePct += (curveOfTip(tipDeg - restTipDeg) - curvePct) * (1 - Math.exp(-deltaSec * TIP_FOLLOW_PER_SEC));
        }
      }
      return { spotPct, curvePct, isGripped, player, released };
    },
  };
}

/** The throw, from the swing: its speed from the arm's fastest turn forward, its line from the sweep sideways as it came through. */
function releaseOf(recent, gripSec) {
  if (!recent.length) return { speedMPerSec: 0, angleDeg: 0, isFumble: true };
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
  const angleDeg = Math.max(-WIDEST_LINE_DEG, Math.min(WIDEST_LINE_DEG, ((Math.atan2(sweepRadPerSec, Math.max(1, swingRadPerSec)) * 180) / Math.PI) * SWEEP_SHARE));
  return { speedMPerSec, angleDeg, isFumble: speedMPerSec === 0 || gripSec < 0.25 };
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
  let keySpotSpeed = 0;
  let keyCurveSpeed = 0;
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
    const last = trail.filter((point) => nowMs - point.ms < 110);
    const first = last[0] ?? trail[trail.length - 1];
    const end = trail[trail.length - 1];
    const durationSec = Math.max(0.016, (end.ms - first.ms) / 1000);
    const upPxPerSec = (first.y - end.y) / durationSec;
    const acrossPxPerSec = (end.x - first.x) / durationSec;
    // Speed by how fast the hand flicks up, against the screen's size, so a phone and a laptop throw alike.
    const speedMPerSec = (upPxPerSec / Math.max(320, innerHeight)) * 3.2;
    // A curl at the end: the last stretch bends away from the line of the one before.
    const middle = trail[Math.max(0, trail.length - 8)];
    const earlier = trail[Math.max(0, trail.length - 16)];
    const bend = (end.x - middle.x) - (middle.x - earlier.x);
    const spinPct = Math.max(-100, Math.min(100, (bend / Math.max(240, innerWidth * 0.2)) * 260));
    const angleDeg = Math.max(-WIDEST_LINE_DEG, Math.min(WIDEST_LINE_DEG, (Math.atan2(acrossPxPerSec, Math.max(1, upPxPerSec)) * 180) / Math.PI * 0.4));
    released = { speedMPerSec, angleDeg, spinPct: Math.max(-100, Math.min(100, curvePct + spinPct)), isFumble: upPxPerSec < 120 };
    swingRad = 0;
  };
  const onKey = (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") keySpotSpeed = event.type === "keydown" ? -1 : 0;
    if (event.code === "ArrowRight" || event.code === "KeyD") keySpotSpeed = event.type === "keydown" ? 1 : 0;
    if (event.code === "KeyQ") keyCurveSpeed = event.type === "keydown" ? -1 : 0;
    if (event.code === "KeyE") keyCurveSpeed = event.type === "keydown" ? 1 : 0;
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
    read(_player, _heldButtons, deltaSec) {
      if (!isGripped) {
        spotPct = Math.max(-100, Math.min(100, spotPct + keySpotSpeed * 90 * deltaSec));
        curvePct = Math.max(-100, Math.min(100, curvePct + keyCurveSpeed * 120 * deltaSec));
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

/**
 * Every phone's held buttons, from the phone link: { heldButtons(seatIndex) }. Each phone is told what its buttons do
 * (both of its big ones hold the ball), and Zaisma's own pointer is hidden: the lane shows where the phone points.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  const held = new Map();
  if (!link) return { heldButtons: () => [], seats: () => [], buzz() {}, tellControls() {} };
  link.onMessage((seatIndex, channelName, text) => {
    if (channelName !== "motion" || typeof text !== "string" || !text.startsWith('{"type":"pad"')) return;
    try {
      const reading = JSON.parse(text);
      if (Array.isArray(reading.held_buttons)) held.set(seatIndex, reading.held_buttons.filter((name) => typeof name === "string"));
    } catch {
      // A reading that isn't one is dropped.
    }
  });
  link.hidePointer?.();
  const controls = JSON.stringify({ type: "set_controls", buttons: [{ button_name: "face_bottom", label: "Hold ball" }, { button_name: "face_right", label: "Hold ball" }, { button_name: "start", label: null }], has_look_stick: false });
  const told = new Set();
  return {
    heldButtons: (seatIndex) => held.get(seatIndex) ?? [],
    seats: () => link.seats().filter((seat) => seat.is_connected),
    /** Tells each phone that hasn't heard yet what its buttons do. */
    tellControls() {
      for (const seat of link.seats()) {
        if (!seat.is_connected || told.has(seat.seat_index)) continue;
        if (link.send(seat.seat_index, "control", controls)) told.add(seat.seat_index);
      }
    },
    /** A buzz in that phone's hand: strongPct 0 to 100, for durationMs. */
    buzz(seatIndex, durationMs, strongPct) {
      link.send(seatIndex, "control", JSON.stringify({ type: "rumble", duration_ms: Math.round(durationMs), strong_pct: Math.round(strongPct), weak_pct: Math.round(strongPct * 0.6) }));
    },
  };
}
