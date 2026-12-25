// Who holds the paddle, and how: a phone that is the paddle, or the mouse or a finger standing in. Each hand answers
// the same few things every frame: which way the paddle points, which way its face looks, how fast it's turning, and
// whether the ball was just dropped to serve. Whether the paddle meets the ball is the paddle's (paddle.js) and the
// rally's: the hand never says "hit".
//
// A phone is the paddle itself, never the hand holding it: its top is the paddle's tip and its screen is the face. The
// paddle on the court is turned exactly as the phone is turned, a tilt for a tilt. Where it is comes from the camera
// when Zaisma tracks the phone (its screen found in the camera's picture): held at the chest or out at arm's length,
// low or high, tucked in or across the body, the paddle is there. Without the camera the arm is worked out to hold it
// where it's turned. Held still, the phone's tremble is smoothed away; swung, nothing is held back.
//
// Ways are in the player's own frame, as they face the screen: x to their right, y up, z toward them.

/** The buttons that drop the ball to serve. */
const DROP_BUTTON_NAMES = ["face_bottom", "face_right"];
/** How long a phone's button is held before it drops the ball to serve: a thumb brushing the screen while the hand grips the phone doesn't serve. */
const HOLD_TO_SERVE_SEC = 0.3;
/**
 * The smoothing, a one euro filter on how the paddle is turned: held still it follows slowly enough that a hand's
 * tremble doesn't reach it, and the faster it turns the faster it follows, until a swing is followed at once.
 */
const REST_CUTOFF_PER_SEC = 1.2;
const CUTOFF_PER_SEC_PER_RAD_PER_SEC = 4;

const quaternionDot = (first, second) => first.x * second.x + first.y * second.y + first.z * second.z + first.w * second.w;
/** The turn share of the way from one rotation to the other (from, to), the short way round. */
function slerp(from, to, share) {
  let other = to;
  let cosineNumber = quaternionDot(from, to);
  if (cosineNumber < 0) {
    other = { x: -to.x, y: -to.y, z: -to.z, w: -to.w };
    cosineNumber = -cosineNumber;
  }
  if (cosineNumber > 0.9995) {
    const mixed = { x: from.x + (other.x - from.x) * share, y: from.y + (other.y - from.y) * share, z: from.z + (other.z - from.z) * share, w: from.w + (other.w - from.w) * share };
    const magnitudeNumber = Math.hypot(mixed.x, mixed.y, mixed.z, mixed.w);
    return { x: mixed.x / magnitudeNumber, y: mixed.y / magnitudeNumber, z: mixed.z / magnitudeNumber, w: mixed.w / magnitudeNumber };
  }
  const angleRad = Math.acos(cosineNumber);
  const fromWeightNumber = Math.sin((1 - share) * angleRad) / Math.sin(angleRad);
  const toWeightNumber = Math.sin(share * angleRad) / Math.sin(angleRad);
  return { x: from.x * fromWeightNumber + other.x * toWeightNumber, y: from.y * fromWeightNumber + other.y * toWeightNumber, z: from.z * fromWeightNumber + other.z * toWeightNumber, w: from.w * fromWeightNumber + other.w * toWeightNumber };
}

/** vector turned by rotation. */
function rotated(rotation, vector) {
  const twiceCrossX = 2 * (rotation.y * vector.z - rotation.z * vector.y);
  const twiceCrossY = 2 * (rotation.z * vector.x - rotation.x * vector.z);
  const twiceCrossZ = 2 * (rotation.x * vector.y - rotation.y * vector.x);
  return { x: vector.x + rotation.w * twiceCrossX + (rotation.y * twiceCrossZ - rotation.z * twiceCrossY), y: vector.y + rotation.w * twiceCrossY + (rotation.z * twiceCrossX - rotation.x * twiceCrossZ), z: vector.z + rotation.w * twiceCrossZ + (rotation.x * twiceCrossY - rotation.y * twiceCrossX) };
}

/** Where the motion body keeps each joint in positions_m, three numbers each: Zaisma's joint order. */
const SHOULDER_INDEX = { left: 4, right: 8 };
const ELBOW_INDEX = { left: 5, right: 9 };
const WRIST_INDEX = { left: 6, right: 10 };
const HAND_INDEX = { left: 7, right: 11 };
const jointOf = (positions, jointIndex) => ({ x: positions[jointIndex * 3], y: positions[jointIndex * 3 + 1], z: positions[jointIndex * 3 + 2] });
const distanceOf = (from, to) => Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);

/** How fast a steadied shoulder follows the camera's, a second. */
const SHOULDER_CUTOFF_PER_SEC = 3;
/**
 * The arm's length is the longest the camera saw lately: an arm reaching toward the camera looks short to it, so its
 * length is learned while it's across. It grows to a longer one at most this fast, metres a second (one picture the
 * camera got wrong moves it little), and comes down this slowly.
 */
const ARM_GROW_M_PER_SEC = 0.3;
const ARM_SETTLE_M_PER_SEC = 0.02;

/**
 * Where the hand holding a tracked phone is from its shoulder, as a share of the player's own arm (1 is the arm held
 * straight out), in the player's frame: or null when the camera isn't tracking the phone. steady (createReachSteadier)
 * holds the shoulder and the arm's length steady across frames: the camera's shoulder trembles picture to picture and
 * its bones change length, while the tracked phone itself is smooth, so the hand is the phone and what it's measured
 * from changes slowly.
 */
function handShareOf(player, handSide, steady = null, deltaSec = 0) {
  const tool = player?.tool ?? null;
  const positions = player?.body?.positions_m ?? null;
  if (!tool || !Array.isArray(positions) || positions.length < 36) return null;
  // The shoulder on the hand's own side of the body (x is the player's right): the camera now and then takes a person's
  // left for their right for a picture or two, and a hand measured from the far shoulder reaches out by the chest's width.
  const left = jointOf(positions, SHOULDER_INDEX.left);
  const right = jointOf(positions, SHOULDER_INDEX.right);
  const isSwapped = right.x < left.x;
  let shoulder = handSide === "right" ? (isSwapped ? left : right) : isSwapped ? right : left;
  const armSide = isSwapped ? (handSide === "right" ? "left" : "right") : handSide;
  const elbow = jointOf(positions, ELBOW_INDEX[armSide]);
  let armM = distanceOf(shoulder, elbow) + distanceOf(elbow, jointOf(positions, WRIST_INDEX[armSide]));
  if (!(armM > 0.2)) return null;
  if (steady) ({ shoulder, armM } = steady.take(shoulder, armM, deltaSec));
  const hand = steady ? tool.position_m : jointOf(positions, HAND_INDEX[handSide]);
  const share = { x: (hand.x - shoulder.x) / armM, y: (hand.y - shoulder.y) / armM, z: (hand.z - shoulder.z) / armM };
  if (![share.x, share.y, share.z].every(Number.isFinite)) return null;
  const magnitudeNumber = Math.hypot(share.x, share.y, share.z);
  return magnitudeNumber > 1.1 ? { x: (share.x / magnitudeNumber) * 1.1, y: (share.y / magnitudeNumber) * 1.1, z: (share.z / magnitudeNumber) * 1.1 } : share;
}

/**
 * The other hand must be this much nearer the tracked phone, metres, for this long, seconds, before the phone changes
 * hands: soon enough that passing it across is one move, long enough that a frame the camera got wrong never does.
 */
const HAND_SWITCH_MARGIN_M = 0.06;
const HAND_SWITCH_DURATION_SEC = 0.12;

/**
 * Which hand holds a tracked phone, by where the camera sees it: the hand nearest it, on that hand's own side of the
 * body (the camera now and then takes a person's left for their right). take(player, handSide, deltaSec) answers the
 * hand, or the one given while the camera doesn't see both the phone and the body. Zaisma's own guess (the hand that
 * moves with the phone) can settle on the wrong hand and stay there; the phone's place can't.
 */
function createHandSideReader() {
  let nearerSec = 0;
  return {
    take(player, handSide, deltaSec) {
      const tool = player?.tool ?? null;
      const positions = player?.body?.positions_m ?? null;
      if (!tool?.is_seen || !tool.position_m || !Array.isArray(positions) || positions.length < 36) return handSide;
      const isSwapped = jointOf(positions, SHOULDER_INDEX.right).x < jointOf(positions, SHOULDER_INDEX.left).x;
      const labelOf = (side) => (isSwapped ? (side === "right" ? "left" : "right") : side);
      const distanceToM = (side) => distanceOf(tool.position_m, jointOf(positions, HAND_INDEX[labelOf(side)]));
      const other = handSide === "right" ? "left" : "right";
      const isOtherNearer = distanceToM(other) + HAND_SWITCH_MARGIN_M < distanceToM(handSide);
      nearerSec = isOtherNearer ? nearerSec + Math.max(0, deltaSec) : 0;
      if (nearerSec < HAND_SWITCH_DURATION_SEC) return handSide;
      nearerSec = 0;
      return other;
    },
  };
}

/** A shoulder and an arm's length held steady across frames: take(shoulder, armM, deltaSec) -> the steadied pair. */
function createReachSteadier() {
  let shoulder = null;
  let armM = null;
  return {
    take(cameraShoulder, cameraArmM, deltaSec) {
      if (!shoulder || !(deltaSec > 0) || deltaSec > 0.5) {
        shoulder = { ...cameraShoulder };
        armM = armM ?? cameraArmM;
        return { shoulder: { ...shoulder }, armM };
      }
      const followShareNumber = 1 - Math.exp(-2 * Math.PI * SHOULDER_CUTOFF_PER_SEC * deltaSec);
      shoulder = { x: shoulder.x + (cameraShoulder.x - shoulder.x) * followShareNumber, y: shoulder.y + (cameraShoulder.y - shoulder.y) * followShareNumber, z: shoulder.z + (cameraShoulder.z - shoulder.z) * followShareNumber };
      armM = cameraArmM > armM ? Math.min(cameraArmM, armM + ARM_GROW_M_PER_SEC * deltaSec) : Math.max(cameraArmM, armM - ARM_SETTLE_M_PER_SEC * deltaSec);
      return { shoulder: { ...shoulder }, armM };
    },
  };
}

/** How fast the shoulder's height is followed, a second; how slowly a standing height learned too high comes down, metres a second; how sure the feet must be. */
const DUCK_CUTOFF_PER_SEC = 6;
const STANDING_SETTLE_M_PER_SEC = 0.01;
const FEET_MINIMUM_CONFIDENCE_PCT = 40;
const FEET_INDEXES = [14, 15, 19, 20];

/**
 * How far the player has ducked: their shoulders' drop from their own standing height, as a share of it (0 standing,
 * 0.4 down low), or null without a camera body whose feet it sees. take(player, deltaSec) once a frame. The standing
 * height is the highest they've been lately, so a tall player and a short one both stand at 0.
 */
function createDuckReader() {
  let heightM = null;
  let standingM = null;
  return {
    take(player, deltaSec) {
      const positions = player?.body?.positions_m ?? null;
      const confidences = player?.body?.confidences_pct ?? null;
      if (!Array.isArray(positions) || positions.length < 66 || !Array.isArray(confidences)) return null;
      if (Math.max(...FEET_INDEXES.map((index) => confidences[index] ?? 0)) < FEET_MINIMUM_CONFIDENCE_PCT) return null;
      const floorM = Math.min(...FEET_INDEXES.map((index) => positions[index * 3 + 1]));
      const shouldersM = (positions[SHOULDER_INDEX.left * 3 + 1] + positions[SHOULDER_INDEX.right * 3 + 1]) / 2 - floorM;
      if (!(shouldersM > 0.3)) return null;
      heightM = heightM === null || !(deltaSec > 0) ? shouldersM : heightM + (shouldersM - heightM) * (1 - Math.exp(-2 * Math.PI * DUCK_CUTOFF_PER_SEC * deltaSec));
      standingM = standingM === null ? heightM : Math.max(heightM, standingM - STANDING_SETTLE_M_PER_SEC * Math.max(0, deltaSec));
      return Math.max(0, Math.min(0.6, (standingM - heightM) / standingM));
    },
  };
}

/** The way the phone points, in the room: its top. */
const pointingOf = (rotation) => rotated(rotation, { x: 0, y: 0, z: -1 });
/** The way the phone's screen faces, in the room: the paddle's face. */
const faceOf = (rotation) => rotated(rotation, { x: 0, y: 1, z: 0 });

/** The turn from previous to next, in the room's frame: radians a second about x, y and z. */
function turnRate(previous, next, deltaSec) {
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

/** The turn from one way to the next, as radians a second about an axis (a vector). */
export function turnBetween(fromWay, toWay, deltaSec) {
  const axis = { x: fromWay.y * toWay.z - fromWay.z * toWay.y, y: fromWay.z * toWay.x - fromWay.x * toWay.z, z: fromWay.x * toWay.y - fromWay.y * toWay.x };
  const sineNumber = Math.hypot(axis.x, axis.y, axis.z);
  if (sineNumber < 1e-9 || deltaSec <= 0) return { x: 0, y: 0, z: 0 };
  const angleRad = Math.atan2(sineNumber, fromWay.x * toWay.x + fromWay.y * toWay.y + fromWay.z * toWay.z);
  const scaleNumber = angleRad / sineNumber / deltaSec;
  return { x: axis.x * scaleNumber, y: axis.y * scaleNumber, z: axis.z * scaleNumber };
}

/** A paddle's way from a heading and a pitch: heading 0 points right, a quarter turn straight ahead, a half turn left. */
export function wayOf(headingRad, pitchRad) {
  return { x: Math.cos(pitchRad) * Math.cos(headingRad), y: Math.sin(pitchRad), z: -Math.cos(pitchRad) * Math.sin(headingRad) };
}

/** A face for a paddle pointing along way with no phone to say: looking down the court, tilted up a touch. */
export function faceFacingForward(way) {
  const forward = { x: 0, y: 0.2, z: -1 };
  const alongNumber = forward.x * way.x + forward.y * way.y + forward.z * way.z;
  let face = { x: forward.x - way.x * alongNumber, y: forward.y - way.y * alongNumber, z: forward.z - way.z * alongNumber };
  let magnitudeNumber = Math.hypot(face.x, face.y, face.z);
  if (magnitudeNumber < 1e-3) {
    face = { x: 0, y: 1, z: 0 };
    magnitudeNumber = 1;
  }
  return { x: face.x / magnitudeNumber, y: face.y / magnitudeNumber, z: face.z / magnitudeNumber };
}

/**
 * One phone's paddle. read(player, heldButtons, deltaSec) once a frame with that phone's motion player and the buttons
 * it holds; answers { way, face, turnRadPerSec, isDropPressed, handSide, handShare, duckShare }: where the paddle's tip points and
 * its face looks, how fast it turns, true on the frame the drop button has been held long enough (HOLD_TO_SERVE_SEC), the hand the phone is in, and where
 * that hand is (handShareOf) while the camera tracks the phone, else null, and how far the player has ducked
 * (createDuckReader), or null without a camera body.
 */
export function createPhoneHand() {
  let rotation = null;
  let previousRaw = null;
  let turnRadPerSec = { x: 0, y: 0, z: 0 };
  let heldSec = 0;
  let handSide = "right";
  const reach = createReachSteadier();
  const sideReader = createHandSideReader();
  const duck = createDuckReader();
  const phoneHand = {
    kind: "phone",
    /** The motion player this phone's hand last read: their body as the camera sees it, or null. For drawing them. */
    lastPlayer: null,
    read(player, heldButtons, deltaSec) {
      phoneHand.lastPlayer = player;
      const hand = player?.right_hand ?? player?.left_hand ?? null;
      const raw = hand?.rotation ?? null;
      // Where the camera sees the phone, the hand nearest it holds it; else Zaisma's guess.
      if (player?.tool?.is_seen) handSide = sideReader.take(player, handSide, deltaSec);
      else if (player?.remote_hand_side === "left" || player?.remote_hand_side === "right") handSide = player.remote_hand_side;
      if (raw) {
        const given = hand.turn_rate_rad_per_sec;
        turnRadPerSec = given && Number.isFinite(given.x) ? { ...given } : previousRaw ? turnRate(previousRaw, raw, deltaSec) : { x: 0, y: 0, z: 0 };
        const speedRadPerSec = Math.hypot(turnRadPerSec.x, turnRadPerSec.y, turnRadPerSec.z);
        const cutoffPerSec = REST_CUTOFF_PER_SEC + speedRadPerSec * CUTOFF_PER_SEC_PER_RAD_PER_SEC;
        const shareNumber = 1 - Math.exp(-2 * Math.PI * cutoffPerSec * Math.max(deltaSec, 1e-3));
        rotation = rotation ? slerp(rotation, raw, shareNumber) : { ...raw };
      } else turnRadPerSec = { x: 0, y: 0, z: 0 };
      previousRaw = raw;
      const isHeld = DROP_BUTTON_NAMES.some((name) => heldButtons.includes(name));
      const wasHeldLongEnough = heldSec >= HOLD_TO_SERVE_SEC;
      heldSec = isHeld ? heldSec + Math.max(deltaSec, 0) : 0;
      const isDropPressed = !wasHeldLongEnough && heldSec >= HOLD_TO_SERVE_SEC;
      const way = rotation ? pointingOf(rotation) : wayOf(1.1, 0.5);
      const face = rotation ? faceOf(rotation) : faceFacingForward(way);
      return { way, face, turnRadPerSec, isDropPressed, handSide, handShare: handShareOf(player, handSide, reach, deltaSec), duckShare: duck.take(player, deltaSec) };
    },
  };
  return phoneHand;
}

/**
 * Every phone's held buttons, from the phone link: { heldButtons(seatIndex), seats(), tellControls(), buzz() }. Each
 * phone is told its big button drops the ball to serve, and Zaisma's own pointer is hidden.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  const held = new Map();
  const pauseListeners = new Set();
  if (!link) return { heldButtons: () => [], seats: () => [], buzz() {}, tellControls() {}, onPause: () => () => {} };
  link.onMessage((seatIndex, channelName, text) => {
    if (channelName !== "motion" || typeof text !== "string" || !text.includes('"pad"')) return;
    try {
      const reading = JSON.parse(text);
      if (reading.type !== "pad" || !Array.isArray(reading.held_buttons)) return;
      const names = reading.held_buttons.filter((name) => typeof name === "string");
      const wasPauseHeld = (held.get(seatIndex) ?? []).includes("start");
      held.set(seatIndex, names);
      if (names.includes("start") && !wasPauseHeld) for (const listener of pauseListeners) listener(seatIndex);
    } catch {
      // A reading that isn't one is dropped.
    }
  });
  const controls = JSON.stringify({ type: "set_controls", buttons: [{ button_name: "face_bottom", label: "Hold to drop" }, { button_name: "face_right", label: "Hold to drop" }, { button_name: "start", label: "Pause" }], has_look_stick: false, grip: "paddle" });
  const told = new Set();
  return {
    heldButtons: (seatIndex) => held.get(seatIndex) ?? [],
    /** Calls listener(seatIndex) each time a phone presses Pause; answers a function that stops it. */
    onPause(listener) {
      pauseListeners.add(listener);
      return () => pauseListeners.delete(listener);
    },
    seats: () => link.seats().filter((seat) => seat.is_connected),
    tellControls() {
      for (const seat of link.seats()) {
        // A phone that has gone is forgotten: the next one in its seat is told too.
        if (!seat.is_connected) told.delete(seat.seat_index);
        if (!seat.is_connected || told.has(seat.seat_index)) continue;
        if (link.send(seat.seat_index, "control", controls)) told.add(seat.seat_index);
      }
    },
    buzz(seatIndex, durationMs, strongPct) {
      link.send(seatIndex, "control", JSON.stringify({ type: "rumble", duration_ms: Math.round(durationMs), strong_pct: Math.round(strongPct), weak_pct: Math.round(strongPct * 0.6) }));
    },
  };
}
