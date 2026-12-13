// A fight between two rooms: the same rules (fight.js), run once for both players by whoever is the word on the
// game, from where each fighter was on the room's clock. That's the game server (zaisma-server/index.js), or with no
// server code the host's game. It reads the motion piece's record, never a player: each fighter's body as the other
// player's game was drawing it, so a cut lands where its attacker saw it land, and each blade as its own player
// swung it. Nothing is drawn here and no piece is imported, so the game and its game server share this file as it is.
import { FIGHT_SETTINGS, bladeOf, bodyParts, createFight } from "./fight.js";

/** The event the word on the fight tells every game with: where the fight stands, and what just happened. */
export const FIGHT_EVENT_NAME = "fight";
/** The event each fighting player sends the word on the fight: where it wants to stand, and the heavy button. */
export const INTENT_EVENT_NAME = "intent";
/** A player says what it wants at most this often, milliseconds, and whenever the heavy button changes. */
export const INTENT_GAP_MS = 100;
/** How long one step of the rules is, on the room's clock, milliseconds. */
const STEP_MS = 16;
/** The rules never run further behind than this, milliseconds: after a stall they start again from now. */
const LONGEST_CATCH_UP_MS = 1000;
/**
 * Where the fight stands is told this often with nothing new, milliseconds; a hit, a clash or a round is told at once.
 * With no server code the host's game does the telling, out of the 30 messages a second a room takes from a player:
 * its own movement is 20 of them, and this is under 7.
 */
export const TOLD_GAP_MS = 150;

/** The hand a fit holds its sword in, and the sword: the right if both do. */
function heldOf(body) {
  return body.held.right ?? body.held.left ?? null;
}

/**
 * The fight's judge. record answers where every fighter was: the motion piece's record on a game server
 * (motionKind(...).onServer(state, room)) or the host's own (net.use(motionKind(...))): { bodyAt, bodySeen,
 * judgeTimeMs }. read turns a fit's packet into joints and what the hands hold (the motion's read). Answers:
 *
 * - seat(playerIds): who is in the room, in the order they joined. The first two fight, left then right; a seat
 *   that empties goes to whoever is next, and the fight starts again whenever the two change.
 * - run(): steps the rules up to the time the record says may be judged. Answers what happened, as fight.js's events.
 * - want(playerId, intent): what a fighting player sent (INTENT_EVENT_NAME, readIntent's answer).
 * - told(events): where the fight stands, for every game to draw: plain JSON.
 * - kept() and restore(kept): the judge as plain JSON, for a game server's state.
 */
export function createFightJudge({ record, read, settings = FIGHT_SETTINGS }) {
  let fight = createFight(settings);
  let playerIds = [null, null];
  let judgedMs = null;
  let wasContinuous = [false, false];

  return {
    get fight() {
      return fight;
    },
    get playerIds() {
      return playerIds;
    },
    seat(presentIds) {
      const seated = playerIds.map((playerId) => (playerId !== null && presentIds.includes(playerId) ? playerId : null));
      const waiting = presentIds.filter((playerId) => !seated.includes(playerId));
      for (let fighterIndex = 0; fighterIndex < 2; fighterIndex += 1) if (seated[fighterIndex] === null && waiting.length > 0) seated[fighterIndex] = waiting.shift();
      if (seated[0] === playerIds[0] && seated[1] === playerIds[1]) return false;
      playerIds = seated;
      fight = createFight(settings);
      judgedMs = null;
      wasContinuous = [false, false];
      return true;
    },
    want(playerId, intent) {
      const fighterIndex = playerIds.indexOf(playerId);
      if (fighterIndex !== -1 && playerId !== null) fight.setIntent(fighterIndex, intent);
    },
    run() {
      const events = [];
      if (playerIds[0] === null || playerIds[1] === null) return events;
      const untilMs = record.judgeTimeMs();
      if (untilMs === null) return events;
      if (judgedMs === null || untilMs - judgedMs > LONGEST_CATCH_UP_MS || judgedMs > untilMs + LONGEST_CATCH_UP_MS) judgedMs = untilMs - STEP_MS;
      while (judgedMs + STEP_MS <= untilMs) {
        judgedMs += STEP_MS;
        const bodies = [];
        const blades = [];
        for (let fighterIndex = 0; fighterIndex < 2; fighterIndex += 1) {
          const fighter = fight.fighters[fighterIndex];
          const [playerId, otherId] = [playerIds[fighterIndex], playerIds[1 - fighterIndex]];
          // The body a blade can hit: this fighter as the other player's game was drawing it then.
          const seen = record.bodySeen(otherId, playerId, judgedMs);
          bodies.push(seen ? bodyParts(fighterIndex, fighter.placeM, read(seen.bytes).joints, fighter.sideM) : []);
          // The blade: where its own player had it. One whose record has a hole in it (a lost second, a refused
          // jump, a stream that stopped) didn't swing through the hole: it's in the way, and hits nothing.
          const placed = record.bodyAt(playerId, judgedMs);
          const held = placed ? heldOf(read(placed.bytes)) : null;
          const blade = held ? bladeOf(fighterIndex, fighter.placeM, held, settings, fighter.sideM) : null;
          const isContinuous = placed !== null && placed.isContinuous;
          if (!isContinuous || !wasContinuous[fighterIndex]) fighter.lastBlade = blade;
          wasContinuous[fighterIndex] = isContinuous;
          blades.push(blade);
        }
        events.push(...fight.step(STEP_MS / 1000, bodies, blades));
      }
      return events;
    },
    told(events = []) {
      return {
        phaseName: fight.phaseName,
        roundNumber: fight.roundNumber,
        winnerFighterIndex: fight.winnerFighterIndex,
        playerIds,
        fighters: fight.fighters.map((fighter) => ({ placeM: fighter.placeM, wantedPlaceM: fighter.wantedPlaceM, walkSpeedMPerSec: fighter.walkSpeedMPerSec, healthPct: fighter.healthPct, safeForSec: fighter.safeForSec, staggeredForSec: fighter.staggeredForSec, roundWinCount: fighter.roundWinCount, chargedForSec: fighter.chargedForSec, sideM: fighter.sideM, stoppedHeld: fighter.stoppedHeld, disarmedForSec: fighter.disarmedForSec })),
        events,
      };
    },
    kept() {
      return {
        playerIds,
        judgedMs,
        phaseName: fight.phaseName,
        roundNumber: fight.roundNumber,
        winnerFighterIndex: fight.winnerFighterIndex,
        pauseForSec: fight.pauseForSec,
        fighters: fight.fighters.map(({ lastBlade, ...fighter }) => fighter),
      };
    },
    restore(kept) {
      if (!isKept(kept)) return false;
      fight = createFight(settings);
      Object.assign(fight, { phaseName: kept.phaseName, roundNumber: kept.roundNumber, winnerFighterIndex: kept.winnerFighterIndex, pauseForSec: kept.pauseForSec });
      fight.fighters.forEach((fighter, fighterIndex) => Object.assign(fighter, kept.fighters[fighterIndex], { lastBlade: null }));
      playerIds = [...kept.playerIds];
      judgedMs = kept.judgedMs;
      wasContinuous = [false, false];
      return true;
    },
  };
}

const PHASE_NAMES = ["walking_in", "fighting", "round_over", "match_over"];
const isNumber = (given) => typeof given === "number" && Number.isFinite(given);
const isFighterIndex = (given) => given === null || given === 0 || given === 1;
/** A sword's place as a fit holds it ({ positionM, rotation }), or null. */
const isHeldOrNull = (given) => given === null || (given !== null && typeof given === "object" && Array.isArray(given.positionM) && given.positionM.length === 3 && given.positionM.every(isNumber) && Array.isArray(given.rotation) && given.rotation.length === 4 && given.rotation.every(isNumber));

/** Whether something is a judge as kept() gives it. */
function isKept(kept) {
  return kept !== null && typeof kept === "object" && Array.isArray(kept.playerIds) && kept.playerIds.length === 2 && PHASE_NAMES.includes(kept.phaseName) && isNumber(kept.roundNumber) && isNumber(kept.pauseForSec) && (kept.judgedMs === null || isNumber(kept.judgedMs)) && Array.isArray(kept.fighters) && kept.fighters.length === 2;
}

/**
 * What the word on the fight told (told's answer) as it came over the room, or null for anything else: a game draws
 * only what's exactly this.
 */
export function readTold(told) {
  if (told === null || typeof told !== "object" || !PHASE_NAMES.includes(told.phaseName) || !isNumber(told.roundNumber) || !isFighterIndex(told.winnerFighterIndex)) return null;
  if (!Array.isArray(told.playerIds) || told.playerIds.length !== 2 || !told.playerIds.every((playerId) => playerId === null || typeof playerId === "string")) return null;
  if (!Array.isArray(told.fighters) || told.fighters.length !== 2 || !Array.isArray(told.events) || told.events.length > 32) return null;
  for (const fighter of told.fighters) if (fighter === null || typeof fighter !== "object" || ![fighter.placeM, fighter.wantedPlaceM, fighter.walkSpeedMPerSec, fighter.healthPct, fighter.safeForSec, fighter.staggeredForSec, fighter.roundWinCount, fighter.chargedForSec, fighter.sideM, fighter.disarmedForSec].every(isNumber) || !isHeldOrNull(fighter.stoppedHeld)) return null;
  const events = [];
  for (const event of told.events) {
    if (event === null || typeof event !== "object" || typeof event.eventKind !== "string") return null;
    const hasPosition = Array.isArray(event.positionM) && event.positionM.length === 3 && event.positionM.every(isNumber);
    if ((event.eventKind === "hit" || event.eventKind === "clash") && !hasPosition) return null;
    events.push(event);
  }
  return { phaseName: told.phaseName, roundNumber: told.roundNumber, winnerFighterIndex: told.winnerFighterIndex, playerIds: [...told.playerIds], fighters: told.fighters.map(({ placeM, wantedPlaceM, walkSpeedMPerSec, healthPct, safeForSec, staggeredForSec, roundWinCount, chargedForSec, sideM, stoppedHeld, disarmedForSec }) => ({ placeM, wantedPlaceM, walkSpeedMPerSec, healthPct, safeForSec, staggeredForSec, roundWinCount, chargedForSec, sideM, stoppedHeld: stoppedHeld && { positionM: [...stoppedHeld.positionM], rotation: [...stoppedHeld.rotation] }, disarmedForSec })), events };
}

/**
 * A game's own copy of the fight, kept in step with what it's told. take(told) takes the word as it arrives; step
 * walks the fighters on between two tellings, so they don't stand still between two and jump.
 */
export function createToldFight(settings = FIGHT_SETTINGS) {
  const fight = createFight(settings);
  let playerIds = [null, null];
  return {
    fight,
    get playerIds() {
      return playerIds;
    },
    take(told) {
      playerIds = told.playerIds;
      Object.assign(fight, { phaseName: told.phaseName, roundNumber: told.roundNumber, winnerFighterIndex: told.winnerFighterIndex });
      fight.fighters.forEach((fighter, fighterIndex) => {
        const heard = told.fighters[fighterIndex];
        // A fighter a short step from where it's drawn walks there; one further off is put there.
        const isFar = Math.abs(heard.placeM - fighter.placeM) > 0.25;
        Object.assign(fighter, { wantedPlaceM: heard.wantedPlaceM, walkSpeedMPerSec: heard.walkSpeedMPerSec, healthPct: heard.healthPct, stoppedHeld: heard.stoppedHeld, disarmedForSec: heard.disarmedForSec, safeForSec: heard.safeForSec, staggeredForSec: heard.staggeredForSec, roundWinCount: heard.roundWinCount, chargedForSec: heard.chargedForSec, toldSideM: heard.sideM, toldPlaceM: heard.placeM });
        if (isFar) fighter.placeM = heard.placeM;
      });
    },
    step(deltaSec) {
      for (const fighter of fight.fighters) {
        if (fighter.toldPlaceM === undefined) continue;
        // Where the word had it, carried on at the speed the word gave, toward where the word wants it.
        const leftM = fighter.toldPlaceM - fighter.wantedPlaceM;
        const walkedM = Math.sign(leftM) * Math.min(Math.abs(leftM), Math.abs(fighter.walkSpeedMPerSec) * deltaSec);
        fighter.toldPlaceM -= walkedM;
        const awayM = fighter.toldPlaceM - fighter.placeM;
        fighter.placeM += Math.sign(awayM) * Math.min(Math.abs(awayM), 2.5 * deltaSec);
        const sideAwayM = (fighter.toldSideM ?? 0) - fighter.sideM;
        fighter.sideM += Math.sign(sideAwayM) * Math.min(Math.abs(sideAwayM), settings.sideStepSpeedMPerSec * deltaSec);
        fighter.safeForSec = Math.max(0, fighter.safeForSec - deltaSec);
        fighter.staggeredForSec = Math.max(0, fighter.staggeredForSec - deltaSec);
        fighter.disarmedForSec = Math.max(0, (fighter.disarmedForSec ?? 0) - deltaSec);
      }
    },
  };
}

/** What a player sent as INTENT_EVENT_NAME, as fight.setIntent takes it, or null for anything else. */
export function readIntent(intent) {
  if (intent === null || typeof intent !== "object" || typeof intent.isCharging !== "boolean" || !isNumber(intent.sideM)) return null;
  if (!(intent.wantedPlaceM === null || isNumber(intent.wantedPlaceM))) return null;
  // isLunging came later: an intent from a game before it has none, and never lunges.
  if (intent.isLunging !== undefined && typeof intent.isLunging !== "boolean") return null;
  return { wantedPlaceM: intent.wantedPlaceM, isCharging: intent.isCharging, sideM: intent.sideM, isLunging: intent.isLunging === true };
}

// The courtyard (lobby.js): a room labelled Room: Lobby where players walk about between fights. Each game tells
// where its player walks (WHERE_EVENT_NAME) and which ring it stands in (RING_EVENT_NAME); the game server keeps
// both, tells everyone where everyone is a few times a second (COURTYARD_EVENT_NAME), and pairs two players who
// stand in the duel ring into a fight room of their own.
export const WHERE_EVENT_NAME = "where";
export const RING_EVENT_NAME = "ring";
export const COURTYARD_EVENT_NAME = "courtyard";
/** Every event a room of this game carries: the fight's and the courtyard's. */
export const EVENT_NAMES = [FIGHT_EVENT_NAME, INTENT_EVENT_NAME, WHERE_EVENT_NAME, RING_EVENT_NAME, COURTYARD_EVENT_NAME];
/** The label that makes a room the courtyard. */
export const COURTYARD_LABELS = { Room: "Lobby" };
/** The rings a player can stand in that the game server cares about. */
export const SERVER_RING_NAMES = ["duel"];
/** How far the courtyard reaches from its middle, metres: where is kept inside it. */
const COURTYARD_REACH_M = 12;

/** What a player sent as WHERE_EVENT_NAME, kept inside the courtyard, or null for anything else. */
export function readWhere(where) {
  if (where === null || typeof where !== "object" || ![where.xM, where.zM, where.yawRad, where.speedMPerSec].every(isNumber)) return null;
  const inside = (valueM) => Math.max(-COURTYARD_REACH_M, Math.min(COURTYARD_REACH_M, valueM));
  return { xM: inside(where.xM), zM: inside(where.zM), yawRad: where.yawRad % (Math.PI * 2), speedMPerSec: Math.max(0, Math.min(8, where.speedMPerSec)) };
}

/** What a player sent as RING_EVENT_NAME: the ring it stands in, or null for none; undefined for anything else. */
export function readRing(ring) {
  if (ring === null || typeof ring !== "object") return undefined;
  return ring.ringName === null || SERVER_RING_NAMES.includes(ring.ringName) ? ring.ringName : undefined;
}

/** What the game server told of the courtyard, or null for anything else. */
export function readCourtyard(told) {
  if (told === null || typeof told !== "object" || !Array.isArray(told.walkers) || !isNumber(told.duelWaitingCount)) return null;
  const walkers = [];
  for (const walker of told.walkers) {
    const where = readWhere(walker);
    if (where && typeof walker.playerId === "string") walkers.push({ playerId: walker.playerId, ...where });
  }
  return { walkers, duelWaitingCount: told.duelWaitingCount };
}
