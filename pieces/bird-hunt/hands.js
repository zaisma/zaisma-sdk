// Who aims and how. A phone held as a remote points its hunter's crosshair, Fire under the thumb and Reload beside
// it. Without phones the mouse aims, a finger taps where to shoot, or a gamepad's stick moves the crosshair. Each
// answers the same thing every frame: where the crosshair is on the picture and what was pressed.

/** The phone's buttons, as a gamepad's: the big one fires, the trigger reloads. */
const PHONE_FIRE_BUTTON_NAME = "face_bottom";
const PHONE_RELOAD_BUTTON_NAME = "face_right";

/** The keys, mouse, gamepad and touch, through the input piece. */
export const POINTER_ACTIONS = {
  fire: { keys: ["Space", "Enter"], gamepadButtons: ["right_trigger", "face_bottom"], mouseButtons: ["left"], hintLabel: "Fire" },
  reload: { keys: ["KeyR"], gamepadButtons: ["face_left", "left_trigger", "right_shoulder"], mouseButtons: ["right"], touchLabel: "Reload", hintLabel: "Reload" },
};

/** A gamepad's crosshair, shares of the picture a second at full push. */
const STICK_AIM_PER_SEC = 1.15;

/** The crosshair's steadying: still, it holds against a hand's tremble; moving, it follows at once. */
const STEADY = { restCutoffPerSec: 1.6, cutoffPerSecPerSharePerSec: 22 };

/** Steadies a point with a one euro filter: smooth(x, y, deltaSec) -> { x, y }. */
function createSteadier() {
  let steadyPoint = null;
  return {
    smooth(x, y, deltaSec) {
      if (!steadyPoint || deltaSec <= 0) {
        steadyPoint = { x, y };
        return { ...steadyPoint };
      }
      const speedSharePerSec = Math.hypot(x - steadyPoint.x, y - steadyPoint.y) / deltaSec;
      const cutoffPerSec = STEADY.restCutoffPerSec + speedSharePerSec * STEADY.cutoffPerSecPerSharePerSec;
      const shareNumber = 1 - Math.exp(-2 * Math.PI * cutoffPerSec * deltaSec);
      steadyPoint = { x: steadyPoint.x + (x - steadyPoint.x) * shareNumber, y: steadyPoint.y + (y - steadyPoint.y) * shareNumber };
      return { ...steadyPoint };
    },
  };
}

/**
 * One phone's aim: read(player, heldButtons, deltaSec) -> { xShare, yShare, isOnScreen, isFirePressed,
 * isReloadPressed }. Where it points is its motion player's pointer (from where Re-centre set the middle).
 */
export function createPhoneHand() {
  const steadier = createSteadier();
  let wasFireHeld = false;
  let wasReloadHeld = false;
  let last = { xShare: 0.5, yShare: 0.5, isOnScreen: true };
  return {
    kind: "phone",
    read(player, heldButtons, deltaSec) {
      const pointer = player?.pointer ?? null;
      if (pointer) {
        const steady = steadier.smooth((pointer.x + 1) / 2, (1 - pointer.y) / 2, deltaSec);
        last = { xShare: Math.max(0, Math.min(1, steady.x)), yShare: Math.max(0, Math.min(1, steady.y)), isOnScreen: pointer.is_on_screen };
      }
      const isFireHeld = heldButtons.includes(PHONE_FIRE_BUTTON_NAME);
      const isReloadHeld = heldButtons.includes(PHONE_RELOAD_BUTTON_NAME);
      const read = { ...last, isFirePressed: isFireHeld && !wasFireHeld, isReloadPressed: isReloadHeld && !wasReloadHeld };
      wasFireHeld = isFireHeld;
      wasReloadHeld = isReloadHeld;
      return read;
    },
  };
}

/**
 * The mouse, a finger or a gamepad, through the input piece: read(_, _, deltaSec) -> the same as a phone's. The mouse
 * aims where it is; a finger fires where it taps; a stick moves the crosshair.
 */
export function createPointerHand(element, input) {
  let aimShareX = 0.5;
  let aimShareY = 0.45;
  let tap = null;
  const shareOf = (event) => {
    const box = element.getBoundingClientRect();
    return { x: (event.clientX - box.left) / Math.max(1, box.width), y: (event.clientY - box.top) / Math.max(1, box.height) };
  };
  element.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    ({ x: aimShareX, y: aimShareY } = shareOf(event));
  });
  // A finger fires where it lands on the picture itself (not on a button drawn over it).
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || event.target.tagName !== "CANVAS") return;
    tap = shareOf(event);
  });
  return {
    kind: "pointer",
    read(player, heldButtons, deltaSec) {
      input.update(performance.now());
      let isFirePressed = input.wasPressed("fire");
      if (input.deviceKind === "gamepad") {
        const pushX = input.look.x || input.move.x;
        const pushY = input.look.y || input.move.y;
        aimShareX += pushX * STICK_AIM_PER_SEC * deltaSec * 0.62;
        aimShareY -= pushY * STICK_AIM_PER_SEC * deltaSec;
      }
      if (tap) {
        ({ x: aimShareX, y: aimShareY } = tap);
        isFirePressed = true;
        tap = null;
      }
      aimShareX = Math.max(0, Math.min(1, aimShareX));
      aimShareY = Math.max(0, Math.min(1, aimShareY));
      return { xShare: aimShareX, yShare: aimShareY, isOnScreen: true, isFirePressed, isReloadPressed: input.wasPressed("reload") };
    },
  };
}

/**
 * Every phone at the screen, from the phone link: { heldButtons(seatIndex), seats(), tellControls(), buzz(), hidePointer() }.
 * Each phone is told its two buttons, and Zaisma's own pointer is put away: the game draws a crosshair for each.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  const held = new Map();
  if (!link) return { heldButtons: () => [], seats: () => [], buzz() {}, tellControls() {}, hidePointer() {}, showPointer() {} };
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
      { button_name: PHONE_FIRE_BUTTON_NAME, label: "Fire" },
      { button_name: PHONE_RELOAD_BUTTON_NAME, label: "Reload" },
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
    hidePointer: () => link.hidePointer?.(),
    showPointer: () => link.showPointer?.(),
  };
}
