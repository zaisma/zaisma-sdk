// Everything a player does besides the sword: where they stand, a sidestep out of a cut's line, and the heavy button.
// With the camera, the body does it itself: a real step toward the screen is a step in, a real step to the side a
// sidestep, and the phone held as a remote has the heavy button on its trigger. Without one, the keys, a gamepad or
// the touch screen do the same through the input piece: forward and back step, left and right sidestep, and a button
// charges the heavy cut.
//
// On a couch, the keys, the mouse, the touch screen and the first controller pressed are the first player's; each
// controller pressed after it, and each phone held as one, sits a guest down (the input piece's couch), who fights
// the first player in split screen (main.js).
import { createCouch, createInput } from "./pieces/@zaisma/input/index.js";
import { cameraActions } from "./pieces/@zaisma/camera/index.js";

/** How far from the middle a fighter stands within reach, as the rules start it (fight.js engageDistanceM / 2). */
const START_PLACE_M = 0.45;
/** A real step (or a lean) counts this much more on the line, and one to the side this much: a laptop's camera sees a
 * player from the waist up a step or two from the screen, so there's little room to step in. */
const BODY_STEP_GAIN_NUMBER = 2.4;
const BODY_SIDESTEP_GAIN_NUMBER = 1.6;
/** How quickly the body's resting place settles, per second: fast while the fighters walk in, slowly while they fight,
 * so wherever the player ends up standing becomes where they stand easy. */
const BODY_REST_RATE_PER_SEC = 3;
const BODY_FIGHTING_REST_RATE_PER_SEC = 0.25;
/** The upper body the footwork reads (the chest, in a fitted body's joints: motion/tracker/core.js), the shoulders that
 * measure it, and the joints that must be seen to trust it: head and shoulders, percent sure. Near the screen the hips
 * leave the picture, so they aren't asked for. */
const CHEST_INDEX = 1;
const LEFT_SHOULDER_INDEX = 4;
const RIGHT_SHOULDER_INDEX = 8;
const UPPER_BODY_INDEXES = [2, LEFT_SHOULDER_INDEX, RIGHT_SHOULDER_INDEX];
const SEEN_CONFIDENCE_PCT = 40;
/** The footwork's steadying: a still body barely moves its fighter (the slowest it follows, per second), a moving one
 * follows at once (how much each metre a second of movement quickens it); and a shift smaller than this is no step. */
const BODY_STILL_FOLLOW_HZ = 1.2;
const BODY_MOVING_FOLLOW_PER_M_PER_SEC = 12;
const BODY_DEAD_ZONE_M = 0.03;
/** Keys and sticks: how fast a held direction steps, metres a second, and how far a sidestep goes, metres. */
const KEY_STEP_SPEED_M_PER_SEC = 1.4;
/**
 * A lunge: the chest surging toward the screen faster than this is one, and stays one this long after it slows, so
 * the fighter darts in with the body instead of stepping with its weight (fight.js). While it lasts the chest is read
 * as it is, unsteadied, and where the player stands easy holds still.
 */
const LUNGE_START_M_PER_SEC = 0.9;
const LUNGE_HOLD_SEC = 0.3;
/** And it must have carried the chest this far toward the screen within LUNGE_WINDOW_SEC: the camera's sense of depth
 * trembles a few centimetres picture to picture, fast but never far. */
const LUNGE_START_DISTANCE_M = 0.1;
const LUNGE_WINDOW_SEC = 0.25;
const KEY_SIDESTEP_M = 0.3;

/** A controller's button pressed this far, percent, claims it for the first player. */
const CLAIM_PRESS_PCT = 50;
const pressedPctOf = (button) => 100 * Math.min(1, typeof button === "number" ? button : Math.max(Number(button?.value) || 0, button?.pressed ? 1 : 0));
const readAllPads = () => (typeof navigator === "object" && typeof navigator.getGamepads === "function" ? [...navigator.getGamepads()].filter((pad) => pad && pad.connected !== false) : []);

/**
 * The footwork from the keys or a stick, for the rules: forward and back step in and out, left and right sidestep.
 * Answers { read(input, deltaSec, isWalkingIn), restart() }.
 */
function createStickFootwork() {
  let keyPlaceM = START_PLACE_M;
  return {
    read(input, deltaSec, isWalkingIn) {
      if (isWalkingIn) keyPlaceM = START_PLACE_M;
      keyPlaceM -= input.move.y * KEY_STEP_SPEED_M_PER_SEC * deltaSec;
      keyPlaceM = Math.min(1, Math.max(0.2, keyPlaceM));
      return { wantedPlaceM: keyPlaceM, sideM: input.move.x * KEY_SIDESTEP_M, isCharging: input.isHeld("heavy"), isLunging: false };
    },
    restart() {
      keyPlaceM = START_PLACE_M;
    },
  };
}

/** A guest's controls on the couch: their footwork and heavy button from their own controller or phone. */
export function createGuestControls(input) {
  const footwork = createStickFootwork();
  return {
    input,
    /** What the guest wants this frame, for the rules (fight.setIntent); their input is updated by the couch. */
    read: (deltaSec, isWalkingIn) => footwork.read(input, deltaSec, isWalkingIn),
    restart: () => footwork.restart(),
  };
}

/**
 * Starts the controls on the page. Answers { read(deltaSec, player, isWalkingIn), input, couch, walk(), restart(),
 * stop() }: couch is the input piece's, where guests sit down.
 */
export function createControls() {
  const actions = {
      // A guest's press to fight, on their half of the screen.
      join: { keys: ["Enter"], gamepadButtons: ["face_bottom", "start"], touchReachKind: "not_needed", hintLabel: "Play" },
      heavy: { mouseButtons: ["right"], keys: ["ShiftLeft", "ShiftRight"], gamepadButtons: ["face_right", "right_trigger"], touchLabel: "Heavy", hintLabel: "Heavy cut" },
      // The courtyard's camera (lobby.js) zooms with these: on a phone by a pinch, and its shoulder lock isn't used.
      ...Object.fromEntries(Object.entries(cameraActions()).map(([actionName, binding]) => [actionName, { ...binding, touchReachKind: actionName === "shoulderLock" ? "not_needed" : "own_control" }])),
  };
  // The first player's controller: the first pressed, kept by what it is while it's away.
  let leadPad = null;
  const isLeadPad = (pad) => leadPad !== null && pad.id === leadPad.id && pad.index === leadPad.index;
  // The phone held as the sword, while it's a controller for walking the courtyard (setPhoneWalking): the first player's too.
  let isPhoneWalking = false;
  const walkingPhonePads = () => {
    if (!isPhoneWalking) return [];
    const phones = window.zaismaPhoneLink?.seats?.() ?? [];
    return phones.filter((phone) => phone.is_connected && phone.phone_role === "remote").map((phone) => couch.phonePad(phone.seat_index)).filter(Boolean);
  };
  const input = createInput({
    actions,
    readGamepads: () => [...readAllPads().filter(isLeadPad), ...walkingPhonePads()],
    // In a fight the mouse is the sword (pointer.js), so it never turns a view; the courtyard's camera takes it while
    // the player walks there, and gives it back.
    settings: { mouseLookMode: "off" },
  });
  const couch = createCouch({ actions, seatDeviceKinds: ["gamepad", "phone"], readGamepads: () => readAllPads().filter((pad) => !isLeadPad(pad)), settings: { maximumSeatCount: 1, phoneRemoteSeatsEnabled: false } });
  const footwork = createStickFootwork();
  let updatedMs = -1;
  /** Once a frame: the first player's input, the first controller claimed, and the couch's guests. */
  function update() {
    const nowMs = performance.now();
    if (nowMs === updatedMs) return;
    updatedMs = nowMs;
    const pads = readAllPads();
    if (leadPad === null) {
      // The first controller pressed is the first player's, while no guest sits at one: after that, each is a guest's.
      const pressed = couch.seats.some((seat) => seat.seatDeviceKind === "gamepad") ? null : pads.find((pad) => [...pad.buttons].some((button) => pressedPctOf(button) >= CLAIM_PRESS_PCT));
      if (pressed) leadPad = { id: pressed.id, index: pressed.index };
    } else if (!pads.some(isLeadPad)) {
      // The first player's controller came back in another place: it's found by what it is, before a guest's could be.
      const again = pads.find((pad) => pad.id === leadPad.id && !pads.some((other) => other.index === leadPad.index));
      if (again) leadPad = { id: again.id, index: again.index };
    }
    input.update(nowMs);
    couch.update(nowMs);
  }
  let bodyRestZM = null;
  let bodyRestXM = null;
  /** What the body last said, kept while the camera loses the player for a moment. */
  let lastBodyIntent = null;
  /** The shoulders' width as the camera measured it with the player standing easy: the camera's sense of distance
   * slips when the player comes near and leaves its picture, but the body's own size doesn't change, so everything it
   * says is scaled back by it. */
  let restShoulderM = null;
  const chestFilter = { xM: null, zM: null, lastXM: null, lastZM: null, speedMPerSec: 0 };
  /** The chest's speed toward the screen, lightly steadied, metres a second; and how long the lunge has left. */
  const lunge = { lastZM: null, forwardMPerSec: 0, leftSec: 0, clockSec: 0, recentZs: [] };
  const stopMenu = (event) => event.preventDefault();
  document.addEventListener("contextmenu", stopMenu);

  return {
    /**
     * What the player wants this frame. player is zaismaMotion's player, or null with none. isWalkingIn is true while
     * the fighters walk to their marks, when the body's resting place is found. Answers { wantedPlaceM, sideM,
     * isCharging, isLunging }, for the rules (fight.setIntent).
     */
    read(deltaSec, player, isWalkingIn) {
      update();
      const isCharging = input.isHeld("heavy");
      const body = player?.body ?? null;
      const jointOf = (jointIndex) => [0, 1, 2].map((axisIndex) => body?.positions_m?.[jointIndex * 3 + axisIndex]);
      const shoulderM = body ? Math.hypot(...jointOf(LEFT_SHOULDER_INDEX).map((leftM, axisIndex) => leftM - jointOf(RIGHT_SHOULDER_INDEX)[axisIndex])) : NaN;
      const isUpperBodySeen = Boolean(body) && UPPER_BODY_INDEXES.every((jointIndex) => (body.confidences_pct?.[jointIndex] ?? 0) >= SEEN_CONFIDENCE_PCT) && shoulderM > 0.05;
      if (isUpperBodySeen && isWalkingIn) restShoulderM = restShoulderM === null ? shoulderM : restShoulderM + (shoulderM - restShoulderM) * Math.min(1, BODY_REST_RATE_PER_SEC * deltaSec);
      // The chest, scaled back to the body's own size, then steadied: still when the body is, quick when it moves.
      const sizeShareNumber = restShoulderM !== null && shoulderM > 0.05 ? restShoulderM / shoulderM : 1;
      const [rawChestXM, , rawChestZM] = jointOf(CHEST_INDEX);
      let chestXPositionM = rawChestXM * sizeShareNumber;
      let chestZPositionM = rawChestZM * sizeShareNumber;
      const unsteadiedChestZPositionM = chestZPositionM;
      if (isUpperBodySeen && Number.isFinite(unsteadiedChestZPositionM) && deltaSec > 0) {
        const forwardMPerSec = lunge.lastZM === null ? 0 : (lunge.lastZM - unsteadiedChestZPositionM) / deltaSec;
        lunge.lastZM = unsteadiedChestZPositionM;
        lunge.forwardMPerSec += (forwardMPerSec - lunge.forwardMPerSec) * Math.min(1, 25 * deltaSec);
        lunge.clockSec += deltaSec;
        lunge.recentZs.push({ atSec: lunge.clockSec, zM: unsteadiedChestZPositionM });
        while (lunge.recentZs.length && lunge.recentZs[0].atSec < lunge.clockSec - LUNGE_WINDOW_SEC) lunge.recentZs.shift();
        const surgedM = Math.max(...lunge.recentZs.map((recent) => recent.zM)) - unsteadiedChestZPositionM;
        const isSurging = !isWalkingIn && lunge.forwardMPerSec >= LUNGE_START_M_PER_SEC && surgedM >= LUNGE_START_DISTANCE_M;
        lunge.leftSec = isSurging ? LUNGE_HOLD_SEC : Math.max(0, lunge.leftSec - deltaSec);
      }
      const isLunging = lunge.leftSec > 0;
      if (isUpperBodySeen && Number.isFinite(chestXPositionM) && Number.isFinite(chestZPositionM)) {
        if (chestFilter.xM === null) Object.assign(chestFilter, { xM: chestXPositionM, zM: chestZPositionM });
        const movedMPerSec = deltaSec > 0 ? Math.hypot(chestXPositionM - chestFilter.xM, chestZPositionM - chestFilter.zM) / deltaSec : 0;
        chestFilter.speedMPerSec += (movedMPerSec - chestFilter.speedMPerSec) * Math.min(1, 8 * deltaSec);
        const followShareNumber = 1 - Math.exp(-(BODY_STILL_FOLLOW_HZ + BODY_MOVING_FOLLOW_PER_M_PER_SEC * chestFilter.speedMPerSec) * deltaSec);
        chestFilter.xM += (chestXPositionM - chestFilter.xM) * followShareNumber;
        chestFilter.zM = isLunging ? chestZPositionM : chestFilter.zM + (chestZPositionM - chestFilter.zM) * followShareNumber;
        [chestXPositionM, chestZPositionM] = [chestFilter.xM, chestFilter.zM];
      }
      if (isUpperBodySeen && Number.isFinite(chestZPositionM) && Number.isFinite(chestXPositionM)) {
        // The body: how far the player's chest is from where they stand easy; toward the screen is in, to the side a
        // sidestep. The legs are never read: a laptop's camera seldom sees them.
        const restRatePerSec = isWalkingIn ? BODY_REST_RATE_PER_SEC : BODY_FIGHTING_REST_RATE_PER_SEC;
        const settle = (restM, nowM) => (restM === null ? nowM : restM + (nowM - restM) * Math.min(1, restRatePerSec * deltaSec));
        if (!isLunging || bodyRestZM === null) bodyRestZM = settle(bodyRestZM, chestZPositionM);
        bodyRestXM = settle(bodyRestXM, chestXPositionM);
        const beyondDeadZone = (shiftM) => Math.sign(shiftM) * Math.max(0, Math.abs(shiftM) - BODY_DEAD_ZONE_M);
        lastBodyIntent = { wantedPlaceM: START_PLACE_M + beyondDeadZone(chestZPositionM - bodyRestZM) * BODY_STEP_GAIN_NUMBER, sideM: beyondDeadZone(chestXPositionM - bodyRestXM) * BODY_SIDESTEP_GAIN_NUMBER };
        return { ...lastBodyIntent, isCharging, isLunging };
      }
      // The camera lost the player for a moment (too near, a hand over it): the fighter holds where it was.
      if (lastBodyIntent) return { ...lastBodyIntent, isCharging, isLunging: false };
      return { ...footwork.read(input, deltaSec, isWalkingIn), isCharging };
    },
    /** Starts the footwork over at the marks, for a new fight. */
    restart() {
      footwork.restart();
      bodyRestZM = null;
      bodyRestXM = null;
      lastBodyIntent = null;
      restShoulderM = null;
      Object.assign(chestFilter, { xM: null, zM: null, speedMPerSec: 0 });
      Object.assign(lunge, { lastZM: null, forwardMPerSec: 0, leftSec: 0, clockSec: 0, recentZs: [] });
    },
    /** The input piece's input, for the courtyard's camera. */
    input,
    /** Whether the first player plays on a controller that has gone (switched off, out of battery), until it's back. */
    isLeadPadAway() {
      return leadPad !== null && input.deviceKind === "gamepad" && !readAllPads().some(isLeadPad);
    },
    couch,
    /** Brings the first player's input and the couch's guests up to this frame, once a frame however often it's called. */
    update,
    /** Whether the phone held as the sword is a controller now, its stick and buttons the first player's (the courtyard). */
    setPhoneWalking(isWalking) {
      isPhoneWalking = isWalking;
    },
    /** Where the stick or the keys push this frame, for walking about the courtyard: { x, y }, y forward, each -1 to 1. */
    walk() {
      update();
      return { x: input.move.x, y: input.move.y };
    },
    stop() {
      document.removeEventListener("contextmenu", stopMenu);
      input.dispose();
      couch.dispose();
    },
  };
}
