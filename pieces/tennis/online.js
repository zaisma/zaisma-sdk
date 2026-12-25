// A match between two rooms: each player's own game plays their side, and one judge rules on the whole match for both.
// The judge is the game server (zaisma-server/index.js), or with no server code the host's game. Nothing here draws
// or imports a piece, so the game and its game server share this file as it is.
//
// Each player's game runs the rally with its own player on the near side: its racket meets the ball at once, the shot
// goes to the judge, and the judge passes it on to the other game, which flies the ball from where it was hit, on the
// room's clock, so both see it in the same place. The judge runs the same rally a quarter of a second behind the room's
// clock, so a shot that is on its way still arrives in time: it takes a shot only if the ball was there to be hit, by
// the side it was coming to, and calls every bounce, net, let and fault from its own run. The score is the judge's.
//
// What's sent is in the first player's (seat 0's) court: the other player's game turns it round, so each sees the
// court from their own end.
import { createRally } from "./rally.js";
import { scoreMatch } from "./rules.js";

/** A shot: a player tells the judge the shot it hit, and the judge tells everyone the shots it passes on. */
export const SHOT_EVENT_NAME = "shot";
/** A serve's toss, the same way. */
export const TOSS_EVENT_NAME = "toss";
/** Where a player is and how they hold their racket, from their game to the other's, latest only. */
export const BODY_EVENT_NAME = "body";
/** A player is ready to play: on the court, or pressing Again after a game. */
export const READY_EVENT_NAME = "ready";
/** Where the game stands, from the judge to everyone. */
export const MATCH_EVENT_NAME = "match";
/** Every event a room of this game carries. */
export const EVENT_NAMES = [SHOT_EVENT_NAME, TOSS_EVENT_NAME, BODY_EVENT_NAME, READY_EVENT_NAME, MATCH_EVENT_NAME];
/** A player's game says where they are this often, milliseconds: 20 a second, out of the 30 messages a room takes. */
export const BODY_GAP_MS = 50;
/** Where the game stands is told this often with nothing new, milliseconds, for a game that missed a word. */
export const TOLD_GAP_MS = 2000;
/** Two players play; a room takes no one else. */
export const SEAT_COUNT = 2;

/** One step of the judge's rally, milliseconds. */
const STEP_MS = 1000 / 240;
/** How far behind the room's clock the judge runs, milliseconds: a shot that takes longer than this to arrive is too late. */
const JUDGE_BEHIND_MS = 250;
/** The judge never runs further behind than this, milliseconds: after a stall it starts again from now. */
const LONGEST_CATCH_UP_MS = 1000;
/** The wait before the first serve, between points, after a game, and before a second serve or a let's serve again, milliseconds. */
const FIRST_SERVE_DELAY_MS = 1500;
const BETWEEN_POINTS_DELAY_MS = 900;
const AFTER_GAME_DELAY_MS = 1500;
const SERVE_AGAIN_DELAY_MS = 300;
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
  return shot && (taken.seatIndex === 0 || taken.seatIndex === 1) ? { ...shot, seatIndex: taken.seatIndex } : null;
}

/** A serve's toss as a player sends it, or null. */
function readToss(toss) {
  if (toss === null || typeof toss !== "object" || !isNumber(toss.atMs)) return null;
  const positionM = readVector(toss.positionM, 30);
  return positionM ? { atMs: toss.atMs, positionM } : null;
}

/** A toss the judge passed on, or null. */
export function readTakenToss(taken) {
  const toss = readToss(taken);
  return toss && (taken.seatIndex === 0 || taken.seatIndex === 1) ? { ...toss, seatIndex: taken.seatIndex } : null;
}

/** Where a player is, as their game sends it, or null. */
export function readBody(body) {
  if (body === null || typeof body !== "object" || !isNumber(body.atMs) || !isInside(body.shoulderHeightM, 3) || (body.handSide !== "left" && body.handSide !== "right")) return null;
  const positionM = readVector(body.positionM, 40, true);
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
  toss: (toss) => ({ atMs: Math.round(toss.atMs), positionM: shortVector(toss.positionM) }),
  body: (body) => ({ atMs: Math.round(body.atMs), positionM: shortVector(body.positionM), velocityMPerSec: shortVector(body.velocityMPerSec), shoulderHeightM: short(body.shoulderHeightM), handSide: body.handSide, way: shortVector(body.way), face: shortVector(body.face), handShare: body.handShare ? shortVector(body.handShare) : null }),
};

/** Turns a place or speed in one seat's court into the other's: half a turn round the middle of the net. Ways the same. */
export function turnRound(vector) {
  return vector.y === undefined ? { x: -vector.x, z: -vector.z } : { x: -vector.x, y: vector.y, z: -vector.z };
}

/** What the judge told, as it came over the room, or null for anything else: a game draws only what's exactly this. */
export function readTold(told) {
  if (told === null || typeof told !== "object" || !Array.isArray(told.seatIds) || told.seatIds.length !== SEAT_COUNT) return null;
  if (!told.seatIds.every((playerId) => playerId === null || typeof playerId === "string")) return null;
  if (!isNumber(told.pointNumber) || !(told.serverSeatIndex === 0 || told.serverSeatIndex === 1) || (told.courtSide !== "deuce" && told.courtSide !== "ad") || typeof told.isSecondServe !== "boolean") return null;
  if (!Array.isArray(told.pointWinnerSeats) || told.pointWinnerSeats.length > 400 || !told.pointWinnerSeats.every((seatIndex) => seatIndex === 0 || seatIndex === 1)) return null;
  if (typeof told.isPointOn !== "boolean" || typeof told.isMatchOver !== "boolean" || !Array.isArray(told.readyIds)) return null;
  let call = null;
  if (told.call !== null) {
    const { call: said, winnerSeatIndex, isFault, isLet, pointNumber } = told.call ?? {};
    if (typeof said !== "string" || said.length > 40 || !(winnerSeatIndex === null || winnerSeatIndex === 0 || winnerSeatIndex === 1) || typeof isFault !== "boolean" || typeof isLet !== "boolean" || !isNumber(pointNumber)) return null;
    call = { call: said, winnerSeatIndex, isFault, isLet, pointNumber };
  }
  return { seatIds: [...told.seatIds], pointNumber: told.pointNumber, isPointOn: told.isPointOn, serverSeatIndex: told.serverSeatIndex, courtSide: told.courtSide, isSecondServe: told.isSecondServe, pointWinnerSeats: [...told.pointWinnerSeats], call, isMatchOver: told.isMatchOver, readyIds: told.readyIds.filter((playerId) => typeof playerId === "string").slice(0, SEAT_COUNT) };
}

/**
 * The judge. Each new serve (a second serve, or a let's serve again, too) is a point number of its own. Answers:
 *
 * - seat(playerIds): who is in the room, in the order they joined. The first two play, the room's maker on seat 0;
 *   a seat that empties goes to whoever is next, and the game starts again whenever the two change.
 * - hear(playerId, eventName, payload, nowMs): a word from a player (a shot, a drop, ready). Answers what to pass on
 *   to everyone at once ({ eventName, payload }) or null: shots and drops go on as they come, and are judged as the
 *   judge's run reaches them.
 * - run(nowMs): runs the game up to a quarter second behind nowMs. Answers whether where the game stands changed.
 * - told(): where the game stands, for every game to draw: plain JSON.
 * - kept() and restore(kept): the game's score as plain JSON, for a game server's state.
 */
export function createMatchJudge() {
  const remote = { kind: "remote", read: () => null };
  let seatIds = [null, null];
  let readyIds = [];
  let rally = null;
  let judgedMs = null;
  let pointNumber = 0;
  let isPointOn = false;
  let serve = { serverSide: 0, courtSide: "deuce", isSecondServe: false };
  let pointWinnerSeats = [];
  let isMatchOver = false;
  let isMatchOn = false;
  let call = null;
  let nextServeAtMs = null;
  let waiting = [];
  let isChanged = true;

  function startRally() {
    rally = createRally({
      sides: [remote, remote],
      isCalling: true,
      onEvent: (kind, details) => {
        if (kind !== "call") return;
        call = { call: details.call, winnerSeatIndex: details.winnerSide ?? null, isFault: details.isFault === true, isLet: details.call === "Let", pointNumber };
        isChanged = true;
      },
    });
  }
  startRally();

  function resetMatch() {
    startRally();
    isPointOn = false;
    pointWinnerSeats = [];
    serve = { ...serve, isSecondServe: false };
    isMatchOver = false;
    isMatchOn = false;
    call = null;
    waiting = [];
    nextServeAtMs = null;
    readyIds = readyIds.filter((playerId) => seatIds.includes(playerId));
    isChanged = true;
  }

  /** One step of the judge's run: the words due, the rally, and the points that start and end. */
  function step() {
    judgedMs += STEP_MS;
    waiting.sort((first, second) => first.atMs - second.atMs);
    while (waiting.length && waiting[0].atMs <= judgedMs) {
      const word = waiting.shift();
      const agoSec = Math.max(0, (judgedMs - word.atMs) / 1000);
      if (word.eventName === TOSS_EVENT_NAME) rally.takeToss({ side: word.seatIndex, positionM: word.positionM }, agoSec);
      else rally.takeShot({ side: word.seatIndex, ...word }, agoSec);
    }
    rally.update(STEP_MS / 1000);
    if (isPointOn && rally.stage() === null) {
      isPointOn = false;
      const outcome = rally.lastOutcome();
      if (outcome.isLet || outcome.isFault) {
        // A let serves again; a first serve's fault gives the second.
        if (outcome.isFault) serve = { ...serve, isSecondServe: true };
        nextServeAtMs = judgedMs + SERVE_AGAIN_DELAY_MS;
      } else {
        const gamesBefore = scoreMatch(pointWinnerSeats).games;
        pointWinnerSeats.push(outcome.winnerSide);
        const scored = scoreMatch(pointWinnerSeats);
        isMatchOver = scored.winnerSide !== null;
        const isGameWon = scored.games[0] + scored.games[1] !== gamesBefore[0] + gamesBefore[1];
        serve = { ...serve, isSecondServe: false };
        nextServeAtMs = judgedMs + (isGameWon ? AFTER_GAME_DELAY_MS : BETWEEN_POINTS_DELAY_MS);
      }
      isChanged = true;
    }
    if (isMatchOn && !isPointOn && !isMatchOver && nextServeAtMs !== null && judgedMs >= nextServeAtMs) {
      const scored = scoreMatch(pointWinnerSeats);
      serve = { serverSide: scored.serverSide, courtSide: scored.courtSide, isSecondServe: serve.isSecondServe };
      pointNumber += 1;
      isPointOn = true;
      call = null;
      waiting = [];
      rally.playPoint(serve);
      isChanged = true;
    }
  }

  return {
    get seatIds() {
      return seatIds;
    },
    seat(presentIds) {
      const seated = seatIds.map((playerId) => (playerId !== null && presentIds.includes(playerId) ? playerId : null));
      const others = presentIds.filter((playerId) => !seated.includes(playerId));
      for (let seatIndex = 0; seatIndex < SEAT_COUNT; seatIndex += 1) if (seated[seatIndex] === null && others.length > 0) seated[seatIndex] = others.shift();
      if (seated[0] === seatIds[0] && seated[1] === seatIds[1]) return false;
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
      const word = eventName === SHOT_EVENT_NAME ? readShot(payload) : eventName === TOSS_EVENT_NAME ? readToss(payload) : null;
      if (!word || !isPointOn || waiting.length >= MAXIMUM_WAITING_WORD_COUNT) return null;
      // The room's clock is the judge's: a word from too far back or ahead is held to what could be true.
      word.atMs = Math.max(nowMs - OLDEST_WORD_MS, Math.min(nowMs + NEWEST_WORD_MS, word.atMs));
      waiting.push({ eventName, seatIndex, ...word });
      return { eventName, payload: { ...(eventName === SHOT_EVENT_NAME ? wire.shot(word) : wire.toss(word)), seatIndex } };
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
      return { seatIds: [...seatIds], pointNumber, isPointOn, serverSeatIndex: serve.serverSide, courtSide: serve.courtSide, isSecondServe: serve.isSecondServe, pointWinnerSeats: [...pointWinnerSeats], call, isMatchOver, readyIds: [...readyIds] };
    },
    kept() {
      return { seatIds: [...seatIds], pointWinnerSeats: [...pointWinnerSeats], isMatchOn, isMatchOver, pointNumber, readyIds: [...readyIds] };
    },
    restore(kept) {
      if (kept === null || typeof kept !== "object" || !Array.isArray(kept.seatIds) || kept.seatIds.length !== SEAT_COUNT || !Array.isArray(kept.pointWinnerSeats)) return false;
      seatIds = kept.seatIds.map((playerId) => (typeof playerId === "string" ? playerId : null));
      pointWinnerSeats = kept.pointWinnerSeats.filter((seatIndex) => seatIndex === 0 || seatIndex === 1);
      isMatchOn = kept.isMatchOn === true;
      isMatchOver = kept.isMatchOver === true;
      pointNumber = isNumber(kept.pointNumber) ? kept.pointNumber : 0;
      // A game kept by an older game server names nobody ready.
      readyIds = Array.isArray(kept.readyIds) ? kept.readyIds.filter((playerId) => seatIds.includes(playerId)) : [];
      serve = { ...serve, isSecondServe: false };
      // A point under way when the judge was lost is played again.
      nextServeAtMs = isMatchOn && !isMatchOver ? -Infinity : null;
      isChanged = true;
      return true;
    },
  };
}
