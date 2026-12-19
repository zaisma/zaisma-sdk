// The paddle without a phone, through @zaisma/input: the mouse, the keyboard, a gamepad or a finger in the phone's
// place. Kept apart from hands.js, which the game server shares and which never touches a browser.
import { createInput } from "./pieces/@zaisma/input/index.js";
import { faceFacingForward, turnBetween, wayOf } from "./hands.js";

/** A click or a tap shorter than this, and moving less than this, drops the ball to serve; longer is a swing. */
const TAP_DURATION_MS = 350;
const TAP_DISTANCE_PX = 14;
/** How far across and up the screen a gamepad's right stick moves the paddle, screens a radian. */
const SCREENS_PER_LOOK_RAD = 0.55;
/** How long the swing a key or a button starts takes, and how long until it can swing again, seconds. */
const KEY_SWING_DURATION_SEC = 0.22;
const KEY_SWING_RESET_SEC = 0.4;

/**
 * The mouse or a finger in the phone's place: where the pointer is on the screen is where the paddle points. Across is
 * its heading (the right edge back behind the right side, the middle straight ahead, the left edge round to the left),
 * and up and down its pitch (the bottom points the paddle at the ground). So a fast sweep across the screen is a swing,
 * at the sweep's own speed: right to left a forehand, left to right a backhand. A click or a tap drops the ball to
 * serve. Swing (Space, a gamepad's A or right trigger) drops it too, and swings for a hand that has no pointer; a
 * gamepad's right stick moves the paddle.
 */
export function createPointerHand(element) {
  const input = createInput({
    element,
    actions: {
      swing: { keys: ["Space"], gamepadButtons: ["face_bottom", "right_trigger"], touchLabel: null, touchReachKind: "own_control", hintLabel: "Drop, swing" },
      drop: { mouseButtons: ["left"], touchLabel: null, touchReachKind: "own_control" },
    },
    // The game holds the mouse and draws its pointer, which moves with it: the paddle follows it, and it never leaves the window.
    settings: { mouseLookMode: "hold_button", mouseLookButton: "right" },
  });
  // A finger puts the paddle where it lands and moves it as it goes, so a swipe either way is a swing from anywhere on
  // the screen. Its tap drops the ball.
  let finger = null;
  let isPlaced = false;
  let fingerDown = null;
  let isTapped = false;
  const listening = new AbortController();
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      fingerDown = { xPx: event.clientX, yPx: event.clientY, ms: performance.now(), pointerId: event.pointerId };
      finger = { xPx: event.clientX, yPx: event.clientY };
      isPlaced = true;
    }
  }, { signal: listening.signal });
  element.addEventListener("pointermove", (event) => {
    if (fingerDown?.pointerId === event.pointerId) finger = { xPx: event.clientX, yPx: event.clientY };
  }, { signal: listening.signal });
  element.addEventListener("pointerup", (event) => {
    if (event.pointerType !== "touch" || !fingerDown) return;
    if (Math.hypot(event.clientX - fingerDown.xPx, event.clientY - fingerDown.yPx) < TAP_DISTANCE_PX && performance.now() - fingerDown.ms < TAP_DURATION_MS) isTapped = true;
    fingerDown = null;
  }, { signal: listening.signal });
  element.addEventListener("pointercancel", () => (fingerDown = null), { signal: listening.signal });
  let share = { x: 0.62, y: 0.42 };
  let downAt = null;
  /** A swing a key or a button started: seconds into it, or null. */
  let keySwingSec = null;
  let keySwingKind = "forehand";
  let previousWay = null;
  let turnRadPerSec = { x: 0, y: 0, z: 0 };
  const clampShare = (shareNumber) => Math.max(0, Math.min(1, shareNumber));
  return {
    kind: "pointer",
    /** isServing: whether this hand's player is about to serve, so a swing scoops up instead of swinging across. */
    read(player, heldButtons, deltaSec, isServing = false) {
      input.update(performance.now());
      let isDropPressed = isTapped;
      isTapped = false;
      const box = element.getBoundingClientRect();
      const isPlacedNow = isPlaced;
      isPlaced = false;
      if (input.deviceKind === "keyboard_mouse") {
        share = { x: clampShare((input.pointer.xPx - box.left) / Math.max(1, box.width)), y: clampShare((input.pointer.yPx - box.top) / Math.max(1, box.height)) };
      } else if (input.deviceKind === "touch") {
        if (finger) share = { x: clampShare((finger.xPx - box.left) / Math.max(1, box.width)), y: clampShare((finger.yPx - box.top) / Math.max(1, box.height)) };
      } else {
        share = { x: clampShare(share.x + input.lookRad.x * SCREENS_PER_LOOK_RAD), y: clampShare(share.y - input.lookRad.y * SCREENS_PER_LOOK_RAD) };
      }
      if (input.wasPressed("drop")) downAt = { xPx: input.pointer.xPx, yPx: input.pointer.yPx, ms: performance.now() };
      if (input.wasReleased("drop") && downAt) {
        if (input.deviceKind !== "touch" && Math.hypot(input.pointer.xPx - downAt.xPx, input.pointer.yPx - downAt.yPx) < TAP_DISTANCE_PX && performance.now() - downAt.ms < TAP_DURATION_MS) isDropPressed = true;
        downAt = null;
      }
      // Swing drops the ball when serving, and swings: the rally takes whichever it's waiting for.
      if (input.wasPressed("swing")) {
        isDropPressed = true;
        if (keySwingSec === null) keySwingSec = -0.08;
      }
      let way = wayOf(-0.5 + (1 - share.x) * 4.1, 0.35 - share.y * 1.55);
      if (keySwingSec !== null) {
        if (keySwingSec < 0) keySwingKind = isServing ? "scoop" : "forehand";
        keySwingSec += deltaSec;
        const sweepShareNumber = Math.max(0, Math.min(1, keySwingSec / KEY_SWING_DURATION_SEC));
        way = keySwingKind === "scoop" ? wayOf(1.35, -1.25 + sweepShareNumber * 1.6) : wayOf(-0.5 + sweepShareNumber * 2.7, -0.3 + sweepShareNumber * 0.25);
        if (keySwingSec > KEY_SWING_RESET_SEC) keySwingSec = null;
      }
      turnRadPerSec = previousWay ? turnBetween(previousWay, way, deltaSec) : { x: 0, y: 0, z: 0 };
      previousWay = way;
      return { way, face: faceFacingForward(way), turnRadPerSec, isDropPressed, handSide: "right", handShare: null, isPlaced: isPlacedNow };
    },
    /** The input piece under it: the game menu turns it off while it's open. */
    input,
    stop() {
      listening.abort();
      input.dispose();
    },
  };
}
