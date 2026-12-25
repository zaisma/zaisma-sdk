// This player's side of a game on one lane between rooms (online.js): their own throws played here and shown to
// everyone, the others' throws watched as their games send them, a moment behind. The turns and the score are the
// judge's. With no server code, the host's game is the judge too.
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { EVENT_NAMES, GAME_EVENT_NAME, LOOK_EVENT_NAME, LOOK_GAP_MS, MOVED_PINS_DURATION_MS, START_EVENT_NAME, STILL_PINS_GAP_MS, THROWN_EVENT_NAME, TOLD_GAP_MS, createLaneJudge, readLook, readTold, wireLook } from "./online.js";

/** Another bowler's throw is drawn this far behind the room's clock, milliseconds: their newest word has always arrived. */
const OTHERS_BEHIND_MS = 110;
/** Looks kept, to draw between. */
const KEPT_LOOK_COUNT = 12;

/**
 * Opens this player's side of the lane in room. onTold(told) hears where the game stands whenever the judge says.
 * Answers { start(), thrown(throwNumber, knockedCount), sendLook(look), watchedLook(), told(), myId, update(), stop() }.
 */
export function openOnlineLane({ room, authorityKind = "server", onTold = () => {} }) {
  const net = createNet(room, { authorityKind });
  const words = net.use(eventsKind({ eventNames: EVENT_NAMES }));
  const judge = net.authorityKind === "host" ? createLaneJudge() : null;
  let told = null;
  let lookSentMs = -Infinity;
  /** The pins as this player's looks last had them: as words, when they last changed, and when they were last sent. */
  const sentPins = { key: "", changedMs: -Infinity, sentMs: -Infinity };
  let toldMs = -Infinity;
  /** The looks heard from the bowler up, newest last; cleared when the turn moves on. */
  const heardLooks = [];
  let heardFromId = null;
  /** The bowler up's pins, as they last came. */
  let heardPins = null;

  function takeTold(given) {
    const upIdBefore = told?.upIndex === null || !told ? null : told.bowlerIds[told.upIndex];
    told = given;
    const upId = told.upIndex === null ? null : told.bowlerIds[told.upIndex];
    if (upId !== upIdBefore) heardLooks.length = 0;
    onTold(told);
  }

  /** On the relay the host's game is the judge: it seats, hears and tells. */
  function judgeHears(playerId, eventName, payload) {
    judge.seat(room.players.map((player) => player.id));
    if (judge.hear(playerId, eventName, payload)) tellAll();
  }
  function tellAll() {
    toldMs = room.serverTimeMs();
    const given = judge.told();
    words.send(GAME_EVENT_NAME, given);
    takeTold(given);
  }

  /** A word for the judge: to the game server, or heard by the host's judge (this game's own included). */
  function tell(eventName, payload) {
    if (judge && net.isAuthority) judgeHears(net.myPlayerId, eventName, payload);
    else words.send(eventName, payload);
  }

  for (const eventName of [START_EVENT_NAME, THROWN_EVENT_NAME]) {
    words.on(eventName, (payload, fromPlayerId) => {
      if (judge && net.isAuthority && fromPlayerId !== null) judgeHears(fromPlayerId, eventName, payload);
    });
  }
  words.on(GAME_EVENT_NAME, (payload, fromPlayerId) => {
    if (fromPlayerId !== net.authorityPlayerId) return;
    const given = readTold(payload);
    if (given) takeTold(given);
  });
  words.on(LOOK_EVENT_NAME, (payload, fromPlayerId) => {
    if (!told || told.upIndex === null || told.bowlerIds[told.upIndex] !== fromPlayerId || fromPlayerId === net.myPlayerId) return;
    const look = readLook(payload);
    if (!look) return;
    if (heardFromId !== fromPlayerId) {
      heardLooks.length = 0;
      heardPins = null;
    }
    heardFromId = fromPlayerId;
    if (heardLooks.length && look.atMs <= heardLooks[heardLooks.length - 1].atMs) return;
    heardPins = look.pins ?? heardPins;
    if (!heardPins) return;
    heardLooks.push({ ...look, pins: heardPins });
    if (heardLooks.length > KEPT_LOOK_COUNT) heardLooks.shift();
  });

  return {
    get myId() {
      return net.myPlayerId;
    },
    /** Runs the room each frame; the host's judge tells where the game stands as players come and go. */
    update() {
      net.update();
      if (!judge || !net.isAuthority) return;
      const isSeatChanged = judge.seat(room.players.map((player) => player.id));
      if (isSeatChanged || room.serverTimeMs() - toldMs >= TOLD_GAP_MS) tellAll();
    },
    /** The room's maker starts the game, and again after it. */
    start() {
      tell(START_EVENT_NAME, { isStarting: true });
    },
    /** This player's throw is done: how many pins fell. */
    thrown(throwNumber, knockedCount) {
      tell(THROWN_EVENT_NAME, { throwNumber, knockedCount });
    },
    /** How this player's lane looks now, for the others to watch: sent twenty times a second at most. */
    sendLook(look) {
      const nowMs = room.serverTimeMs();
      if (nowMs - lookSentMs < LOOK_GAP_MS) return;
      lookSentMs = nowMs;
      const wired = wireLook({ ...look, atMs: nowMs });
      const key = JSON.stringify(wired.pins);
      if (key !== sentPins.key) Object.assign(sentPins, { key, changedMs: nowMs });
      if (nowMs - sentPins.changedMs > MOVED_PINS_DURATION_MS && nowMs - sentPins.sentMs < STILL_PINS_GAP_MS) wired.pins = null;
      else sentPins.sentMs = nowMs;
      words.send(LOOK_EVENT_NAME, wired, { delivery: "latest_only" });
    },
    /**
     * The bowler up's lane, a moment ago: their two looks either side of then, and the share of the way between them.
     * null before any has come.
     */
    watchedLook() {
      if (heardLooks.length === 0) return null;
      const atMs = room.serverTimeMs() - OTHERS_BEHIND_MS;
      let afterIndex = heardLooks.findIndex((look) => look.atMs >= atMs);
      if (afterIndex === -1) afterIndex = heardLooks.length - 1;
      const later = heardLooks[afterIndex];
      const earlier = heardLooks[Math.max(0, afterIndex - 1)];
      const betweenShareNumber = later.atMs > earlier.atMs ? Math.max(0, Math.min(1, (atMs - earlier.atMs) / (later.atMs - earlier.atMs))) : 1;
      return { earlier, later, share: betweenShareNumber };
    },
    told: () => told,
    stop() {
      net.dispose();
    },
  };
}
