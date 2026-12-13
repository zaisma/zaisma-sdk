// The game server: the judge of a game on one lane. The room's maker starts it; each throw's pins come here from the
// bowler whose turn it is, and the turns and the score are kept here. How the lane looks goes straight on from the
// bowler to everyone watching. online.js and rules.js are the same files as the game's, copied here.
import { defineNetServer, eventsKind } from "./pieces/@zaisma/net/server.js";
import { EVENT_NAMES, GAME_EVENT_NAME, LOOK_EVENT_NAME, MAXIMUM_BOWLER_COUNT, START_EVENT_NAME, THROWN_EVENT_NAME, TOLD_GAP_MS, createLaneJudge, readLook } from "./online.js";

const events = eventsKind({ eventNames: EVENT_NAMES });

/**
 * Each room's judge, in memory, kept by the room's state: a room keeps its state from call to call but hands every call
 * a new room object. The state keeps the game, so the judge carries on if this memory is lost.
 */
const judges = new WeakMap();
function judgeOf(state) {
  let judge = judges.get(state);
  if (!judge) {
    judge = createLaneJudge();
    if (state.game) judge.restore(state.game);
    judges.set(state, judge);
  }
  return judge;
}

export default defineNetServer({
  kinds: [events],
  ticksPerSec: 10,
  maximumPlayerCount: MAXIMUM_BOWLER_COUNT,
  setup: () => ({ game: null, toldMs: 0, heard: [] }),
  canJoin(state, player, room) {
    if (room.players.length < MAXIMUM_BOWLER_COUNT) return true;
    return { refusalMessage: "This lane already has four bowlers." };
  },
  hooks: {
    // Starting and throws are for the judge: kept for its next turn. How the lane looks goes on to everyone as it came;
    // nothing else does.
    beforeEvent(isAllowed, { playerId, eventName, payload, roomState }) {
      if (!roomState) return isAllowed;
      if (eventName === LOOK_EVENT_NAME) return isAllowed && readLook(payload) !== null;
      if ((eventName === START_EVENT_NAME || eventName === THROWN_EVENT_NAME) && (roomState.heard ?? []).length < 16) {
        roomState.heard = [...(roomState.heard ?? []), { playerId, eventName, payload }];
      }
      return false;
    },
  },
  onTick(state, tickDurationSec, room) {
    const judge = judgeOf(state);
    let isChanged = judge.seat(room.players.map((player) => player.id));
    for (const { playerId, eventName, payload } of state.heard ?? []) isChanged = judge.hear(playerId, eventName, payload) || isChanged;
    state.heard = [];
    state.game = judge.kept();
    const nowMs = room.serverTimeMs();
    if (!isChanged && nowMs - state.toldMs < TOLD_GAP_MS) return;
    state.toldMs = nowMs;
    events.onServer(state, room).broadcast(GAME_EVENT_NAME, judge.told());
  },
});
