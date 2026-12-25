// The Zaisma Grand Prix game server: runs the @zaisma/physics circuit world and the race judge for up to 8 players,
// seating joining players into karts and filling empty grid slots with rival bots.
import { defineNetServer, eventsKind } from "./pieces/@zaisma/net/server.js";
import { defineCharacterKind, definePhysicsWorld, physicsKind } from "./pieces/@zaisma/physics/server.js";
import { botCharacterId } from "./kart.js";
import { createRaceJudge } from "./race.js";
import { KART_COUNT, createCircuitWorld, createKartDrivers } from "./world.js";

const RACE_STATE_EVENT_NAME = "race_state";
const START_RACE_EVENT_NAME = "start_race";
const EVENT_NAMES = [RACE_STATE_EVENT_NAME, START_RACE_EVENT_NAME];
const STATE_BROADCAST_GAP_MS = 100;
/** With nothing new (everyone at the standings), where the race stands is told this often, milliseconds. */
const SAME_STATE_BROADCAST_GAP_MS = 2000;

const world = createCircuitWorld(definePhysicsWorld);
const drivers = createKartDrivers(defineCharacterKind);
const physics = physicsKind(world, { characters: drivers });
const events = eventsKind({ eventNames: EVENT_NAMES });

const judges = new WeakMap();
/** What each judge's race was last told as, so the same word isn't sent ten times a second. */
const toldByJudge = new WeakMap();

function startNewRace(state, phys, room, level = "club") {
  state.seed = (state.seed ?? 0) + 1;
  state.level = level;
  const playerIds = room.players.map((player) => player.id).slice(0, KART_COUNT);
  const personSlots = playerIds.map((_, index) => index);
  const playerIdsBySlot = Object.fromEntries(playerIds.map((id, index) => [index, id]));
  const judge = createRaceJudge({ level, seed: state.seed, personSlots, playerIdsBySlot });
  judge.setupGrid(phys, {
    humanSeats: playerIds.map((id, index) => ({ slotIndex: index, characterId: id })),
  });
  judges.set(state, judge);
  state.seatedIds = [...playerIds];
  state.started = true;
  return judge;
}

function syncPlayers(state, phys, room) {
  const playerIds = room.players.map((player) => player.id).slice(0, KART_COUNT);
  let judge = judges.get(state);
  if (!judge || (!state.started && playerIds.length > 0)) {
    if (playerIds.length === 0) return null;
    return startNewRace(state, phys, room, state.level ?? "club");
  }
  const currentSet = new Set(playerIds);
  // Hand back slots of disconnected players to rival bots.
  for (const kart of judge.karts) {
    if (kart.isPerson && kart.playerId && !currentSet.has(kart.playerId)) {
      const botId = botCharacterId(kart.slotIndex);
      if (!phys.characterState(botId)) phys.addCharacter(botId, { positionM: { x: kart.x, y: kart.y + 0.3, z: kart.z } });
      phys.seatCharacter(botId, kart.bodyId, 0);
      judge.handToRival(kart);
    }
  }
  // Seat newly joined players into open bot slots.
  const seated = new Set(judge.karts.filter((kart) => kart.isPerson && kart.playerId).map((kart) => kart.playerId));
  for (const playerId of playerIds) {
    if (seated.has(playerId) || !phys.characterState(playerId)) continue;
    const freeKart = judge.karts.find((kart) => !kart.isPerson);
    if (!freeKart) break;
    const botId = botCharacterId(freeKart.slotIndex);
    if (phys.characterState(botId)) phys.seatCharacter(botId, null);
    phys.seatCharacter(playerId, freeKart.bodyId, 0);
    freeKart.isPerson = true;
    freeKart.playerId = playerId;
    freeKart.driver = null;
    seated.add(playerId);
  }
  return judge;
}

export default defineNetServer({
  kinds: [physics, events],
  maximumPlayerCount: KART_COUNT,
  setup: () => ({ seed: 0, level: "club", started: false, toldMs: 0, restartRequested: null }),
  canJoin(state, player, room) {
    if (room.players.length < KART_COUNT) return true;
    return { refusalMessage: "This race already has eight drivers." };
  },
  hooks: {
    beforeEvent(isAllowed, { eventName, payload, roomState }) {
      if (!roomState) return isAllowed;
      if (eventName === START_RACE_EVENT_NAME) {
        roomState.restartRequested = typeof payload?.level === "string" ? payload.level : "club";
        return false;
      }
      return false;
    },
  },
  onTick(state, tickDurationSec, room) {
    const phys = physics.onServer(state, room);
    let judge = null;
    if (state.restartRequested !== null && room.players.length > 0) {
      const level = state.restartRequested;
      state.restartRequested = null;
      judge = startNewRace(state, phys, room, level);
    } else {
      judge = syncPlayers(state, phys, room);
    }
    if (!judge) return;
    judge.stepAuthority(tickDurationSec, {
      readBody: (id) => phys.bodyState(id),
      setBody: (id, changes) => phys.setBody(id, changes),
      setBotInput: (botId, input) => phys.setInput(botId, input),
    });
    const nowMs = room.serverTimeMs();
    const hasEvents = judge.takeEvents().length > 0;
    if (!hasEvents && nowMs - state.toldMs < STATE_BROADCAST_GAP_MS) return;
    const snapshot = judge.snapshot();
    const told = JSON.stringify(snapshot);
    if (!hasEvents && told === toldByJudge.get(judge) && nowMs - state.toldMs < SAME_STATE_BROADCAST_GAP_MS) return;
    toldByJudge.set(judge, told);
    state.toldMs = nowMs;
    events.onServer(state, room).broadcast(RACE_STATE_EVENT_NAME, snapshot);
  },
});
