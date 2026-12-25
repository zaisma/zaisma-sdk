// The race judge over @zaisma/physics: eight karts on the grid, the lights, three laps, rival drivers for empty seats,
// and who's where. Runs identically in solo play (against createPhysics) and on the game server (against physicsKind).
import { KART, STEP_SEC, botCharacterId, controlsToPhysicsInput, kartBodyId, speedOf, syncKartFromBody } from "./kart.js";
import { createRivalDriver } from "./rivals.js";
import { LINE, TRACK, placeOn } from "./track.js";
import { GRID, KART_COUNT, gridSlot } from "./world.js";

export { gridSlot };

export const RACE = {
  kartCount: KART_COUNT,
  /** The lights: this long on each of the three, seconds, then go. */
  lightSec: 1,
  /** Gas first pressed this long before go, seconds, gives a flying start; before startStallFromSec, a stall. */
  startBoostFromSec: 0.85,
  startStallFromSec: 1.7,
  stallSec: 0.9,
  gridRowM: GRID.rowM,
  gridFirstM: GRID.firstM,
  gridSideM: GRID.sideM,
  /** Solo player starts seventh on the 8-kart grid, with a pack to chase. */
  firstPersonSlotIndex: 6,
  /** After the first person finishes, the race waits this long for the rest, seconds. */
  finishWaitSec: 8,
};

function makeKartMeta(slotIndex, { isPerson, personIndex, rivalIndex, playerId, level, seed }) {
  const slot = gridSlot(slotIndex);
  const place = placeOn(slot.x, slot.z);
  const kart = {
    slotIndex,
    bodyId: kartBodyId(slotIndex),
    isPerson,
    personIndex,
    rivalIndex,
    playerId,
    x: slot.x,
    y: KART.gridHeightM,
    z: slot.z,
    rotation: { x: 0, y: Math.sin(slot.headingRad / 2), z: 0, w: Math.cos(slot.headingRad / 2) },
    headingRad: slot.headingRad,
    forwardMPerSec: 0,
    sidewaysMPerSec: 0,
    speedMPerSec: 0,
    turnRadPerSec: 0,
    steerShare: 0,
    drift: null,
    driftChargeLevel: 0,
    boostLeftSec: 0,
    isOnGrass: false,
    isAirborne: false,
    wheels: [],
    place,
    totalM: place.distanceM - LINE.lengthM,
    lastDistanceM: place.distanceM,
    lap: 0,
    lapTimesSec: [],
    lapStartSec: 0,
    finishedAtSec: null,
    gasFromSec: null,
    stallLeftSec: 0,
    lastHitMPerSec: 0,
    prevBoostSec: 0,
    prevDrifting: false,
    prevSpeedMPerSec: 0,
    hitCooldownSec: 0,
    driver: null,
  };
  if (!isPerson) {
    const laneShareNumber = ((rivalIndex % 3) - 1) * 0.55 + (slotIndex % 2 ? 0.14 : -0.14);
    kart.driver = createRivalDriver({ level, lane: laneShareNumber, seed: seed * 13 + rivalIndex });
  }
  return kart;
}

/**
 * A race judge over a @zaisma/physics world.
 * Works both as the authority (stepping lights, laps, rival bots and events) and as a follower on online clients
 * (reading physics drawnBody + applying the authority's race_state snapshots).
 */
export function createRaceJudge({ level = "club", seed = 1, personSlots = [RACE.firstPersonSlotIndex], playerIdsBySlot = null } = {}) {
  const karts = [];
  let rivalIndex = 0;
  for (let slotIndex = 0; slotIndex < RACE.kartCount; slotIndex += 1) {
    const personIndex = personSlots.indexOf(slotIndex);
    const isPerson = personIndex >= 0;
    const playerId = playerIdsBySlot?.[slotIndex] ?? (isPerson ? `player:${personIndex}` : null);
    karts.push(makeKartMeta(slotIndex, { isPerson, personIndex: isPerson ? personIndex : null, rivalIndex: isPerson ? null : rivalIndex, playerId, level, seed }));
    if (!isPerson) rivalIndex += 1;
  }

  let stage = "lights";
  let clockSec = -RACE.lightSec * 3;
  let firstFinishSec = null;
  let events = [];
  let places = karts.map((_, index) => index);

  const lightsOn = () => (clockSec >= 0 ? 4 : Math.min(3, Math.floor((clockSec + RACE.lightSec * 3) / RACE.lightSec) + 1));
  const placeOf = (kartIndex) => places.indexOf(kartIndex) + 1;

  function leadingPersonM() {
    let bestM = null;
    for (const kart of karts) if (kart.isPerson && (bestM === null || kart.totalM > bestM)) bestM = kart.totalM;
    return bestM;
  }

  /** A rival driver for a kart that has none: one a player drove, or the grid's own. */
  function rivalDriverFor(kart) {
    const rivalNumber = kart.rivalIndex ?? kart.slotIndex;
    const laneShareNumber = ((rivalNumber % 3) - 1) * 0.55 + (kart.slotIndex % 2 ? 0.14 : -0.14);
    return createRivalDriver({ level, lane: laneShareNumber, seed: seed * 13 + rivalNumber });
  }

  /** Hands a kart whose player has gone to a rival, who drives it on from where it is. The physics seat is the caller's to change. */
  function handToRival(kart) {
    kart.isPerson = false;
    kart.playerId = null;
    kart.driver ??= rivalDriverFor(kart);
  }

  /** Resets all 8 karts onto the grid as fixed bodies and seats every human and rival bot. */
  function setupGrid(physics, { ownCharacterId = null, humanSeats = [] } = {}) {
    // Everyone out of the last race's karts first: a seat still taken would keep its new driver out.
    for (const characterId of [...karts.map((kart) => botCharacterId(kart.slotIndex)), ...humanSeats.map((entry) => entry.characterId)]) {
      if (physics.characterState(characterId)) physics.seatCharacter(characterId, null);
    }
    for (const kart of karts) {
      const slot = gridSlot(kart.slotIndex);
      physics.setBody(kart.bodyId, {
        motionKind: "fixed",
        positionM: { x: slot.x, y: KART.gridHeightM, z: slot.z },
        rotationDeg: { x: 0, y: (slot.headingRad * 180) / Math.PI, z: 0 },
        velocityMPerSec: { x: 0, y: 0, z: 0 },
        spinRadPerSec: { x: 0, y: 0, z: 0 },
        boostDurationSec: 0,
      });
    }
    const humanBySlot = new Map(humanSeats.map((entry) => [entry.slotIndex, entry.characterId]));
    for (const kart of karts) {
      const humanId = humanBySlot.get(kart.slotIndex) ?? (kart.isPerson ? ownCharacterId : null);
      if (humanId) {
        kart.isPerson = true;
        kart.playerId = humanId;
        kart.driver = null;
        if (physics.characterState(humanId)) physics.seatCharacter(humanId, kart.bodyId, 0);
      } else {
        const botId = botCharacterId(kart.slotIndex);
        if (!physics.characterState(botId)) {
          const slot = gridSlot(kart.slotIndex);
          physics.addCharacter(botId, { positionM: { x: slot.x, y: KART.gridHeightM + 0.3, z: slot.z } });
        }
        physics.seatCharacter(botId, kart.bodyId, 0);
        kart.driver ??= rivalDriverFor(kart);
      }
    }
  }

  /**
   * Advances the authoritative judge by one fixed step (typically 1/60 s).
   * - readBody(bodyId): physics.bodyState(bodyId)
   * - setBody(bodyId, changes): physics.setBody(bodyId, changes)
   * - setBotInput(botId, input): sets rival bot input on physics
   * - personGasBySlot: Map<slotIndex, number> (0..1 gas held on the grid for flying start / stall)
   */
  function stepAuthority(stepSec, { readBody, setBody, setBotInput, personGasBySlot = null }) {
    if (stage === "done") return;
    clockSec += stepSec;

    // Track gas held during lights for flying start or stall.
    if (stage === "lights" && personGasBySlot) {
      for (const kart of karts) {
        if (!kart.isPerson) continue;
        const gasShare = personGasBySlot.get(kart.slotIndex) ?? 0;
        if (gasShare > 0.5 && kart.gasFromSec === null) kart.gasFromSec = clockSec;
        if (gasShare <= 0.5) kart.gasFromSec = null;
      }
    }

    // Go! Release every kart from fixed to moving and award flying starts.
    if (stage === "lights" && clockSec >= 0) {
      stage = "racing";
      events.push({ kind: "go" });
      for (const [kartIndex, kart] of karts.entries()) {
        let boostDurationSec = 0;
        if (kart.isPerson) {
          const gasShare = personGasBySlot?.get(kart.slotIndex) ?? 0;
          const earlySec = kart.gasFromSec === null ? null : -kart.gasFromSec;
          if (gasShare > 0.5 && earlySec !== null && earlySec <= RACE.startBoostFromSec) {
            boostDurationSec = KART.startBoostSec;
            events.push({ kind: "flying_start", kartIndex });
            events.push({ kind: "boost", kartIndex });
          } else if (earlySec !== null && earlySec > RACE.startStallFromSec && gasShare > 0.5) {
            kart.stallLeftSec = RACE.stallSec;
            events.push({ kind: "stall", kartIndex });
          }
        } else if (((kart.rivalIndex ?? kartIndex) * 5 + 3) % 4 === 0) {
          boostDurationSec = KART.startBoostSec * 0.55;
        }
        setBody(kart.bodyId, { motionKind: "moving", ...(boostDurationSec > 0 ? { boostDurationSec } : {}) });
      }
    }

    // Sync each kart from physics, emit feel events, track laps, and steer rival bots.
    for (const [kartIndex, kart] of karts.entries()) {
      const bodyState = readBody(kart.bodyId);
      syncKartFromBody(kart, bodyState);

      if (kart.hitCooldownSec > 0) kart.hitCooldownSec = Math.max(0, kart.hitCooldownSec - stepSec);
      const speedDrop = kart.prevSpeedMPerSec - kart.speedMPerSec;
      if (stage === "racing" && speedDrop > 3.2 && kart.hitCooldownSec <= 0) {
        const nearBarrier = Math.abs(kart.place.acrossM) > TRACK.barrierFromMiddleM - 2.4;
        kart.lastHitMPerSec = speedDrop * 1.4;
        kart.hitCooldownSec = 0.25;
        events.push({ kind: nearBarrier ? "barrier" : "bump", kartIndex });
      }
      if (stage === "racing" && kart.boostLeftSec > kart.prevBoostSec + 0.15) {
        events.push({ kind: "boost", kartIndex });
      }
      if (stage === "racing" && Boolean(kart.drift) && !kart.prevDrifting) {
        events.push({ kind: "drift_start", kartIndex });
      }
      kart.prevSpeedMPerSec = kart.speedMPerSec;
      kart.prevBoostSec = kart.boostLeftSec;
      kart.prevDrifting = Boolean(kart.drift);

      if (kart.stallLeftSec > 0) kart.stallLeftSec = Math.max(0, kart.stallLeftSec - stepSec);

      // Drive rival bots (and auto-coast finished bots).
      if (!kart.isPerson && kart.driver) {
        const botId = botCharacterId(kart.slotIndex);
        if (stage === "lights") {
          setBotInput(botId, controlsToPhysicsInput({ steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false }));
        } else {
          const ownControls = kart.driver.drive(kart, { stepSec, playerDistanceM: leadingPersonM(), ownDistanceM: kart.totalM, isRacing: true });
          const gasShare = kart.finishedAtSec === null ? ownControls.gasShare : ownControls.gasShare * 0.35;
          setBotInput(botId, controlsToPhysicsInput({ ...ownControls, gasShare }));
        }
      }

      // Lap counting around the closed circuit line.
      let gainM = kart.place.distanceM - kart.lastDistanceM;
      if (gainM < -LINE.lengthM / 2) gainM += LINE.lengthM;
      if (gainM > LINE.lengthM / 2) gainM -= LINE.lengthM;
      kart.totalM += gainM;
      kart.lastDistanceM = kart.place.distanceM;
      const lapNowNumber = Math.floor(kart.totalM / LINE.lengthM) + 1;
      if (lapNowNumber > kart.lap && stage === "racing" && kart.finishedAtSec === null) {
        if (kart.lap >= 1) kart.lapTimesSec.push(clockSec - kart.lapStartSec);
        kart.lapStartSec = clockSec;
        kart.lap = lapNowNumber;
        if (kart.lap > TRACK.lapCount) {
          kart.finishedAtSec = clockSec;
          kart.lap = TRACK.lapCount;
          if (firstFinishSec === null && kart.isPerson) firstFinishSec = clockSec;
          events.push({ kind: "finish", kartIndex, place: placeOf(kartIndex) });
        } else if (kart.lap > 1) {
          events.push({ kind: kart.lap === TRACK.lapCount ? "last_lap" : "lap", kartIndex, lap: kart.lap });
        }
      }
    }

    // Standings: finished karts in finish order, then active karts by totalM.
    const before = places;
    places = karts.map((_, index) => index).sort((firstIndex, secondIndex) => {
      const firstKart = karts[firstIndex];
      const secondKart = karts[secondIndex];
      if (firstKart.finishedAtSec !== null || secondKart.finishedAtSec !== null) return (firstKart.finishedAtSec ?? Infinity) - (secondKart.finishedAtSec ?? Infinity);
      return secondKart.totalM - firstKart.totalM;
    });
    if (stage === "racing") {
      for (const [kartIndex, kart] of karts.entries()) {
        if (!kart.isPerson || kart.finishedAtSec !== null) continue;
        const wasIndex = before.indexOf(kartIndex);
        const nowIndex = places.indexOf(kartIndex);
        if (nowIndex < wasIndex) events.push({ kind: "place_gained", kartIndex, place: nowIndex + 1 });
        if (nowIndex > wasIndex) events.push({ kind: "place_lost", kartIndex, place: nowIndex + 1 });
      }
    }

    const humanKarts = karts.filter((kart) => kart.isPerson);
    const peopleDone = humanKarts.length > 0 && humanKarts.every((kart) => kart.finishedAtSec !== null);
    if (stage === "racing" && peopleDone && firstFinishSec !== null && (clockSec - firstFinishSec > RACE.finishWaitSec || karts.every((kart) => kart.finishedAtSec !== null))) {
      stage = "done";
      events.push({ kind: "done" });
    }
  }

  /** Syncs kart positions/velocities/wheel states on a render frame from physics.drawnBody (smooth interpolation). */
  function syncDrawn(readDrawnBody) {
    for (const kart of karts) {
      const drawn = readDrawnBody(kart.bodyId);
      if (drawn) syncKartFromBody(kart, drawn);
      // Held on the grid, a kart stands: online its body still tells the speed it had as the last race ended.
      if (stage === "lights") Object.assign(kart, { forwardMPerSec: 0, sidewaysMPerSec: 0, speedMPerSec: 0 });
    }
  }

  /** Compact serializable snapshot for broadcasting over @zaisma/net eventsKind. */
  function snapshot() {
    return {
      stage,
      clockSec: Math.round(clockSec * 100) / 100,
      order: [...places],
      karts: karts.map((kart) => ({
        slotIndex: kart.slotIndex,
        isPerson: kart.isPerson,
        playerId: kart.playerId,
        lap: kart.lap,
        finishedAtSec: kart.finishedAtSec === null ? null : Math.round(kart.finishedAtSec * 100) / 100,
        lapTimesSec: kart.lapTimesSec.map((t) => Math.round(t * 100) / 100),
      })),
    };
  }

  /** Applies an authority snapshot on an online client, emitting client-side race events for HUD/sound. */
  function applySnapshot(given) {
    if (!given || typeof given !== "object") return;
    const prevStage = stage;
    const prevOrder = places;
    stage = given.stage ?? stage;
    if (typeof given.clockSec === "number") clockSec = given.clockSec;
    if (Array.isArray(given.order) && given.order.length === karts.length) places = [...given.order];
    if (prevStage === "lights" && stage === "racing") events.push({ kind: "go" });
    // A race started again: every kart is back on the grid, not where the last race left it on the line.
    if (prevStage !== "lights" && stage === "lights") {
      for (const kart of karts) {
        const slot = gridSlot(kart.slotIndex);
        kart.place = placeOn(slot.x, slot.z);
      }
    }
    if (Array.isArray(given.karts)) {
      for (const entry of given.karts) {
        const kart = karts[entry.slotIndex];
        if (!kart) continue;
        const prevLap = kart.lap;
        const prevFinished = kart.finishedAtSec;
        kart.isPerson = Boolean(entry.isPerson);
        kart.playerId = entry.playerId ?? null;
        kart.lap = entry.lap ?? kart.lap;
        kart.finishedAtSec = entry.finishedAtSec ?? null;
        if (Array.isArray(entry.lapTimesSec)) kart.lapTimesSec = entry.lapTimesSec;
        if (prevFinished === null && kart.finishedAtSec !== null) {
          events.push({ kind: "finish", kartIndex: kart.slotIndex, place: placeOf(kart.slotIndex) });
        } else if (kart.lap > prevLap && kart.lap > 1 && kart.finishedAtSec === null) {
          events.push({ kind: kart.lap === TRACK.lapCount ? "last_lap" : "lap", kartIndex: kart.slotIndex, lap: kart.lap });
        }
      }
    }
    if (stage === "racing" && prevOrder.length === places.length) {
      for (const [kartIndex, kart] of karts.entries()) {
        if (!kart.isPerson || kart.finishedAtSec !== null) continue;
        const wasIndex = prevOrder.indexOf(kartIndex);
        const nowIndex = places.indexOf(kartIndex);
        if (nowIndex < wasIndex) events.push({ kind: "place_gained", kartIndex, place: nowIndex + 1 });
        if (nowIndex > wasIndex) events.push({ kind: "place_lost", kartIndex, place: nowIndex + 1 });
      }
    }
    if (prevStage !== "done" && stage === "done") events.push({ kind: "done" });
  }

  return {
    karts,
    stage: () => stage,
    clockSec: () => clockSec,
    lightsOn,
    placeOf,
    order: () => [...places],
    setupGrid,
    handToRival,
    stepAuthority,
    syncDrawn,
    snapshot,
    applySnapshot,
    takeEvents() {
      const taken = events;
      events = [];
      return taken;
    },
  };
}

/**
 * Convenience wrapper for solo play on @zaisma/physics (createPhysics): runs physics and the race judge together
 * at 60 Hz with one call per frame.
 */
export function createSoloRace({ physics, level = "club", seed = 1, personSlotIndex = RACE.firstPersonSlotIndex }) {
  const judge = createRaceJudge({ level, seed, personSlots: [personSlotIndex] });
  judge.setupGrid(physics, { ownCharacterId: physics.ownCharacterId });
  let clockMs = 0;
  let leftoverSec = 0;
  const gasMap = new Map();

  return {
    ...judge,
    physics,
    youIndex: personSlotIndex,
    step(deltaSec, controlsByPerson) {
      const controls = controlsByPerson[0] ?? { steerShare: 0, gasShare: 0, isBraking: false, isDriftHeld: false };
      const you = judge.karts[personSlotIndex];
      const effectiveControls = you.finishedAtSec !== null
        ? { steerShare: 0, gasShare: 0, isBraking: speedOf(you) > 4, isDriftHeld: false }
        : you.stallLeftSec > 0
          ? { ...controls, gasShare: 0 }
          : controls;
      gasMap.set(personSlotIndex, controls.gasShare ?? 0);
      physics.setInput(controlsToPhysicsInput(effectiveControls));
      leftoverSec += Math.min(deltaSec, 0.1);
      while (leftoverSec >= STEP_SEC) {
        leftoverSec -= STEP_SEC;
        clockMs += STEP_SEC * 1000;
        physics.update(clockMs);
        judge.stepAuthority(STEP_SEC, {
          readBody: (id) => physics.bodyState(id),
          setBody: (id, changes) => physics.setBody(id, changes),
          setBotInput: (botId, input) => physics.setInput(input, { characterId: botId }),
          personGasBySlot: gasMap,
        });
      }
      judge.syncDrawn((id) => physics.drawnBody(id));
    },
  };
}
