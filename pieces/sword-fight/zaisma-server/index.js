// The game server: the word on a fight between two rooms, and the courtyard where players meet. In a fight room the
// motion piece checks each player's movement as it arrives, passes on what a body could have done and keeps where
// every fighter was; the rules (fight.js) run here once for both players, from that record, and every game is told
// where the fight stands. In the courtyard (a room labelled Room: Lobby) it keeps where each player walks, tells
// everyone a few times a second, and pairs the two who have waited longest in the duel ring into a fight room of
// their own. fight.js, online.js and moving.js are the same files as the game's, copied here.
import { defineNetServer, eventsKind } from "./pieces/@zaisma/net/server.js";
import { motionKind } from "./pieces/@zaisma/motion-online/server.js";
import { COURTYARD_EVENT_NAME, COURTYARD_LABELS, EVENT_NAMES, FIGHT_EVENT_NAME, INTENT_EVENT_NAME, RING_EVENT_NAME, TOLD_GAP_MS, WHERE_EVENT_NAME, createFightJudge, readIntent, readRing, readWhere } from "./online.js";
import { fightMotion } from "./moving.js";

const motion = motionKind(fightMotion);
const events = eventsKind({ eventNames: EVENT_NAMES });
/** A fight room holds its two fighters and two who watch; the courtyard up to the room's most. */
const FIGHT_ROOM_PLAYER_COUNT = 4;
/** The courtyard tells where everyone is this often, milliseconds. */
const COURTYARD_TOLD_GAP_MS = 100;
/** With nobody moving, where everyone is is told this often, milliseconds. */
const SAME_COURTYARD_TOLD_GAP_MS = 1000;
/** Someone just paired is on the way to their fight: still here, they aren't paired again for this long, milliseconds. */
const PAIRED_AGAIN_GAP_MS = 10_000;
/** What each courtyard was last told, so the same word isn't sent ten times a second. */
const courtyardTold = new WeakMap();

const isCourtyard = (room) => room.labels?.Room === COURTYARD_LABELS.Room;

/**
 * Each room's judge, in memory, kept by the room's state: a room keeps its state from call to call, but hands every
 * call a new room object, so nothing is kept by the room. The state keeps what the judge needs to carry on if this
 * memory is lost. The judge reads the record through this call's room each time.
 */
const judges = new WeakMap();
function judgeOf(state, room) {
  let kept = judges.get(state);
  if (!kept) {
    kept = { record: null, judge: null };
    const record = { bodyAt: (...given) => kept.record.bodyAt(...given), bodySeen: (...given) => kept.record.bodySeen(...given), judgeTimeMs: () => kept.record.judgeTimeMs() };
    kept.judge = createFightJudge({ record, read: fightMotion.read });
    kept.judge.restore(state.fight);
    judges.set(state, kept);
  }
  kept.record = motion.onServer(state, room);
  return kept.judge;
}

/** The courtyard's turn: pair who waits in the duel ring, then tell where everyone is. */
function runCourtyard(state, room) {
  const here = new Set(room.players.filter((player) => room.awayReason(player.id) === null).map((player) => player.id));
  for (const playerId of Object.keys(state.wheres)) if (!room.players.some((player) => player.id === playerId)) delete state.wheres[playerId];
  state.duelQueue = state.duelQueue.filter((playerId) => here.has(playerId));
  const nowMs = room.serverTimeMs();
  state.pairedAtMs ??= {};
  for (const [playerId, atMs] of Object.entries(state.pairedAtMs)) if (nowMs - atMs >= PAIRED_AGAIN_GAP_MS || !room.players.some((player) => player.id === playerId)) delete state.pairedAtMs[playerId];
  // A game whose connection stalled as it was paired says its ring again before it hears of the fight.
  const waitingIds = state.duelQueue.filter((playerId) => state.pairedAtMs[playerId] === undefined);
  while (waitingIds.length >= 2) {
    const playerIds = waitingIds.splice(0, 2);
    state.duelQueue = state.duelQueue.filter((playerId) => !playerIds.includes(playerId));
    for (const playerId of playerIds) state.pairedAtMs[playerId] = nowMs;
    room.reserve({ playerIds, setupData: { isDuel: true } });
  }
  if (nowMs - state.toldMs < COURTYARD_TOLD_GAP_MS) return;
  const walkers = Object.entries(state.wheres).map(([playerId, where]) => ({ playerId, ...where }));
  const told = { walkers, duelWaitingCount: waitingIds.length };
  // Someone who just came in hears where everyone is at once, moving or not.
  const key = JSON.stringify([told, room.players.map((player) => player.id)]);
  if (key === courtyardTold.get(state) && nowMs - state.toldMs < SAME_COURTYARD_TOLD_GAP_MS) return;
  courtyardTold.set(state, key);
  state.toldMs = nowMs;
  events.onServer(state, room).broadcast(COURTYARD_EVENT_NAME, told);
}

export default defineNetServer({
  kinds: [motion, events],
  ticksPerSec: 30,
  maximumPlayerCount: 24,
  setup: () => ({ fight: null, toldMs: 0, intents: {}, wheres: {}, duelQueue: [], pairedAtMs: {} }),
  // Two fight and two watch in a fight room; the courtyard takes everyone up to the room's most.
  canJoin(state, player, room) {
    if (isCourtyard(room) || room.players.length < FIGHT_ROOM_PLAYER_COUNT) return true;
    return { refusalMessage: "This fight is full." };
  },
  hooks: {
    // What each player wants, where it walks and which ring it stands in are for the game server alone: kept here,
    // passed on to no one as they came.
    beforeEvent(isAllowed, { playerId, eventName, payload, roomState }) {
      if (!roomState) return isAllowed;
      if (eventName === INTENT_EVENT_NAME) {
        const intent = readIntent(payload);
        if (intent) roomState.intents = { ...roomState.intents, [playerId]: intent };
        return false;
      }
      if (eventName === WHERE_EVENT_NAME) {
        const where = readWhere(payload);
        if (where) roomState.wheres = { ...roomState.wheres, [playerId]: where };
        return false;
      }
      if (eventName === RING_EVENT_NAME) {
        const ringName = readRing(payload);
        const others = (roomState.duelQueue ?? []).filter((queuedId) => queuedId !== playerId);
        const isWaiting = (roomState.duelQueue ?? []).includes(playerId);
        if (ringName !== undefined) roomState.duelQueue = ringName === "duel" && !isWaiting ? [...others, playerId] : ringName === "duel" ? roomState.duelQueue : others;
        return false;
      }
      return eventName === FIGHT_EVENT_NAME ? isAllowed : false;
    },
  },
  onTick(state, tickDurationSec, room) {
    if (isCourtyard(room)) return runCourtyard(state, room);
    const judge = judgeOf(state, room);
    const isSeatChanged = judge.seat(room.players.map((player) => player.id));
    for (const [playerId, intent] of Object.entries(state.intents ?? {})) judge.want(playerId, intent);
    const happened = judge.run();
    state.fight = judge.kept();
    // A duel won is an achievement (README.md): the rules ran here, so nobody can claim it. A guest, or a game without it, has none.
    const matchOver = happened.find((event) => event.eventKind === "match_over");
    const winnerId = matchOver ? judge.playerIds[matchOver.winnerFighterIndex] : null;
    if (winnerId) room.awardAchievement?.(winnerId, "duelist").catch(() => {});
    // A hit, a clash or a round is told at once; with nothing new, where the fighters stand a few times a second, and
    // nothing at all while a sword waits for its player.
    const nowMs = room.serverTimeMs();
    const isWaiting = judge.playerIds.includes(null);
    if (!isSeatChanged && happened.length === 0 && (isWaiting || nowMs - state.toldMs < TOLD_GAP_MS)) return;
    state.toldMs = nowMs;
    events.onServer(state, room).broadcast(FIGHT_EVENT_NAME, judge.told(happened));
  },
});
