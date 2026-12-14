// Who holds the blades and how. Before anything, the player's own hands in front of the camera: each hand is a blade,
// reaching out from the chest onto the cut plane. A phone held in one hand is that hand's blade instead, read from the
// phone alone, so the camera and the phone never steer one blade. Without the camera, a phone is one blade that cuts
// every target (two phones, one in each hand, are both blades); without either, the mouse or a finger is the blade's tip. Each answers the same every
// frame: where each blade's tip is, metres on the cut plane, and whether it's out.
import { RULES } from "./game.js";

/** How far past the plane's edges a phone's pointer reaches when it points at the screen's edge. */
const POINTER_REACH_SHARE = 1.25;

/** One blade on a phone: tipOf(player) -> { x, y } on the plane, or the last place while the phone is silent. */
export function createPhoneBlade(hand, seatIndex) {
  let last = { x: hand === "left" ? -0.4 : 0.4, y: RULES.middleHeightM - 0.4 };
  return {
    kind: "phone",
    hand,
    seatIndex,
    /** Whether the phone points at the screen now. */
    isOnScreenOf: (player) => Boolean(player?.pointer?.is_on_screen),
    tipOf(player) {
      const pointer = player?.pointer ?? null;
      if (pointer) last = { x: pointer.x * RULES.halfWidthM * POINTER_REACH_SHARE, y: RULES.middleHeightM + pointer.y * RULES.halfHeightM * POINTER_REACH_SHARE };
      return last;
    },
  };
}

/** How far a hand's reach (metres from the chest) carries the tip on the cut plane, across and up. */
const HAND_REACH_SHARE = { x: 1.5, y: 1.3 };
/** A hand the camera is this unsure of isn't a blade this frame. */
const MINIMUM_HAND_CONFIDENCE_PCT = 35;
/** The chest's place in a fitted body's positions_m (Zaisma's joint order: hips, chest, ...), three numbers each. */
const CHEST_JOINT_INDEX = 1;

/**
 * One blade on a player of zaismaMotion: their hand in the camera's view. player names who:
 * { person_index, seat_index }. side is the hand: "left", "right", or "swinging" (whichever hand is moving faster, for
 * one blade each when two play). read(players) -> { tip: { x, y }, isOut }.
 */
export function createMotionBlade(hand, player, side) {
  let last = { x: hand === "left" ? -0.4 : 0.4, y: RULES.middleHeightM - 0.4 };
  let swingingSide = "right";
  const isSame = (each) => (player.person_index !== null && each.person_index === player.person_index) || (player.person_index === null && player.seat_index !== null && each.seat_index === player.seat_index);
  return {
    kind: "motion",
    hand,
    seatIndex: player.seat_index,
    read(players) {
      const each = players.find(isSame) ?? null;
      if (!each) return { tip: last, isOut: false };
      let handSide = side;
      if (side === "swinging") {
        const speedOf = (name) => {
          const velocity = each[name]?.velocity_m_per_sec;
          return velocity ? Math.hypot(velocity.x, velocity.y) : 0;
        };
        // Keep to one hand unless the other is clearly the one swinging.
        const other = swingingSide === "right" ? "left" : "right";
        if (speedOf(`${other}_hand`) > speedOf(`${swingingSide}_hand`) * 1.6 + 0.4) swingingSide = other;
        handSide = swingingSide;
      }
      const seen = each[`${handSide}_hand`];
      const positionsM = each.body?.positions_m;
      if (!seen || !positionsM || (seen.position_confidence_pct ?? 100) < MINIMUM_HAND_CONFIDENCE_PCT) return { tip: last, isOut: false };
      const chest = { x: positionsM[CHEST_JOINT_INDEX * 3], y: positionsM[CHEST_JOINT_INDEX * 3 + 1] };
      // Out from the chest onto the plane: the hand at chest height meets the plane a little above its middle.
      last = {
        x: (seen.position_m.x - chest.x) * HAND_REACH_SHARE.x,
        y: RULES.middleHeightM + (seen.position_m.y - chest.y) * HAND_REACH_SHARE.y,
      };
      return { tip: last, isOut: true };
    },
  };
}

/**
 * The mouse or a finger as the blade: tipOf() -> { x, y } on the plane, where it is on the picture through
 * planePointOf(xShare, yShare). A finger's blade is only out while the finger is down.
 */
export function createPointerBlade(element, planePointOf) {
  let share = { x: 0.62, y: 0.7 };
  // A finger's blade waits for the finger; the mouse's is out from the start.
  let isOut = !matchMedia("(pointer: coarse)").matches;
  /** Whether it's pressed: the mouse's button held, or a finger down. */
  let isPressed = false;
  const shareOf = (event) => {
    const box = element.getBoundingClientRect();
    return { x: (event.clientX - box.left) / Math.max(1, box.width), y: (event.clientY - box.top) / Math.max(1, box.height) };
  };
  element.addEventListener("pointermove", (event) => {
    share = shareOf(event);
    isPressed = event.buttons > 0;
    if (event.pointerType !== "mouse") isOut = true;
  });
  element.addEventListener("pointerdown", (event) => {
    share = shareOf(event);
    isOut = true;
    isPressed = true;
  });
  element.addEventListener("pointerup", (event) => {
    isPressed = false;
    if (event.pointerType !== "mouse") isOut = false;
  });
  return {
    kind: "pointer",
    hand: "right",
    seatIndex: null,
    get isOut() {
      return isOut;
    },
    get isPressed() {
      return isPressed;
    },
    tipOf: () => planePointOf(share.x, share.y),
  };
}

/**
 * Every phone at the screen, from the phone link: { seats(), tellControls(), buzz(), hidePointer(), showPointer() }.
 * The phones need no buttons: each is a blade.
 */
export function listenToPhones() {
  const link = window.zaismaPhoneLink ?? null;
  if (!link) return { seats: () => [], buzz() {}, tellControls() {}, hidePointer() {}, showPointer() {} };
  const controls = JSON.stringify({ type: "set_controls", buttons: [{ button_name: "start", label: null }], has_look_stick: false });
  const told = new Set();
  return {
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
    hidePointer: () => link.hidePointer?.(),
    showPointer: () => link.showPointer?.(),
  };
}
