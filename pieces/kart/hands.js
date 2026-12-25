// Who drives, and how: a phone held sideways in both hands like a steering wheel, or the keyboard, a gamepad, the mouse
// or a finger. Each hand answers the same controls once a frame, { steerShare, gasShare, isBraking, isDriftHeld }, so
// the race (race.js) never knows which it is.
//
// The phone is the wheel: turned like one, its long side tilting, it steers, whichever end is on the left. Its own
// screen shows three buttons: Gas under one thumb, Drift and Brake under the other.

/** Full lock: the phone turned this far from level, radians; within WHEEL_DEAD_RAD of level it steers straight. */
const WHEEL_FULL_RAD = (55 * Math.PI) / 180;
const WHEEL_DEAD_RAD = (2.5 * Math.PI) / 180;
/** A small turn steers a little less than its share, a big one its whole: finer near the middle. */
const WHEEL_CURVE_POWER_NUMBER = 1.35;
/** How fast keys and the d-pad turn the wheel to full lock and back, per second. */
const KEY_STEER_PER_SEC = 4.2;
const KEY_CENTER_PER_SEC = 7;

/** The phone's buttons, by name, and what the phone's screen calls each. */
const PHONE_GAS_BUTTON_NAME = "face_bottom";
const PHONE_DRIFT_BUTTON_NAME = "face_right";
const PHONE_BRAKE_BUTTON_NAME = "face_left";

/** The actions the input piece reads for the keyboard, gamepads, the mouse and a phone's touch screen. */
export const POINTER_ACTIONS = {
  gas: { keys: ["KeyW", "ArrowUp"], gamepadButtons: ["right_trigger", "face_bottom"], hintLabel: "Gas" },
  brake: { keys: ["KeyS", "ArrowDown"], gamepadButtons: ["left_trigger", "face_left"], mouseButtons: ["right"], touchLabel: "Brake", hintLabel: "Brake" },
  drift: { keys: ["Space", "ShiftLeft", "ShiftRight"], gamepadButtons: ["right_shoulder", "left_shoulder", "face_right"], mouseButtons: ["left"], touchLabel: "Drift", hintLabel: "Drift" },
};

/** A vector turned by a rotation { x, y, z, w }. */
function rotate(rotation, vector) {
  const { x: qx, y: qy, z: qz, w: qw } = rotation;
  const twiceCrossX = 2 * (qy * vector.z - qz * vector.y);
  const twiceCrossY = 2 * (qz * vector.x - qx * vector.z);
  const twiceCrossZ = 2 * (qx * vector.y - qy * vector.x);
  return { x: vector.x + qw * twiceCrossX + (qy * twiceCrossZ - qz * twiceCrossY), y: vector.y + qw * twiceCrossY + (qz * twiceCrossX - qx * twiceCrossZ), z: vector.z + qw * twiceCrossZ + (qx * twiceCrossY - qy * twiceCrossX) };
}

/**
 * How far a phone held as a wheel is turned, radians, right above 0. Its top is one end of the wheel: how far that end
 * rises or falls is the turn, and which side it's on (from the screen's own facing, so it holds whichever way the player
 * stands) says which way a rise steers.
 */
function wheelTurnOf(rotation) {
  // The remote's own frame: its top along -z, its screen facing +y.
  const top = rotate(rotation, { x: 0, y: 0, z: -1 });
  const facing = rotate(rotation, { x: 0, y: 1, z: 0 });
  // The top on the player's left (the top crossed with the screen's facing points up) steers right as it rises.
  const crossY = top.z * facing.x - top.x * facing.z;
  const sideNumber = crossY >= 0 ? 1 : -1;
  // Measured in the wheel's own plane, so a phone tipped back toward the sky turns as far as one held upright: the
  // top's rise over how much of "up" lies in the screen's plane (all of it upright, less as the screen tips back).
  const upInPlaneNumber = Math.max(0.35, Math.sqrt(Math.max(0, 1 - facing.y * facing.y)));
  return sideNumber * Math.asin(Math.max(-1, Math.min(1, top.y / upInPlaneNumber)));
}

/** A turn, radians, as a share of full lock: -1 to 1, with the dead zone and the curve. */
function steerShareOf(turnRad) {
  const beyondRad = Math.max(0, Math.abs(turnRad) - WHEEL_DEAD_RAD);
  const shareNumber = Math.min(1, beyondRad / (WHEEL_FULL_RAD - WHEEL_DEAD_RAD));
  return Math.sign(turnRad) * shareNumber ** WHEEL_CURVE_POWER_NUMBER;
}

/** One phone's wheel. read(player, heldButtons) once a frame with that phone's motion player and the buttons it holds. */
export function createPhoneHand() {
  let steerShareNumber = 0;
  let turnRad = 0;
  return {
    kind: "phone",
    read(player, heldButtons) {
      const hand = player?.right_hand ?? player?.left_hand ?? null;
      if (hand?.rotation) {
        turnRad = wheelTurnOf(hand.rotation);
        steerShareNumber = steerShareOf(turnRad);
      }
      return {
        steerShare: steerShareNumber,
        gasShare: heldButtons.includes(PHONE_GAS_BUTTON_NAME) ? 1 : 0,
        isBraking: heldButtons.includes(PHONE_BRAKE_BUTTON_NAME),
        isDriftHeld: heldButtons.includes(PHONE_DRIFT_BUTTON_NAME),
        /** How far the wheel is turned, radians, for the look's wheel to match. */
        wheelTurnRad: turnRad,
      };
    },
  };
}

/**
 * The keyboard, a gamepad, the mouse or a finger, through the input piece. Keys and the d-pad turn the wheel over a
 * moment, as hands do; a stick turns it as far as it's pushed. The mouse steers by how far it is from the screen's
 * middle and the kart keeps the gas down on its own; so does a finger, steering with the stick under the left thumb.
 */
export function createPointerHand(element, input) {
  let steerShareNumber = 0;
  /** Where the mouse is, and whether it's steering: it does from when it moves until a steering key is pressed. */
  let mouseXPx = null;
  let isMouseSteering = false;
  element.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    mouseXPx = event.clientX;
    isMouseSteering = true;
  });
  return {
    kind: "pointer",
    read(player, heldButtons, deltaSec) {
      input.update(performance.now());
      const deviceKind = input.deviceKind;
      const isBraking = input.isHeld("brake");
      let gasShareNumber = Math.max(input.isHeld("gas") ? 1 : 0, (input.pressedPctOf("gas") ?? 0) / 100);
      // Any key ends the mouse's steering: the keys drive from then on, until the mouse moves again.
      if (deviceKind === "keyboard_mouse" && (Math.abs(input.move.x) > 0.01 || input.wasPressed("gas") || input.wasPressed("brake"))) isMouseSteering = false;
      let isGasOnItsOwn = false;
      if (deviceKind === "gamepad") steerShareNumber = input.move.x;
      else if (deviceKind === "touch") {
        steerShareNumber = input.move.x;
        gasShareNumber = isBraking ? 0 : 1;
        isGasOnItsOwn = true;
      } else if (isMouseSteering && mouseXPx !== null) {
        // The mouse: right of the middle steers right, the whole way a third of the screen across; the gas stays down.
        const box = element.getBoundingClientRect();
        steerShareNumber = Math.max(-1, Math.min(1, (mouseXPx - (box.left + box.width / 2)) / Math.max(1, box.width / 3)));
        if (!isBraking) gasShareNumber = 1;
        isGasOnItsOwn = !input.isHeld("gas");
      } else {
        const wanted = input.move.x;
        const stepShareNumber = (wanted === 0 ? KEY_CENTER_PER_SEC : KEY_STEER_PER_SEC) * deltaSec;
        steerShareNumber += Math.max(-stepShareNumber, Math.min(stepShareNumber, wanted - steerShareNumber));
      }
      // isGasOnItsOwn: the gas is down by itself (a finger, the mouse), not held by the player, so it's no early start.
      return { steerShare: steerShareNumber, gasShare: gasShareNumber, isBraking, isDriftHeld: input.isHeld("drift"), wheelTurnRad: steerShareNumber * WHEEL_FULL_RAD, isGasOnItsOwn };
    },
  };
}

/**
 * Every phone's held buttons, from the phone link: { heldButtons(seatIndex), seats(), tellControls(), buzz() }. Each
 * phone is told its three buttons.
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
  const controls = JSON.stringify({
    type: "set_controls",
    buttons: [
      { button_name: PHONE_GAS_BUTTON_NAME, label: "Gas" },
      { button_name: PHONE_DRIFT_BUTTON_NAME, label: "Drift" },
      { button_name: PHONE_BRAKE_BUTTON_NAME, label: "Brake" },
      { button_name: "start", label: null },
    ],
    has_look_stick: false,
  });
  const told = new Set();
  return {
    heldButtons: (seatIndex) => held.get(seatIndex) ?? [],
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
