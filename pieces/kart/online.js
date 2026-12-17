// Online race helpers shared between the browser client and the game server: event names, seat assignment for up to
// 8 human players with bots filling empty seats, and the browser's net + physics race session.
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { defineCharacterKind, definePhysicsWorld, physicsKind } from "./pieces/@zaisma/physics/index.js";
import { STEP_SEC, controlsToPhysicsInput, speedOf } from "./kart.js";
import { RACE, createRaceJudge } from "./race.js";
import { KART_COUNT, createCircuitWorld, createKartDrivers } from "./world.js";

export const RACE_STATE_EVENT_NAME = "race_state";
export const START_RACE_EVENT_NAME = "start_race";
export const EVENT_NAMES = [RACE_STATE_EVENT_NAME, START_RACE_EVENT_NAME];
export const MAXIMUM_RACER_COUNT = KART_COUNT;
export const STATE_BROADCAST_GAP_MS = 100;

/**
 * Opens an online race session in `room` over @zaisma/net + @zaisma/physics.
 * Works with a game server (`authorityKind: "server"`) or relay (`authorityKind: "host"`).
 */
export function openOnlineRace({ room, authorityKind = "server", level = "club", seed = 1 }) {
  const world = createCircuitWorld(definePhysicsWorld);
  const drivers = createKartDrivers(defineCharacterKind);
  const net = createNet(room, { authorityKind });
  const physics = net.use(physicsKind(world, { characters: drivers }));
  const words = net.use(eventsKind({ eventNames: EVENT_NAMES }));

  let judge = createRaceJudge({ level, seed, personSlots: [] });
  let mySlotIndex = 0;
  let lastBroadcastMs = -Infinity;
  let hostStepLeftoverSec = 0;
  let hostInitialized = false;

  const findMySlot = () => {
    const idx = judge.karts.findIndex((kart) => kart.playerId === net.myPlayerId);
    if (idx >= 0) mySlotIndex = idx;
    return mySlotIndex;
  };

  words.on(RACE_STATE_EVENT_NAME, (payload, fromPlayerId) => {
    if (fromPlayerId !== net.authorityPlayerId) return;
    judge.applySnapshot(payload);
    findMySlot();
  });

  function setupHostGrid() {
    const ids = room.players.map((p) => p.id).slice(0, MAXIMUM_RACER_COUNT);
    const personSlots = ids.map((_, idx) => idx);
    const playerIdsBySlot = Object.fromEntries(ids.map((id, idx) => [idx, id]));
    judge = createRaceJudge({ level, seed, personSlots, playerIdsBySlot });
    judge.setupGrid(physics, {
      humanSeats: ids.map((id, idx) => ({ slotIndex: idx, characterId: id })),
    });
    findMySlot();
    hostInitialized = true;
    words.send(RACE_STATE_EVENT_NAME, judge.snapshot());
    lastBroadcastMs = room.serverTimeMs();
  }

  words.on(START_RACE_EVENT_NAME, () => {
    if (net.authorityKind === "host" && net.isAuthority) setupHostGrid();
  });

  return {
    net,
    physics,
    karts: () => judge.karts,
    stage: () => judge.stage(),
    clockSec: () => judge.clockSec(),
    lightsOn: () => judge.lightsOn(),
    placeOf: (kartIndex) => judge.placeOf(kartIndex),
    order: () => judge.order(),
    takeEvents: () => judge.takeEvents(),
    youIndex: () => findMySlot(),
    startAgain() {
      if (net.authorityKind === "host" && net.isAuthority) setupHostGrid();
      else words.send(START_RACE_EVENT_NAME, { level });
    },
    step(deltaSec, controlsByPerson) {
      const controls = controlsByPerson[0] ?? { steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false };
      const you = judge.karts[findMySlot()];
      const effectiveControls = you && you.finishedAtSec !== null
        ? { steerShare: 0, gasShare: 0, isBraking: speedOf(you) > 4, isDriftHeld: false }
        : controls;
      physics.setInput(controlsToPhysicsInput(effectiveControls));
      net.update();

      if (net.authorityKind === "host" && net.isAuthority) {
        if (!hostInitialized && room.players.length > 0 && physics.characterState(net.myPlayerId)) {
          setupHostGrid();
        }
        if (hostInitialized) {
          hostStepLeftoverSec += Math.min(deltaSec, 0.1);
          while (hostStepLeftoverSec >= STEP_SEC) {
            hostStepLeftoverSec -= STEP_SEC;
            judge.stepAuthority(STEP_SEC, {
              readBody: (id) => physics.bodyState(id),
              setBody: (id, changes) => physics.setBody(id, changes),
              setBotInput: (botId, input) => physics.setInput(input, { characterId: botId }),
            });
          }
          const nowMs = room.serverTimeMs();
          if (nowMs - lastBroadcastMs >= STATE_BROADCAST_GAP_MS) {
            lastBroadcastMs = nowMs;
            words.send(RACE_STATE_EVENT_NAME, judge.snapshot());
          }
        }
      }

      judge.syncDrawn((id) => physics.drawnBody(id));
    },
    stop() {
      net.dispose();
    },
  };
}
