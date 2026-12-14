// The game server: the judge of a match between two rooms. Each player's shots and tosses come here first: they're
// passed on to the other player at once, and judged as the judge's own run of the rally reaches them, a quarter of a
// second behind the room's clock, so a shot on its way still counts. Every bounce, net, let and fault is called here, and
// the score kept. Where each player stands goes straight on between the players. online.js, rally.js, court.js,
// racket.js, hands.js and rules.js are the same files as the game's, copied here.
import { defineNetServer, eventsKind } from "./pieces/@zaisma/net/server.js";
import { BODY_EVENT_NAME, TOSS_EVENT_NAME, EVENT_NAMES, MATCH_EVENT_NAME, READY_EVENT_NAME, SEAT_COUNT, SHOT_EVENT_NAME, TOLD_GAP_MS, createMatchJudge, readBody } from "./online.js";

const events = eventsKind({ eventNames: EVENT_NAMES });

/**
 * Each room's judge, in memory, kept by the room's state: a room keeps its state from call to call but hands every call
 * a new room object. The state keeps the score, so the judge carries on if this memory is lost.
 */
const judges = new WeakMap();
function judgeOf(state) {
  let judge = judges.get(state);
  if (!judge) {
    judge = createMatchJudge();
    if (state.match) judge.restore(state.match);
    judges.set(state, judge);
  }
  return judge;
}

export default defineNetServer({
  kinds: [events],
  ticksPerSec: 30,
  maximumPlayerCount: SEAT_COUNT,
  setup: () => ({ match: null, toldMs: 0, heard: [] }),
  canJoin(state, player, room) {
    if (room.players.length < SEAT_COUNT) return true;
    return { refusalMessage: "This match already has two players." };
  },
  hooks: {
    // Shots, tosses and ready are for the judge: kept for its next turn, passed on as it decides. Where a player stands
    // goes on to the other as it came; nothing else does.
    beforeEvent(isAllowed, { playerId, eventName, payload, roomState }) {
      if (!roomState) return isAllowed;
      if (eventName === BODY_EVENT_NAME) return isAllowed && readBody(payload) !== null;
      if ((eventName === SHOT_EVENT_NAME || eventName === TOSS_EVENT_NAME || eventName === READY_EVENT_NAME) && (roomState.heard ?? []).length < 16) {
        roomState.heard = [...(roomState.heard ?? []), { playerId, eventName, payload }];
      }
      return false;
    },
  },
  onTick(state, tickDurationSec, room) {
    const judge = judgeOf(state);
    const said = events.onServer(state, room);
    const isSeatChanged = judge.seat(room.players.map((player) => player.id));
    const nowMs = room.serverTimeMs();
    for (const { playerId, eventName, payload } of state.heard ?? []) {
      const passed = judge.hear(playerId, eventName, payload, nowMs);
      if (passed) said.broadcast(passed.eventName, passed.payload);
    }
    state.heard = [];
    const isChanged = judge.run(nowMs);
    state.match = judge.kept();
    if (!isSeatChanged && !isChanged && nowMs - state.toldMs < TOLD_GAP_MS) return;
    state.toldMs = nowMs;
    said.broadcast(MATCH_EVENT_NAME, judge.told());
  },
});
