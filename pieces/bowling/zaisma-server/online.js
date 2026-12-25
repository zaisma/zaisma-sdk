// A game on one lane between rooms: up to four bowlers, each on their own screen, taking turns. One judge keeps the
// turns and the score: the game server (zaisma-server/index.js), or with no server code the host's game. Nothing here
// draws or imports a piece, so the game and its game server share this file as it is.
//
// The bowler whose turn it is plays the throw on their own lane: the ball and pins fall there, and their game sends
// how the lane looks twenty times a second for everyone else to watch. When the pins settle it tells the judge how
// many fell; the judge takes it only from the bowler whose turn it is, and never more than were standing.
import { PIN_COUNT, nextThrow, scoreFrames } from "./rules.js";

/** How the lane looks, from the bowler's game to everyone else's, latest only. */
export const LOOK_EVENT_NAME = "look";
/** A throw's pins, from the bowler's game to the judge. */
export const THROWN_EVENT_NAME = "thrown";
/** The room's maker starts the game, and again after it. */
export const START_EVENT_NAME = "start";
/** Where the game stands, from the judge to everyone. */
export const GAME_EVENT_NAME = "game";
/** Every event a room of this game carries. */
export const EVENT_NAMES = [LOOK_EVENT_NAME, THROWN_EVENT_NAME, START_EVENT_NAME, GAME_EVENT_NAME];
/** The bowler's game says how the lane looks this often, milliseconds: 20 a second. */
export const LOOK_GAP_MS = 50;
/** The pins are most of a look: while none moves they come this often, milliseconds, and for this long after the last one did. */
export const STILL_PINS_GAP_MS = 500;
export const MOVED_PINS_DURATION_MS = 200;
/** Where the game stands is told this often with nothing new, milliseconds, for a game that missed a word. */
export const TOLD_GAP_MS = 2000;
/** Up to four bowlers on the lane; a room takes no one else. */
export const MAXIMUM_BOWLER_COUNT = 4;
/** The stages of a throw as a look says them. */
const THROW_STAGES = ["aiming", "approach", "rolling", "settling"];

const isNumber = (given) => typeof given === "number" && Number.isFinite(given);
const isInside = (given, reachNumber) => isNumber(given) && Math.abs(given) <= reachNumber;
/** A place as { x, y, z }, each inside reach, or null. */
function readPlace(given, reachNumber) {
  if (given === null || typeof given !== "object" || !isInside(given.x, reachNumber) || !isInside(given.y, reachNumber) || !isInside(given.z, reachNumber)) return null;
  return { x: given.x, y: given.y, z: given.z };
}
/** A turn as a quaternion { x, y, z, w } of length about 1, or null. */
function readTurn(given) {
  if (given === null || typeof given !== "object" || ![given.x, given.y, given.z, given.w].every((part) => isInside(part, 1.01))) return null;
  return Math.abs(Math.hypot(given.x, given.y, given.z, given.w) - 1) < 0.05 ? { x: given.x, y: given.y, z: given.z, w: given.w } : null;
}
const short = (number, placeCount = 3) => Math.round(number * 10 ** placeCount) / 10 ** placeCount;

/**
 * How the lane looks, as the bowler's game sends it, or null for anything else: { atMs, stage, bowlerM, armWay,
 * walkSpeedMPerSec, isSwinging, curvePct, ballM, ballTurn, isBallRolling, isInGutter, pins } where pins is ten
 * { positionM, turn }, or null while they stand where the last look with pins had them.
 */
export function readLook(look) {
  if (look === null || typeof look !== "object" || !isNumber(look.atMs) || !THROW_STAGES.includes(look.stage)) return null;
  if (!isInside(look.walkSpeedMPerSec, 5) || typeof look.isSwinging !== "boolean" || !isInside(look.curvePct, 100) || typeof look.isBallRolling !== "boolean" || typeof look.isInGutter !== "boolean") return null;
  const bowlerM = readPlace(look.bowlerM, 30);
  const armWay = readPlace(look.armWay, 1.01);
  const ballM = readPlace(look.ballM, 40);
  const ballTurn = readTurn(look.ballTurn);
  if (!bowlerM || !armWay || !ballM || !ballTurn) return null;
  const read = { atMs: look.atMs, stage: look.stage, bowlerM, armWay, walkSpeedMPerSec: look.walkSpeedMPerSec, isSwinging: look.isSwinging, curvePct: look.curvePct, ballM, ballTurn, isBallRolling: look.isBallRolling, isInGutter: look.isInGutter };
  if (look.pins === null) return { ...read, pins: null };
  if (!Array.isArray(look.pins) || look.pins.length !== PIN_COUNT) return null;
  const pins = look.pins.map((pin) => (pin && typeof pin === "object" ? { positionM: readPlace(pin.positionM, 40), turn: readTurn(pin.turn) } : null));
  if (pins.some((pin) => !pin || !pin.positionM || !pin.turn)) return null;
  return { ...read, pins };
}

/** A look kept to a millimetre's step, for the wire. */
export function wireLook(look) {
  const place = (vector) => ({ x: short(vector.x), y: short(vector.y), z: short(vector.z) });
  const turn = (quaternion) => ({ x: short(quaternion.x, 4), y: short(quaternion.y, 4), z: short(quaternion.z, 4), w: short(quaternion.w, 4) });
  return { atMs: Math.round(look.atMs), stage: look.stage, bowlerM: place(look.bowlerM), armWay: place(look.armWay), walkSpeedMPerSec: short(look.walkSpeedMPerSec), isSwinging: look.isSwinging, curvePct: short(look.curvePct, 1), ballM: place(look.ballM), ballTurn: turn(look.ballTurn), isBallRolling: look.isBallRolling, isInGutter: look.isInGutter, pins: look.pins.map((pin) => ({ positionM: place(pin.positionM), turn: turn(pin.turn) })) };
}

/** A throw's word to the judge, or null: { throwNumber, knockedCount }. */
function readThrown(thrown) {
  if (thrown === null || typeof thrown !== "object" || !Number.isInteger(thrown.throwNumber) || thrown.throwNumber < 0) return null;
  if (!Number.isInteger(thrown.knockedCount) || thrown.knockedCount < 0 || thrown.knockedCount > PIN_COUNT) return null;
  return { throwNumber: thrown.throwNumber, knockedCount: thrown.knockedCount };
}

/** What the judge told, as it came over the room, or null for anything else: a game draws only what's exactly this. */
export function readTold(told) {
  if (told === null || typeof told !== "object" || !Array.isArray(told.bowlerIds) || told.bowlerIds.length > MAXIMUM_BOWLER_COUNT || !told.bowlerIds.every((playerId) => typeof playerId === "string")) return null;
  if (!Array.isArray(told.throws) || told.throws.length !== told.bowlerIds.length) return null;
  if (!told.throws.every((throws) => Array.isArray(throws) && throws.length <= 21 && throws.every((pins) => Number.isInteger(pins) && pins >= 0 && pins <= PIN_COUNT))) return null;
  if (typeof told.isGameOn !== "boolean" || typeof told.isGameOver !== "boolean" || !Number.isInteger(told.throwNumber) || !(told.upIndex === null || (Number.isInteger(told.upIndex) && told.upIndex >= 0 && told.upIndex < told.bowlerIds.length))) return null;
  return { bowlerIds: [...told.bowlerIds], throws: told.throws.map((throws) => [...throws]), isGameOn: told.isGameOn, isGameOver: told.isGameOver, throwNumber: told.throwNumber, upIndex: told.upIndex };
}

/**
 * Whose turn it is: the bowler with the earliest frame still to bowl, the first in order among equals; each bowls their
 * whole frame. Answers their index in throws, or null when every game is done.
 */
function upIndexOf(throws) {
  let best = null;
  throws.forEach((each, bowlerIndex) => {
    const next = nextThrow(each);
    if (next && (best === null || next.frameIndex < best.frameIndex)) best = { frameIndex: next.frameIndex, bowlerIndex };
  });
  return best?.bowlerIndex ?? null;
}

/**
 * The judge. Answers:
 *
 * - seat(playerIds): who is in the room, in the order they joined; the first is the room's maker. A bowler who leaves
 *   is taken off the lane; someone who joins mid-game watches until the next.
 * - hear(playerId, eventName, payload): a word from a player (start, a throw). Answers whether the game changed.
 * - told(): where the game stands, for every game to draw: plain JSON.
 * - kept() and restore(kept): the same, for a game server's state.
 */
export function createLaneJudge() {
  let presentIds = [];
  let bowlerIds = [];
  let throws = [];
  let isGameOn = false;
  let throwNumber = 0;

  const isGameOver = () => isGameOn && bowlerIds.length > 0 && throws.every((each) => scoreFrames(each).isDone);

  function told() {
    return { bowlerIds: [...bowlerIds], throws: throws.map((each) => [...each]), isGameOn, isGameOver: isGameOver(), throwNumber, upIndex: isGameOn ? upIndexOf(throws) : null };
  }

  return {
    seat(playerIds) {
      const isSame = playerIds.length === presentIds.length && playerIds.every((playerId, index) => playerId === presentIds[index]);
      presentIds = playerIds.slice(0, MAXIMUM_BOWLER_COUNT);
      const keptIndexes = bowlerIds.map((playerId, index) => (presentIds.includes(playerId) ? index : -1)).filter((index) => index !== -1);
      if (keptIndexes.length === bowlerIds.length) return !isSame;
      // Someone left: the lane goes on without them. If it was their turn, the next bowler's starts.
      const upIndex = isGameOn ? upIndexOf(throws) : null;
      const wasUpId = upIndex === null ? null : bowlerIds[upIndex];
      bowlerIds = keptIndexes.map((index) => bowlerIds[index]);
      throws = keptIndexes.map((index) => throws[index]);
      if (bowlerIds.length === 0) isGameOn = false;
      if (wasUpId !== null && !bowlerIds.includes(wasUpId)) throwNumber += 1;
      return true;
    },
    hear(playerId, eventName, payload) {
      if (eventName === START_EVENT_NAME) {
        if (playerId !== presentIds[0] || (isGameOn && !isGameOver())) return false;
        bowlerIds = [...presentIds];
        throws = bowlerIds.map(() => []);
        isGameOn = true;
        throwNumber += 1;
        return true;
      }
      if (eventName === THROWN_EVENT_NAME) {
        const thrown = readThrown(payload);
        const upIndex = isGameOn ? upIndexOf(throws) : null;
        if (!thrown || upIndex === null || bowlerIds[upIndex] !== playerId || thrown.throwNumber !== throwNumber) return false;
        const next = nextThrow(throws[upIndex]);
        if (thrown.knockedCount > next.standingPinCount) return false;
        throws[upIndex] = [...throws[upIndex], thrown.knockedCount];
        throwNumber += 1;
        return true;
      }
      return false;
    },
    told,
    kept: told,
    restore(kept) {
      const told = readTold(kept);
      if (!told) return false;
      ({ bowlerIds, throws, isGameOn, throwNumber } = told);
      // A throw under way when the judge was lost is bowled again.
      throwNumber += 1;
      return true;
    },
  };
}
