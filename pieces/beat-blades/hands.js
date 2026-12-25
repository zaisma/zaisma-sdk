// Who holds the blades and how. Before anything, the player's own hands in front of the camera: each hand holds a
// sword (game.js swordOf), cutting where it meets a target in the room. A phone held in one hand is that hand's blade instead, read from the
// phone alone, so the camera and the phone never steer one blade. Without the camera, a phone is one blade that cuts
// every target (two phones, one in each hand, are both blades); without either, the mouse or a finger is the blade's tip. Each answers the same every
// frame: where each blade's tip shows, metres on the cut plane, and whether it's out. A hand in front of the camera answers
// its sword too, how far it reaches toward the screen, and how far it was just driven at it (a stab).
import { RULES, swordOf } from "./game.js";

/** How far past the plane's edges a phone's pointer reaches when it points at the screen's edge. */
const POINTER_REACH_SHARE_NUMBER = 1.25;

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
      if (pointer) last = { x: pointer.x * RULES.halfWidthM * POINTER_REACH_SHARE_NUMBER, y: RULES.middleHeightM + pointer.y * RULES.halfHeightM * POINTER_REACH_SHARE_NUMBER };
      return last;
    },
  };
}

/** How far a hand's place (metres from the chest) carries its sword's hilt across the cut plane, as the eyes see it, across and up. */
export const HAND_REACH_SHARE = { x: 1.6, y: 1.6 };
/**
 * A sword points along its arm, from the shoulder through the hand, with the wrist cocked up by WRIST_UP_M (a hand at
 * the chest holds its blade ahead, not at the floor) and never less forward than MINIMUM_FORWARD_M (an arm held
 * sideways still points a little into the screen). Its way closes on the arm's at WAY_FOLLOW_PER_SEC, steadying it.
 */
const WRIST_UP_M = 0.22;
const MINIMUM_FORWARD_M = 0.25;
const WAY_FOLLOW_PER_SEC = 45;
/** A hand driven toward the screen past REST_REACH_M from the chest drives its sword in with it, as far as MAXIMUM_PUSH_M. */
const REST_REACH_M = 0.3;
const MAXIMUM_PUSH_M = 0.5;
/** Each shoulder's place in a fitted body's positions_m: Zaisma's joint order. */
const SHOULDER_JOINT_INDEX = { left: 4, right: 8 };
/** A hand the camera is this unsure of isn't a blade this frame. */
const MINIMUM_HAND_CONFIDENCE_PCT = 35;
/** The chest's place in a fitted body's positions_m (Zaisma's joint order: hips, chest, ...), three numbers each. */
const CHEST_JOINT_INDEX = 1;
/** A hand lost to the camera keeps its blade where it was for this long before the blade hides: a blink of the tracker never empties a hand. */
const HOLD_UNSEEN_MS = 450;

/**
 * One blade on a player of zaismaMotion: their hand in the camera's view, holding a sword (game.js swordOf) that
 * shows where the hand does and points along the arm. player names who:
 * { person_index, seat_index }. side is the hand: "left", "right", or "swinging" (whichever hand is moving faster, for
 * one blade each when two play). read(players) -> { tip: { x, y }, edge, sword, isOut, handM, thrust }: tip and edge
 * are where the sword's tip and its length show on the plane, sword is swordOf's answer, handM is where the hand is
 * from the chest, metres in the room's frame ({ x, y, z }, z toward the player, so a hand reaching for the screen has a
 * negative z), and thrust { forwardM, sideM } how far it went toward the screen and across
 * over the last RULES.stabWindowSec (game.js judges a stab from it); both null while the hand isn't seen. A hand the camera loses keeps its blade still for HOLD_UNSEEN_MS, and when the camera
 * finds the player again under another person_index (alone in view, not two playing), the blade goes with them.
 */
export function createMotionBlade(hand, player, side) {
  let last = { x: hand === "left" ? -0.4 : 0.4, y: RULES.middleHeightM - 0.4 };
  let swingingSide = "right";
  /** The hand's recent places from the chest, { timeMs, x, y, z }, newest last, for its thrust. */
  let recent = [];
  /** The last answer while the hand was seen, and when: held a moment when it's lost. */
  let lastSeen = null;
  let lastSeenMs = -Infinity;
  /** The way the sword points, steadied; null until the arm is first seen. */
  let way = null;
  let wayAtMs = 0;
  const who = { ...player };
  const isSame = (each) => (who.person_index !== null && each.person_index === who.person_index) || (who.person_index === null && who.seat_index !== null && each.seat_index === who.seat_index);
  return {
    kind: "motion",
    hand,
    seatIndex: player.seat_index,
    read(players) {
      let each = players.find(isSame) ?? null;
      // Lost and found under a new number: alone in view, it's the same player.
      if (!each && side !== "swinging" && who.seat_index === null) {
        const bodies = players.filter((other) => other.body && other.person_index !== null);
        if (bodies.length === 1) {
          each = bodies[0];
          who.person_index = each.person_index;
        }
      }
      const unseen = () => {
        recent = [];
        if (lastSeen && performance.now() - lastSeenMs < HOLD_UNSEEN_MS) return { ...lastSeen, thrust: null };
        way = null;
        return { tip: last, isOut: false, handM: null, thrust: null };
      };
      if (!each) return unseen();
      let handSide = side;
      if (side === "swinging") {
        const speedOf = (name) => {
          const velocity = each[name]?.velocity_m_per_sec;
          return velocity ? Math.hypot(velocity.x, velocity.y) : 0;
        };
        // Keep to one hand unless the other is clearly the one swinging.
        const other = swingingSide === "right" ? "left" : "right";
        if (speedOf(`${other}_hand`) > speedOf(`${swingingSide}_hand`) * 1.6 + 0.4) {
          swingingSide = other;
          recent = [];
        }
        handSide = swingingSide;
      }
      const seen = each[`${handSide}_hand`];
      const positionsM = each.body?.positions_m;
      if (!seen || !positionsM || (seen.position_confidence_pct ?? 100) < MINIMUM_HAND_CONFIDENCE_PCT) return unseen();
      const chest = { x: positionsM[CHEST_JOINT_INDEX * 3], y: positionsM[CHEST_JOINT_INDEX * 3 + 1], z: positionsM[CHEST_JOINT_INDEX * 3 + 2] };
      // The room's z runs from the screen toward the player: a hand reaching for the screen has the smaller z.
      const nowMs = performance.now();
      const place = { timeMs: nowMs, x: seen.position_m.x - chest.x, y: seen.position_m.y - chest.y, z: seen.position_m.z - chest.z };
      recent.push(place);
      while (recent.length > 1 && nowMs - recent[0].timeMs > RULES.stabWindowSec * 1000) recent.shift();
      // The furthest it was driven forward from any place in the window, and how far across it went meanwhile.
      let thrust = { forwardM: 0, sideM: 0 };
      for (const before of recent) {
        const forwardM = before.z - place.z;
        if (forwardM > thrust.forwardM) thrust = { forwardM, sideM: Math.hypot(place.x - before.x, place.y - before.y) };
      }
      // The hilt shows where the hand does: out from the chest, the hand at chest height a little above the plane's middle.
      const hiltSeen = { x: place.x * HAND_REACH_SHARE.x, y: RULES.middleHeightM + place.y * HAND_REACH_SHARE.y };
      const shoulderIndex = SHOULDER_JOINT_INDEX[handSide] * 3;
      const arm = {
        x: seen.position_m.x - positionsM[shoulderIndex],
        y: seen.position_m.y - positionsM[shoulderIndex + 1] + WRIST_UP_M,
        z: -Math.max(MINIMUM_FORWARD_M, positionsM[shoulderIndex + 2] - seen.position_m.z),
      };
      const armLengthM = Math.hypot(arm.x, arm.y, arm.z);
      const goal = { x: arm.x / armLengthM, y: arm.y / armLengthM, z: arm.z / armLengthM };
      const followShareNumber = way ? Math.min(1, ((nowMs - wayAtMs) / 1000) * WAY_FOLLOW_PER_SEC) : 1;
      way = way ? { x: way.x + (goal.x - way.x) * followShareNumber, y: way.y + (goal.y - way.y) * followShareNumber, z: way.z + (goal.z - way.z) * followShareNumber } : goal;
      const wayLengthM = Math.hypot(way.x, way.y, way.z);
      way = { x: way.x / wayLengthM, y: way.y / wayLengthM, z: way.z / wayLengthM };
      wayAtMs = nowMs;
      const sword = swordOf(hiltSeen, way, Math.min(MAXIMUM_PUSH_M, Math.max(0, -place.z - REST_REACH_M)));
      last = sword.edge.at(-1) ?? hiltSeen;
      lastSeen = { tip: last, edge: sword.edge, sword, isOut: true, handM: { x: place.x, y: place.y, z: place.z }, thrust };
      lastSeenMs = nowMs;
      return lastSeen;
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
