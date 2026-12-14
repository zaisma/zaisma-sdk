// The game server: the judge of a game across rooms, singles or doubles. The player who opens the room says which
// (joinData's seatCount, two or four); a game that joins from a link takes the room as it is, and a full room closes so
// quick join looks elsewhere. Each player's shots and drops come here first: they're
// passed on to the other player at once, and judged as the judge's own run of the rally reaches them, a quarter of a
// second behind the room's clock, so a shot on its way still counts. Every bounce, net and fault is called here, and
// the score kept. Where each player stands goes straight on between the players. online.js, rally.js, court.js,
// paddle.js, hands.js and rules.js are the same files as the game's, copied here.
import { defineNetServer, eventsKind } from "./pieces/@zaisma/net/server.js";
import { BODY_EVENT_NAME, DOUBLES_SEAT_COUNT, DROP_EVENT_NAME, EVENT_NAMES, MATCH_EVENT_NAME, READY_EVENT_NAME, SHOT_EVENT_NAME, SINGLES_SEAT_COUNT, TOLD_GAP_MS, createMatchJudge, readBody, readSeatCount } from "./online.js";

const events = eventsKind({ eventNames: EVENT_NAMES });

/**
 * Each room's judge, in memory, kept by the room's state: a room keeps its state from call to call but hands every call
 * a new room object. The state keeps the score, so the judge carries on if this memory is lost.
 */
const judges = new WeakMap();
function judgeOf(state) {
  let judge = judges.get(state);
  if (!judge || judge.seatCount !== (state.seatCount ?? SINGLES_SEAT_COUNT)) {
    judge = createMatchJudge({ seatCount: state.seatCount ?? SINGLES_SEAT_COUNT });
    if (state.match) judge.restore(state.match);
    judges.set(state, judge);
  }
  return judge;
}

export default defineNetServer({
  kinds: [events],
  ticksPerSec: 30,
  maximumPlayerCount: DOUBLES_SEAT_COUNT,
  setup: () => ({ seatCount: null, isClosed: false, match: null, toldMs: 0, heard: [] }),
  // The first player sets the room's size; anyone after who asks for the other size is turned away (quick join then
  // finds another room), and one who says nothing takes it as it is.
  canJoin(state, player, room, joinData) {
    const asked = readSeatCount(joinData?.seatCount);
    const seatCount = state.seatCount ?? asked ?? SINGLES_SEAT_COUNT;
    if (asked !== null && asked !== seatCount) return { refusalMessage: seatCount === SINGLES_SEAT_COUNT ? "This room plays singles." : "This room plays doubles." };
    if (room.players.length < seatCount) return true;
    return { refusalMessage: seatCount === SINGLES_SEAT_COUNT ? "This game already has two players." : "This game already has four players." };
  },
  onJoin(state, player, room, joinData) {
    if (state.seatCount === null) state.seatCount = readSeatCount(joinData?.seatCount) ?? SINGLES_SEAT_COUNT;
  },
  hooks: {
    // Shots, drops and ready are for the judge: kept for its next turn, passed on as it decides. Where a player stands
    // goes on to the other as it came; nothing else does.
    beforeEvent(isAllowed, { playerId, eventName, payload, roomState }) {
      if (!roomState) return isAllowed;
      if (eventName === BODY_EVENT_NAME) return isAllowed && readBody(payload) !== null;
      if ((eventName === SHOT_EVENT_NAME || eventName === DROP_EVENT_NAME || eventName === READY_EVENT_NAME) && (roomState.heard ?? []).length < 16) {
        roomState.heard = [...(roomState.heard ?? []), { playerId, eventName, payload }];
      }
      return false;
    },
  },
  onTick(state, tickDurationSec, room) {
    const judge = judgeOf(state);
    const said = events.onServer(state, room);
    const isSeatChanged = judge.seat(room.players.map((player) => player.id));
    // Full, the room takes no one new; a seat that empties opens it again.
    const isFull = room.players.length >= (state.seatCount ?? SINGLES_SEAT_COUNT);
    if (state.isClosed !== isFull) {
      state.isClosed = isFull;
      room.setOpen?.(!isFull);
    }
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
