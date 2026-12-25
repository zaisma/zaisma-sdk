// A game across rooms, singles or doubles: each player's own game plays their part, and one judge rules on the whole
// game for everyone.
// The judge is the game server (zaisma-server/index.js), or with no server code the host's game. Nothing here draws
// or imports a piece, so the game and its game server share this file as it is.
//
// Each player's game runs the rally with its own player on the near side: its paddle meets the ball at once, the shot
// goes to the judge, and the judge passes it on to the other games, which fly the ball from where it was hit, on the
// room's clock, so both see it in the same place. The judge runs the same rally a quarter of a second behind the room's
// clock, so a shot that is on its way still arrives in time: it takes a shot only if the ball was there to be hit, by
// the side it was coming to, and calls every bounce, net and fault from its own run. The score is the judge's.
//
// Seats: a room plays singles (two seats) or doubles (four). Seat s plays for team s % 2 as its player s / 2 (rounded
// down), which is the rally's own order [near, far, near's partner, far's partner] as seat 0 sees it. What's sent is in
// seat 0's court: a game whose player is on team 1 turns it round, so each sees the court from their own end.
import { createRally } from "./rally.js";
import { scoreDoublesGame, scoreGame } from "./rules.js";

/** A shot: a player tells the judge the shot it hit, and the judge tells everyone the shots it passes on. */
export const SHOT_EVENT_NAME = "shot";
/** A serve's drop, the same way. */
export const DROP_EVENT_NAME = "drop";
/** Where a player is and how they hold their paddle, from their game to the others', latest only. */
export const BODY_EVENT_NAME = "body";
/** A player is ready to play: on the court, or pressing Again after a game. */
export const READY_EVENT_NAME = "ready";
/** Where the game stands, from the judge to everyone. */
export const MATCH_EVENT_NAME = "match";
/** Every event a room of this game carries. */
export const EVENT_NAMES = [SHOT_EVENT_NAME, DROP_EVENT_NAME, BODY_EVENT_NAME, READY_EVENT_NAME, MATCH_EVENT_NAME];
/** A player's game says where they are this often, milliseconds: 20 a second, out of the 30 messages a player sends a room. */
export const BODY_GAP_MS = 50;
/** Where the game stands is told this often with nothing new, milliseconds, for a game that missed a word. */
export const TOLD_GAP_MS = 2000;
/** A room seats two players for singles or four for doubles, and no one else. */
export const SINGLES_SEAT_COUNT = 2;
export const DOUBLES_SEAT_COUNT = 4;
/** A seat count a room may have, or null for anything else. */
export const readSeatCount = (given) => (given === SINGLES_SEAT_COUNT || given === DOUBLES_SEAT_COUNT ? given : null);
const isSeatIndex = (given) => Number.isInteger(given) && given >= 0 && given < DOUBLES_SEAT_COUNT;
const isCourtSide = (given) => given === "right" || given === "left";

/** One step of the judge's rally, milliseconds: the ball's own step. */
const STEP_MS = 1000 / 240;
/** How far behind the room's clock the judge runs, milliseconds: a shot that takes longer than this to arrive is too late. */
const JUDGE_BEHIND_MS = 250;
/** The judge never runs further behind than this, milliseconds: after a stall it starts again from now. */
const LONGEST_CATCH_UP_MS = 1000;
/** The wait before the first serve, between points, and after a side out, milliseconds. */
const FIRST_SERVE_DELAY_MS = 1500;
const BETWEEN_POINTS_DELAY_MS = 600;
const SIDE_OUT_DELAY_MS = 1100;
/** A word is said to have happened at most this long ago, or this far ahead on the room's clock, milliseconds. */
const OLDEST_WORD_MS = 1500;
const NEWEST_WORD_MS = 200;
/** The judge keeps at most this many words waiting. */
const MAXIMUM_WAITING_WORD_COUNT = 32;

const isNumber = (given) => typeof given === "number" && Number.isFinite(given);
const isInside = (given, reachNumber) => isNumber(given) && Math.abs(given) <= reachNumber;
/** A place or a speed as { x, y, z }, each inside reach, or null for anything else. */
function readVector(given, reachNumber, isFlat = false) {
  if (given === null || typeof given !== "object" || !isInside(given.x, reachNumber) || !isInside(given.z, reachNumber)) return null;
  if (isFlat) return { x: given.x, z: given.z };
  return isInside(given.y, reachNumber) ? { x: given.x, y: given.y, z: given.z } : null;
}
/** A way of length about 1, or null. */
function readWay(given) {
  const way = readVector(given, 1.01);
  return way && Math.abs(Math.hypot(way.x, way.y, way.z) - 1) < 0.05 ? way : null;
}
/** A number kept to a millimetre's step, for the wire. */
const short = (number) => Math.round(number * 1000) / 1000;
const shortVector = (vector) => (vector.y === undefined ? { x: short(vector.x), z: short(vector.z) } : { x: short(vector.x), y: short(vector.y), z: short(vector.z) });

/** A shot as a player sends it (atMs on the room's clock), or null for anything else. */
function readShot(shot) {
  if (shot === null || typeof shot !== "object" || !isNumber(shot.atMs) || typeof shot.isServe !== "boolean" || !isInside(shot.spinPct, 100)) return null;
  const positionM = readVector(shot.positionM, 30);
  const velocityMPerSec = readVector(shot.velocityMPerSec, 60);
  const hitterPositionM = readVector(shot.hitterPositionM, 30, true);
  if (!positionM || !velocityMPerSec || !hitterPositionM) return null;
  return { atMs: shot.atMs, positionM, velocityMPerSec, spinPct: shot.spinPct, isServe: shot.isServe, hitterPositionM };
}

/** A shot the judge passed on: a shot and the seat that hit it, or null. */
export function readTakenShot(taken) {
  const shot = readShot(taken);
  return shot && isSeatIndex(taken.seatIndex) ? { ...shot, seatIndex: taken.seatIndex } : null;
}

/** A serve's drop as a player sends it, or null. */
function readDrop(drop) {
  if (drop === null || typeof drop !== "object" || !isNumber(drop.atMs)) return null;
  const positionM = readVector(drop.positionM, 30);
  return positionM ? { atMs: drop.atMs, positionM } : null;
}

/** A drop the judge passed on, or null. */
export function readTakenDrop(taken) {
  const drop = readDrop(taken);
  return drop && isSeatIndex(taken.seatIndex) ? { ...drop, seatIndex: taken.seatIndex } : null;
}

/** Where a player is, as their game sends it, or null. */
export function readBody(body) {
  if (body === null || typeof body !== "object" || !isNumber(body.atMs) || !isInside(body.shoulderHeightM, 3) || (body.handSide !== "left" && body.handSide !== "right")) return null;
  const positionM = readVector(body.positionM, 30, true);
  const velocityMPerSec = readVector(body.velocityMPerSec, 20, true);
  const way = readWay(body.way);
  const face = readWay(body.face);
  const handShare = body.handShare === null ? null : readVector(body.handShare, 2);
  if (!positionM || !velocityMPerSec || !way || !face || (body.handShare !== null && !handShare)) return null;
  return { atMs: body.atMs, positionM, velocityMPerSec, shoulderHeightM: body.shoulderHeightM, handSide: body.handSide, way, face, handShare };
}

/** The shapes above, made for the wire: numbers to a millimetre. */
export const wire = {
  shot: (shot) => ({ atMs: Math.round(shot.atMs), positionM: shortVector(shot.positionM), velocityMPerSec: shortVector(shot.velocityMPerSec), spinPct: short(shot.spinPct), isServe: shot.isServe, hitterPositionM: shortVector(shot.hitterPositionM) }),
  drop: (drop) => ({ atMs: Math.round(drop.atMs), positionM: shortVector(drop.positionM) }),
  body: (body) => ({ atMs: Math.round(body.atMs), positionM: shortVector(body.positionM), velocityMPerSec: shortVector(body.velocityMPerSec), shoulderHeightM: short(body.shoulderHeightM), handSide: body.handSide, way: shortVector(body.way), face: shortVector(body.face), handShare: body.handShare ? shortVector(body.handShare) : null }),
};

/** Turns a place or speed in one team's court into the other's: half a turn round the middle of the net. */
export function turnRound(vector) {
  return vector.y === undefined ? { x: -vector.x, z: -vector.z } : { x: -vector.x, y: vector.y, z: -vector.z };
}

/** What the judge told, as it came over the room, or null for anything else: a game draws only what's exactly this. */
export function readTold(told) {
  if (told === null || typeof told !== "object" || !Array.isArray(told.seatIds) || readSeatCount(told.seatIds.length) === null) return null;
  if (!told.seatIds.every((playerId) => playerId === null || typeof playerId === "string")) return null;
  if (!isNumber(told.pointNumber) || !isSeatIndex(told.serverSeatIndex) || told.serverSeatIndex >= told.seatIds.length || !isCourtSide(told.courtSide)) return null;
  // Doubles: the court each seat stands in to start the point, by seat; null in singles.
  const isDoubles = told.seatIds.length === DOUBLES_SEAT_COUNT;
  if (isDoubles ? !Array.isArray(told.seatCourtSides) || told.seatCourtSides.length !== DOUBLES_SEAT_COUNT || !told.seatCourtSides.every(isCourtSide) : told.seatCourtSides !== null) return null;
  if (!Array.isArray(told.rallyWinnerSides) || told.rallyWinnerSides.length > 200 || !told.rallyWinnerSides.every((side) => side === 0 || side === 1)) return null;
  if (typeof told.isPointOn !== "boolean" || typeof told.isMatchOver !== "boolean" || !Array.isArray(told.readyIds)) return null;
  let call = null;
  if (told.call !== null) {
    if (typeof told.call !== "object" || typeof told.call.call !== "string" || told.call.call.length > 40 || !(told.call.winnerSide === 0 || told.call.winnerSide === 1) || !isNumber(told.call.pointNumber)) return null;
    call = { call: told.call.call, winnerSide: told.call.winnerSide, pointNumber: told.call.pointNumber };
  }
  return { seatIds: [...told.seatIds], pointNumber: told.pointNumber, isPointOn: told.isPointOn, serverSeatIndex: told.serverSeatIndex, courtSide: told.courtSide, seatCourtSides: isDoubles ? [...told.seatCourtSides] : null, rallyWinnerSides: [...told.rallyWinnerSides], call, isMatchOver: told.isMatchOver, readyIds: told.readyIds.filter((playerId) => typeof playerId === "string").slice(0, told.seatIds.length) };
}

/**
 * The judge. Answers:
 *
 * - seat(playerIds): who is in the room, in the order they joined. The first seatCount play, the room's maker on seat
 *   0 and the next across the net; a seat that empties goes to whoever is next, and the game starts again whenever the
 *   players change.
 * - hear(playerId, eventName, payload, nowMs): a word from a player (a shot, a drop, ready). Answers what to pass on
 *   to everyone at once ({ eventName, payload }) or null: shots and drops go on as they come, and are judged as the
 *   judge's run reaches them.
 * - run(nowMs): runs the game up to a quarter second behind nowMs. Answers whether where the game stands changed.
 * - told(): where the game stands, for every game to draw: plain JSON.
 * - kept() and restore(kept): the game's score as plain JSON, for a game server's state.
 *
 * seatCount is SINGLES_SEAT_COUNT or DOUBLES_SEAT_COUNT.
 */
export function createMatchJudge({ seatCount = SINGLES_SEAT_COUNT } = {}) {
  const isDoubles = seatCount === DOUBLES_SEAT_COUNT;
  const remote = { kind: "remote", read: () => null };
  let seatIds = Array(seatCount).fill(null);
  let readyIds = [];
  let rally = null;
  let judgedMs = null;
  let pointNumber = 0;
  let isPointOn = false;
  let serve = { serverSide: 0, serverMemberIndex: 0, courtSide: "right", courts: isDoubles ? scoreDoublesGame([], 0).courts : null };
  /** Which team won each rally: 0 is seat 0's team. */
  let rallyWinnerSides = [];
  let isMatchOver = false;
  let isMatchOn = false;
  let call = null;
  let nextServeAtMs = null;
  let waiting = [];
  let isChanged = true;

  function startRally() {
    rally = createRally({
      sides: [remote, remote],
      partners: isDoubles ? [remote, remote] : null,
      isCalling: true,
      onEvent: (kind, details) => {
        if (kind !== "call" || details.winnerSide === undefined) return;
        call = { call: details.call, winnerSide: details.winnerSide, pointNumber };
        isChanged = true;
      },
    });
  }
  startRally();

  function resetMatch() {
    startRally();
    isPointOn = false;
    rallyWinnerSides = [];
    isMatchOver = false;
    isMatchOn = false;
    call = null;
    waiting = [];
    nextServeAtMs = null;
    readyIds = readyIds.filter((playerId) => seatIds.includes(playerId));
    isChanged = true;
  }

  /** The game so far, as singles or doubles is scored. */
  const scored = () => (isDoubles ? scoreDoublesGame : scoreGame)(rallyWinnerSides, 0);

  /** One step of the judge's run: the words due, the rally, and the points that start and end. */
  function step() {
    judgedMs += STEP_MS;
    waiting.sort((first, second) => first.atMs - second.atMs);
    while (waiting.length && waiting[0].atMs <= judgedMs) {
      const word = waiting.shift();
      const agoSec = Math.max(0, (judgedMs - word.atMs) / 1000);
      if (word.eventName === DROP_EVENT_NAME) rally.takeDrop({ side: word.seatIndex % 2, playerIndex: word.seatIndex, positionM: word.positionM }, agoSec);
      else rally.takeShot({ ...word, side: word.seatIndex % 2, playerIndex: word.seatIndex }, agoSec);
    }
    rally.update(STEP_MS / 1000);
    if (isPointOn && rally.stage() === null) {
      isPointOn = false;
      const outcome = rally.lastOutcome();
      const isSideOut = outcome.winnerSide !== serve.serverSide;
      rallyWinnerSides.push(outcome.winnerSide);
      isMatchOver = scored().winnerSide !== null;
      nextServeAtMs = judgedMs + (isSideOut ? SIDE_OUT_DELAY_MS : BETWEEN_POINTS_DELAY_MS);
      isChanged = true;
    }
    if (isMatchOn && !isPointOn && !isMatchOver && nextServeAtMs !== null && judgedMs >= nextServeAtMs) {
      const now = scored();
      serve = { serverSide: now.serverSide, serverMemberIndex: now.serverMemberIndex ?? 0, courtSide: now.courtSide, courts: now.courts ?? null };
      pointNumber += 1;
      isPointOn = true;
      call = null;
      waiting = [];
      rally.playPoint(serve);
      isChanged = true;
    }
  }

  return {
    seatCount,
    get seatIds() {
      return seatIds;
    },
    seat(presentIds) {
      const seated = seatIds.map((playerId) => (playerId !== null && presentIds.includes(playerId) ? playerId : null));
      const others = presentIds.filter((playerId) => !seated.includes(playerId));
      for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) if (seated[seatIndex] === null && others.length > 0) seated[seatIndex] = others.shift();
      if (seated.every((playerId, seatIndex) => playerId === seatIds[seatIndex])) return false;
      // Whoever was playing is still on the court: they stay ready, so the game starts again once the empty seat is taken.
      if (isMatchOn && !isMatchOver) readyIds = seatIds.filter((playerId) => playerId !== null && seated.includes(playerId));
      seatIds = seated;
      resetMatch();
      return true;
    },
    hear(playerId, eventName, payload, nowMs) {
      const seatIndex = seatIds.indexOf(playerId);
      if (seatIndex === -1 || playerId === null) return null;
      if (eventName === READY_EVENT_NAME) {
        if (!readyIds.includes(playerId)) readyIds = [...readyIds, playerId];
        isChanged = true;
        return null;
      }
      const word = eventName === SHOT_EVENT_NAME ? readShot(payload) : eventName === DROP_EVENT_NAME ? readDrop(payload) : null;
      if (!word || !isPointOn || waiting.length >= MAXIMUM_WAITING_WORD_COUNT) return null;
      // The room's clock is the judge's: a word from too far back or ahead is held to what could be true.
      word.atMs = Math.max(nowMs - OLDEST_WORD_MS, Math.min(nowMs + NEWEST_WORD_MS, word.atMs));
      waiting.push({ eventName, seatIndex, ...word });
      return { eventName, payload: { ...(eventName === SHOT_EVENT_NAME ? wire.shot(word) : wire.drop(word)), seatIndex } };
    },
    run(nowMs) {
      const untilMs = nowMs - JUDGE_BEHIND_MS;
      if (judgedMs === null || untilMs - judgedMs > LONGEST_CATCH_UP_MS || judgedMs > untilMs + LONGEST_CATCH_UP_MS) judgedMs = untilMs - STEP_MS;
      const isSeated = seatIds.every((playerId) => playerId !== null);
      // Both on the court and ready: the game starts, the first serve a moment later.
      if (isSeated && (!isMatchOn || isMatchOver) && seatIds.every((playerId) => readyIds.includes(playerId))) {
        if (isMatchOver) resetMatch();
        isMatchOn = true;
        readyIds = [];
        nextServeAtMs = judgedMs + FIRST_SERVE_DELAY_MS;
        isChanged = true;
      }
      while (judgedMs + STEP_MS <= untilMs) step();
      const wasChanged = isChanged;
      isChanged = false;
      return wasChanged;
    },
    told() {
      const seatCourtSides = serve.courts ? seatIds.map((playerId, seatIndex) => serve.courts[seatIndex % 2][Math.floor(seatIndex / 2)]) : null;
      return { seatIds: [...seatIds], pointNumber, isPointOn, serverSeatIndex: serve.serverSide + 2 * serve.serverMemberIndex, courtSide: serve.courtSide, seatCourtSides, rallyWinnerSides: [...rallyWinnerSides], call, isMatchOver, readyIds: [...readyIds] };
    },
    kept() {
      return { seatIds: [...seatIds], rallyWinnerSides: [...rallyWinnerSides], isMatchOn, isMatchOver, pointNumber, readyIds: [...readyIds] };
    },
    restore(kept) {
      if (kept === null || typeof kept !== "object" || !Array.isArray(kept.seatIds) || kept.seatIds.length !== seatCount || !Array.isArray(kept.rallyWinnerSides)) return false;
      seatIds = kept.seatIds.map((playerId) => (typeof playerId === "string" ? playerId : null));
      rallyWinnerSides = kept.rallyWinnerSides.filter((side) => side === 0 || side === 1);
      isMatchOn = kept.isMatchOn === true;
      isMatchOver = kept.isMatchOver === true;
      pointNumber = isNumber(kept.pointNumber) ? kept.pointNumber : 0;
      // A game kept by an older game server names nobody ready.
      readyIds = Array.isArray(kept.readyIds) ? kept.readyIds.filter((playerId) => seatIds.includes(playerId)) : [];
      // A point under way when the judge was lost is played again.
      nextServeAtMs = isMatchOn && !isMatchOver ? -Infinity : null;
      isChanged = true;
      return true;
    },
  };
}
