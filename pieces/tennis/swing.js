// Who swings, and how: a phone held like the racket's grip, or the mouse or a finger standing in. Each hand answers the
// same few things every frame (which way the racket points, so the player's arm follows it) and, when it happens, a
// swing: how hard, which way across, low to high or high to low, and when it peaked. The rally (rally.js) decides
// whether it met the ball. A press of the big button tosses the ball to serve.
//
// A phone: hold it like the grip, the top as the racket's head. Swing it as a racket, forehand or backhand; the
// harder the swing, the faster the ball. When it's met says where it goes: early pulls it across, late pushes it out,
// in time sends it down the middle. Brushing up the back of the ball (low to high) gives topspin, which dips it into
// the court; high to low slices it. The phone's own turn says all of it, so it plays without a camera. Where the camera
// tracks the phone too, the swing is the arm's: a wrist flicked fast turns the phone as fast as a full swing does, but
// barely moves the hand, so the racket's speed is held to what the hand's own speed can give it, and its rise is the hand's.

/** The buttons that toss the ball to serve. */
const TOSS_BUTTON_NAMES = ["face_bottom", "face_right"];
/** How long a phone's button is held before it tosses: a thumb brushing the screen while the hand grips the phone doesn't serve. */
const HOLD_TO_SERVE_SEC = 0.3;
/** A turn this fast, radians a second, starts a swing; it's over when it slows under the end share of its fastest. */
const SWING_START_RAD_PER_SEC = 4.5;
const SWING_END_SHARE = 0.55;
/** Two swings this close, seconds, are one: a follow-through and a wobble back aren't a second swing. */
const SWING_COOLDOWN_SEC = 0.35;
/** How the racket's head rising through the swing reads as lift: this much a second (of the way it points, rising) is all of it. */
const FULL_LIFT_PER_SEC = 1.5;
/**
 * A tracked hand's speed, metres a second, against the phone's turn: the racket swings at most this many radians a
 * second for each metre a second the hand moves. A full swing moves the hand about 7 metres a second and turns the
 * phone about 20 radians a second; a flick of the wrist turns it as fast with the hand under 2.
 */
const TURN_PER_HAND_SPEED_RAD_PER_M = 3;
/** A tracked hand rising this fast, metres a second, is all of the lift. */
const FULL_HAND_LIFT_M_PER_SEC = 3;
/** The share of a swing's frames the camera must see the phone in for the hand to count. */
const SEEN_SHARE_NUMBER = 0.5;

/** q's turn, as a rotation from previous to next, in the room's frame: radians a second about x, y and z. */
function turnRate(previous, next, deltaSec) {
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
export function pointingOf(q) {
  return { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) };
}

/**
 * Finds swings in a stream of turns: feed(rate, pointing, deltaSec) each frame, and it answers a swing once, as it
 * ends: { peakRadPerSec, peakAgoSec, sweepSign, liftShare, isOverhead }. sweepSign is +1 for a swing that crosses
 * right to left (a right hand's forehand) and -1 left to right; liftShare runs from -1 (high to low) to 1.
 */
function createSwingFinder() {
  let swing = null;
  let cooldownSec = 0;
  let previousPointingY = null;
  return {
    feed(rate, pointing, deltaSec, handVelocity = null) {
      const speed = Math.hypot(rate.x, rate.y, rate.z);
      const riseMPerSec = previousPointingY === null || deltaSec <= 0 ? 0 : (pointing.y - previousPointingY) / deltaSec;
      previousPointingY = pointing.y;
      cooldownSec = Math.max(0, cooldownSec - deltaSec);
      if (!swing) {
        if (speed >= SWING_START_RAD_PER_SEC && cooldownSec === 0) swing = { peakRadPerSec: speed, sinceSec: 0, peakAtSec: 0, sweepSum: 0, liftSum: 0, sampleCount: 0, startPointingY: pointing.y, peakHandMPerSec: 0, handLiftSum: 0, seenCount: 0 };
        else return null;
      }
      swing.sinceSec += deltaSec;
      if (speed > swing.peakRadPerSec) {
        swing.peakRadPerSec = speed;
        swing.peakAtSec = swing.sinceSec;
      }
      swing.sweepSum += rate.y;
      swing.liftSum += riseMPerSec;
      swing.sampleCount += 1;
      if (handVelocity) {
        swing.peakHandMPerSec = Math.max(swing.peakHandMPerSec, Math.hypot(handVelocity.x, handVelocity.y, handVelocity.z));
        swing.handLiftSum += handVelocity.y;
        swing.seenCount += 1;
      }
      if (speed < swing.peakRadPerSec * SWING_END_SHARE || swing.sinceSec > 0.7) {
        const done = swing;
        swing = null;
        cooldownSec = SWING_COOLDOWN_SEC;
        const isArmSeen = done.seenCount >= done.sampleCount * SEEN_SHARE_NUMBER;
        const liftShareNumber = isArmSeen ? (done.handLiftSum / done.seenCount) / FULL_HAND_LIFT_M_PER_SEC : done.liftSum / Math.max(1, done.sampleCount) / FULL_LIFT_PER_SEC;
        return {
          peakRadPerSec: isArmSeen ? Math.min(done.peakRadPerSec, done.peakHandMPerSec * TURN_PER_HAND_SPEED_RAD_PER_M) : done.peakRadPerSec,
          peakAgoSec: done.sinceSec - done.peakAtSec,
          sweepSign: done.sweepSum >= 0 ? 1 : -1,
          liftShare: Math.max(-1, Math.min(1, liftShareNumber)),
          // Racket up above the head as it started, and coming down: a serve or a smash.
          isOverhead: done.startPointingY > 0.45,
        };
      }
      return null;
    },
  };
}

/**
 * One phone's hand. read(player, heldButtons, deltaSec) once a frame with that phone's motion player and the buttons
 * it holds; answers { pointing, swing, isTossPressed } where swing is a swing that just ended (or null) and
 * isTossPressed is true on the frame the button has been held long enough (HOLD_TO_SERVE_SEC).
 */
export function createPhoneHand() {
  let previousRotation = null;
  let heldSec = 0;
  const finder = createSwingFinder();
  let pointing = { x: 0.3, y: -0.3, z: -0.9 };
  return {
    kind: "phone",
    read(player, heldButtons, deltaSec) {
      const rotation = player?.right_hand?.rotation ?? null;
      let swing = null;
      if (rotation) {
        pointing = pointingOf(rotation);
        const tool = player?.tool ?? null;
        const handVelocity = tool?.is_seen && tool.velocity_m_per_sec && Number.isFinite(tool.velocity_m_per_sec.x) ? tool.velocity_m_per_sec : null;
        if (previousRotation) swing = finder.feed(turnRate(previousRotation, rotation, deltaSec), pointing, deltaSec, handVelocity);
      }
      previousRotation = rotation;
      const isHeld = TOSS_BUTTON_NAMES.some((name) => heldButtons.includes(name));
      const wasHeldLongEnough = heldSec >= HOLD_TO_SERVE_SEC;
      heldSec = isHeld ? heldSec + Math.max(deltaSec, 0) : 0;
      const isTossPressed = !wasHeldLongEnough && heldSec >= HOLD_TO_SERVE_SEC;
      return { pointing, swing, isTossPressed };
    },
  };
}

/** A swing's arc for a hand with no phone, as the racket's pointing over its share 0 to 1: back, through, across. */
function cannedPointing(share, sweepSign, isOverhead) {
  if (isOverhead) {
    const angle = -0.6 + share * 2.6;
    return { x: 0.25, y: Math.cos(angle) * 0.9, z: -Math.sin(angle) * 0.9 };
  }
  const angle = (-1.3 + share * 2.8) * sweepSign;
  const rise = -0.35 + share * 0.7;
  return { x: Math.cos(angle) * sweepSign, y: rise, z: -Math.sin(angle) * Math.abs(sweepSign) - 0.15 };
}

/**
 * The mouse or a finger in the phone's place: swipe across the screen to swing, right to left for a forehand; the
 * faster the swipe, the harder. Swiping up as it crosses gives topspin, down slices. A tap or a click tosses the ball
 * to serve, then swipe as it comes down. Space swings too, and serves. It draws an arm a swinging phone would.
 */
export function createPointerHand(element) {
  let trail = [];
  let isDown = false;
  let downAt = null;
  let swing = null;
  let isTossPressed = false;
  let armSec = null;
  let armSign = 1;
  let armOverhead = false;
  const onDown = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined || event.button > 0) return;
    isDown = true;
    downAt = { x: event.clientX, y: event.clientY, ms: performance.now() };
    trail = [downAt];
  };
  const onMove = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined) return;
    const point = { x: event.clientX, y: event.clientY, ms: performance.now() };
    trail.push(point);
    while (trail.length > 2 && point.ms - trail[0].ms > 160) trail.shift();
    const first = trail[0];
    const durationSec = Math.max(0.016, (point.ms - first.ms) / 1000);
    const acrossPxPerSec = (point.x - first.x) / durationSec;
    const upPxPerSec = (first.y - point.y) / durationSec;
    const screenPx = Math.max(320, Math.min(innerWidth, 1400));
    // A swipe of half the screen in a tenth of a second is a hard swing.
    const rateRadPerSec = (Math.abs(acrossPxPerSec) / screenPx) * 2.6;
    if (!swing && armSec === null && rateRadPerSec > 7 && Math.abs(point.x - first.x) > screenPx * 0.12) {
      const sweepSign = acrossPxPerSec < 0 ? 1 : -1;
      swing = { peakRadPerSec: Math.min(26, rateRadPerSec), peakAgoSec: 0, sweepSign, liftShare: Math.max(-1, Math.min(1, (upPxPerSec / Math.max(1, Math.abs(acrossPxPerSec))) * 1.4)), isOverhead: false };
      armSec = 0;
      armSign = sweepSign;
      armOverhead = false;
      trail = [point];
    }
  };
  const onUp = (event) => {
    if (event.zaismaPhoneSeatIndex !== undefined || !isDown) return;
    isDown = false;
    // A tap: little movement, quickly.
    if (downAt && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) < 14 && performance.now() - downAt.ms < 350) isTossPressed = true;
  };
  const onKey = (event) => {
    if (event.code !== "Space" || event.repeat) return;
    event.preventDefault();
    // Space: tosses when serving, and swings: the rally takes whichever it's waiting for.
    isTossPressed = true;
    if (armSec === null) {
      swing = { peakRadPerSec: 15, peakAgoSec: 0, sweepSign: 1, liftShare: 0.4, isOverhead: false, isFromKey: true };
      armSec = 0;
      armSign = 1;
    }
  };
  element.addEventListener("pointerdown", onDown);
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  addEventListener("keydown", onKey);
  return {
    kind: "pointer",
    read(_player, _heldButtons, deltaSec) {
      let pointing = { x: 0.35, y: -0.25, z: -0.9 };
      if (armSec !== null) {
        armSec += deltaSec;
        const share = Math.min(1, armSec / 0.32);
        pointing = cannedPointing(share, armSign, armOverhead);
        if (armSec > 0.45) armSec = null;
      }
      const answer = { pointing, swing, isTossPressed };
      swing = null;
      isTossPressed = false;
      return answer;
    },
    /** Swings the drawn arm overhead, for a serve the rally made from a swing. */
    showOverhead() {
      armOverhead = true;
    },
    stop() {
      element.removeEventListener("pointerdown", onDown);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      removeEventListener("keydown", onKey);
    },
  };
}

/** A rival's arm, swung by the rally when it hits: { pointing } each frame, and swingNow(sweepSign, isOverhead). */
export function createRivalArm() {
  let armSec = null;
  let armSign = 1;
  let armOverhead = false;
  return {
    read(deltaSec) {
      if (armSec === null) return { pointing: { x: 0.35, y: -0.25, z: -0.9 } };
      armSec += deltaSec;
      const pointing = cannedPointing(Math.min(1, armSec / 0.3), armSign, armOverhead);
      if (armSec > 0.45) armSec = null;
      return { pointing };
    },
    /** Starts a swing that peaks in leadSec. */
    swingNow(sweepSign, isOverhead = false) {
      armSec = 0;
      armSign = sweepSign;
      armOverhead = isOverhead;
    },
  };
}

/**
 * Every phone's held buttons, from the phone link: { heldButtons(seatIndex), seats(), tellControls(), buzz() }. Each
 * phone is told its big button serves, and Zaisma's own pointer is hidden.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  const held = new Map();
  if (!link) return { heldButtons: () => [], seats: () => [], buzz() {}, tellControls() {} };
  link.onMessage((seatIndex, channelName, text) => {
    if (channelName !== "motion" || typeof text !== "string" || !text.includes('"pad"')) return;
    try {
      const reading = JSON.parse(text);
      if (reading.type === "pad" && Array.isArray(reading.held_buttons)) held.set(seatIndex, reading.held_buttons.filter((name) => typeof name === "string"));
    } catch {
      // A reading that isn't one is dropped.
    }
  });
  const controls = JSON.stringify({ type: "set_controls", buttons: [{ button_name: "face_bottom", label: "Hold to toss" }, { button_name: "face_right", label: "Hold to toss" }, { button_name: "start", label: null }], has_look_stick: false });
  const told = new Set();
  return {
    heldButtons: (seatIndex) => held.get(seatIndex) ?? [],
    seats: () => link.seats().filter((seat) => seat.is_connected),
    tellControls() {
      for (const seat of link.seats()) {
        if (!seat.is_connected || told.has(seat.seat_index)) continue;
        if (link.send(seat.seat_index, "control", controls)) told.add(seat.seat_index);
      }
    },
    buzz(seatIndex, durationMs, strongPct) {
      link.send(seatIndex, "control", JSON.stringify({ type: "rumble", duration_ms: Math.round(durationMs), strong_pct: Math.round(strongPct), weak_pct: Math.round(strongPct * 0.6) }));
    },
  };
}
