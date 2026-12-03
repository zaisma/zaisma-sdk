// A simulation: things that move every fixed step from inputs, the same code wherever it runs. One runtime holds
// one kind's things in one place (a player's game, or the game server) and plays every part the place calls for:
//
// - Where this place is the word on a thing (the game server; on the relay a player's own character, the host's
//   world), it steps it from its inputs, keeps a short history of it, and says what changed to everyone else:
//   only to those who don't have it yet, only what differs from what they're known to have, the most urgent
//   first when it doesn't all fit, and nothing at all while nothing changes.
// - Where someone else is the word and this player acts on it, it steps ahead at once from the player's inputs
//   (prediction), and when the word arrives for a step it already ran, compares: the same, and nothing happens;
//   different, and it goes back to that step with the word and runs the steps since again, then lets what moved
//   on screen ease to where it should be.
// - Everything else is drawn a moment behind, blended between what arrived.
//
// Things that step on their own (characters) are checked and run again one at a time, and other players' are
// drawn behind. Things that step together (a world of bodies many players push) are all run ahead and run again
// together, so what two players do to one body meets in one place. The core (sync.js) carries the bits.
import { bitCountFor } from "./bits.js";
import { createStateRing, createStreamClockFromSettings } from "./timing.js";
import { SHARED_ID_PATTERN, jsonSizeBytes, refuse } from "./wire.js";

/** Changes of a thing kept where it's simulated: its history, for going back to a step and for judging a hit by what a player saw. */
const LOCAL_RING_ENTRY_COUNT = 128;
/** Values of a thing kept as they arrived, to blend between and to read changes against. */
const RECEIVED_RING_ENTRY_COUNT = 16;
/** Sends of a thing since the newest one the other side said it got, past which it's sent whole: the other side keeps no more than that. */
const MAXIMUM_SENT_SINCE_ACKNOWLEDGED_COUNT = RECEIVED_RING_ENTRY_COUNT - 4;
/** Steps of a player's own inputs kept, to run again and to send again. */
const INPUT_RING_TICK_COUNT = 128;
/** Steps of inputs one frame carries at most. */
export const MAXIMUM_INPUT_COUNT_PER_FRAME = 30;
/** Steps of a player's inputs whoever is in charge keeps waiting for their step. */
const INPUT_BUFFER_TICK_COUNT = 64;
/** How long a thing keeps moving on its last input while none arrive, before it's given none. */
const INPUT_HOLD_DURATION_SEC = 0.4;
/** Inputs further ahead of now than this aren't kept: nobody is that far ahead. */
const MAXIMUM_INPUT_LEAD_DURATION_SEC = 2;
/** Steps a game runs again at most when the word differs (a little more than the furthest it ever runs ahead); further back than that, it jumps to the word. */
const MAXIMUM_REPLAY_DURATION_SEC = 1.25;
/** How many times the usual gap between snapshots two values may be apart and still be one movement; further, the thing rested in between. */
const BLENDED_GAP_INTERVAL_COUNT = 4;
/** Things one kind holds in one room, at most. */
export const MAXIMUM_ENTITY_COUNT = 4096;
/** What a thing added while playing is made of (its shapes, its mass), as JSON, at most: it travels whole with the thing, once. */
export const MAXIMUM_ENTITY_DATA_SIZE_BYTES = 12 * 1024;
/** How many times more gently anything that isn't this player's own eases to the word: there's no hand on it to feel a lag, and it has further to go. */
const OTHERS_SMOOTHING_FACTOR_NUMBER = 2.5;
/** How quickly a thing moves into (or out of) the time of the thing it's drawn with, when that changes: most of the way in about twice this. */
const DRAWN_WITH_EASING_SEC = 0.12;
/** A correction smaller than this isn't told: it's the rounding of numbers on their trip. */
const MINIMUM_TOLD_CORRECTION_NUMBER = 1e-4;
/** What a step said happened (emit), kept for the game server's own code to take, at most: the oldest go first. */
const MAXIMUM_KEPT_EMITTED_COUNT = 4096;
/** How much later than its own step a player's input may be judged, when a stall made it late: past this it's judged at this. */
const MAXIMUM_LATE_VIEW_DURATION_SEC = 0.1;
const EMITTED_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** Steps whose every value is checked against its field at first, and how often after. */
const FIT_CHECKED_TICK_COUNT = 3600;
const FIT_CHECK_EVERY_TICK_COUNT = 60;
/** How recent the game's last drawing of others must be to stand for what a player saw when they acted. */
const SEEN_DRAWN_FRESH_MS = 100;

const NO_BASELINE_TICK_INDEX = -1;
const DECLARED_BASELINE_TICK_INDEX = -2;
const RECORD_CHANGES_CODE = 0;
const RECORD_WHOLE_CODE = 1;
const RECORD_IDENTITY_CODE = 2;
const RECORD_REMOVED_CODE = 3;
const KNOWN_NOT_CODE = 0;
const KNOWN_SENT_CODE = 1;
const KNOWN_CODE = 2;
/** What a view remembers of each record it sent: the slot, the thing's version, the send's number, which thing it was, and the record's code. */
export const SENT_RECORD_NUMBER_COUNT = 5;

const flagsNumberOf = (isResting, resetCount) => (isResting ? 1 : 0) | ((resetCount & 3) << 1);

/** Checks an id of something shared. */
export function checkSharedId(sharedId, field) {
  if (typeof sharedId !== "string" || !SHARED_ID_PATTERN.test(sharedId)) refuse("bad_id", `${JSON.stringify(sharedId)} isn't an id.`, field, 'Give 1 to 64 letters, digits, "_", ".", ":" or "-", like "bot:1". A player\'s own thing has the player\'s id.');
  return sharedId;
}

/**
 * The simulation where the game keeps each thing's state as a plain object and gives the step: stepEntity for
 * things that step on their own, or stepWorld for things that step together. After each step the state is put on
 * its shape's steps, so every place that ran the same inputs holds the very same state.
 */
export function createObjectAdaptor({ stepEntity = null, stepWorld = null, drawnWith = null, idleInput }) {
  // The states and inputs a step gets are the core's own, filled again every step: a step changes them in place (or
  // answers a new state) and never keeps them.
  const held = new Map();
  /** The world as the game's own functions read it outside a step. */
  const worldView = {
    ids: () => [...held.keys()],
    has: (entityId) => held.has(entityId),
    state: (entityId) => held.get(entityId)?.state ?? null,
    entityKindName: (entityId) => held.get(entityId)?.entityKindName ?? null,
    controllerPlayerId: (entityId) => held.get(entityId)?.controllerPlayerId ?? null,
    entityData: (entityId) => held.get(entityId)?.entityData ?? null,
  };
  const adaptor = {
    drawnWith: drawnWith ? (entityId) => drawnWith(entityId, worldView) : undefined,
    isStateOnSteps: true,
    add(entityInfo, state) {
      held.set(entityInfo.id, { id: entityInfo.id, entityKindName: entityInfo.entityKindName, controllerPlayerId: entityInfo.controllerPlayerId, entityData: entityInfo.entityData ?? null, state });
    },
    remove(entityId) {
      held.delete(entityId);
    },
    read: (entityId) => held.get(entityId)?.state ?? null,
    write(entityId, state) {
      const entry = held.get(entityId);
      if (entry) entry.state = state;
    },
    step(stepContext) {
      if (stepWorld) {
        stepWorld(
          { ...worldView, input: (entityId) => stepContext.inputOf(entityId) ?? { ...idleInput } },
          { tickIndex: stepContext.tickIndex, tickDurationSec: stepContext.tickDurationSec, isReplay: stepContext.isReplay, isInCharge: stepContext.isInCharge, roomState: stepContext.roomState ?? null, emit: stepContext.emit },
        );
        return;
      }
      for (const entityId of stepContext.entityIds ?? [...held.keys()]) {
        const entry = held.get(entityId);
        if (!entry) continue;
        const answered = stepEntity(entry.state, stepContext.inputOf(entityId) ?? { ...idleInput }, {
          entityId,
          entityKindName: entry.entityKindName,
          tickIndex: stepContext.tickIndex,
          tickDurationSec: stepContext.tickDurationSec,
          isReplay: stepContext.isReplay,
          isInCharge: stepContext.isInChargeOf(entityId),
          roomState: stepContext.roomState ?? null,
          roomFields: stepContext.roomFields ?? null,
          emit: (eventName, payload) => stepContext.emit(eventName, payload, { entityId }),
        });
        if (answered !== undefined && answered !== null) entry.state = answered;
      }
    },
  };
  return adaptor;
}

/**
 * One kind's runtime in one place. definition says what the kind is (its entity kinds and their shapes, its input
 * shape, how it opens its simulation); place says where this is: { isServer, myPlayerId, isSpectator,
 * authorityKind, authorityPlayerId(), playerIds(), ticksPerSec, settings, ask, tell, hasHandlers, roomState(),
 * nowMs(), durable }. The sync engine (sync.js) drives it.
 */
export function createSimulationRuntime(definition, place) {
  const { entityKinds, inputShape } = definition;
  const kindBitCount = entityKinds.length > 1 ? bitCountFor(entityKinds.length - 1) : 0;
  const kindByName = new Map(entityKinds.map((entityKind, index) => [entityKind.name, { ...entityKind, index }]));
  const kindsByIndex = [...kindByName.values()];
  const tickDurationSec = 1 / place.ticksPerSec;
  const idleInput = inputShape ? inputShape.defaults() : null;
  const idleInputSlots = inputShape ? inputShape.toSlots(idleInput, new Int32Array(inputShape.slotCount)) : null;
  const isRoomTable = place.isServer || place.authorityKind === "server" || definition.relayAuthorityKind === "host";
  const myTableKey = isRoomTable ? "room" : place.myPlayerId;
  const listeners = { added: new Set(), removed: new Set() };
  /** The clock a sender's things are drawn on: the place's own, shared by every kind, or this kind's own where the place keeps none. */
  const ownClocks = new Map();
  const clockFor = (tableKey) => {
    if (place.clockFor) return place.clockFor(tableKey);
    if (!ownClocks.has(tableKey)) ownClocks.set(tableKey, createStreamClockFromSettings(place.ticksPerSec, place.settings));
    return ownClocks.get(tableKey);
  };

  /** Every thing this place knows, by id. */
  const entitiesById = new Map();
  /** Things by who is the word on them and their slot there: "room" for the room's (the game server's, or the host's world), a player's id for theirs. */
  const tables = new Map();
  /** The views this place says its own things to. */
  const kindViews = new Set();
  /** Each player's inputs waiting for their step, where this place is in charge of them. */
  const inputBuffers = new Map();
  /** Things a host that left was the word on (its bots), until the next host says them or settles without them. */
  const orphans = new Set();
  let adaptor = null;
  let currentTickIndex = null;
  let nextSpawnNumber = 1;
  let needsResync = false;
  /** How far into its next step this place was at its newest frame. */
  let lastFractionNumber = 0;
  let hasUrgentNews = false;
  let lastSweptTickIndex = 0;
  /** Whether this place's newest step has had its snapshot sent yet: a change made before it goes out with it. */
  let isSnapshotOfTickSent = true;
  /**
   * In a world, the steps this game may still run again before a correction waits: it grows with every step run
   * forward, by the setting maximumReplayPct, up to half a second's worth, and a run again spends it.
   */
  let replayCreditTickNumber = null;
  const replayCreditCapacityTickNumber = () => (place.ticksPerSec * place.settings.get("maximumReplayPct")) / 200;
  /** What steps said happened, where this place runs them for the first time: kept for takeEmitted, and told. */
  const keptEmitted = [];
  const emittedListeners = new Set();
  const eventNames = definition.eventNames ?? null;

  // ---- This player's own input ----
  const ownInput = inputShape ? { current: inputShape.defaults(), ring: createStateRing(inputShape.slotCount, INPUT_RING_TICK_COUNT), acknowledgedTickIndex: -1, changedTickIndex: -1, hasUnsent: false, viewDrawnTickNumber: null, viewDelayTickNumber: 0 } : null;

  /**
   * The step a player was seeing everyone else at when they acted: what the game last drew of them (on screen as they
   * pressed), by any kind on the same clock; the clock's own now when nothing was drawn lately.
   */
  const seenTickNumber = (clock) => {
    const nowMs = place.nowMs();
    const lastDrawn = clock.lastDrawn();
    return lastDrawn && nowMs - lastDrawn.atMs <= SEEN_DRAWN_FRESH_MS ? lastDrawn.tickNumber : clock.drawnTickNumber(nowMs);
  };
  const tableOf = (tableKey) => {
    // A sender's things are drawn on one clock, whichever kind they are: what a player sees of everyone else is one moment.
    if (!tables.has(tableKey)) tables.set(tableKey, { tableKey, entities: [], clock: clockFor(tableKey), lastSnapshotTickIndex: null, isConfirming: false, wordAheadTickNumber: null, owedReplayTickIndex: null });
    return tables.get(tableKey);
  };
  const isRoomAuthority = () => place.isServer || (place.authorityKind === "host" && !place.isSpectator && place.authorityPlayerId() === place.myPlayerId);
  const isAuthorityOf = (entity) => (place.isServer ? true : entity.tableKey === "room" ? place.authorityKind === "host" && isRoomAuthority() : entity.tableKey === place.myPlayerId);
  const modeOf = (entity) => {
    if (isAuthorityOf(entity)) return "authority";
    if (place.isSpectator) return "interpolated";
    if (!definition.isIndependent) return "predicted";
    return place.authorityKind === "server" && entity.controllerPlayerId === place.myPlayerId ? "predicted" : "interpolated";
  };
  const telling = (eventName, entityId) => {
    for (const listener of [...listeners[eventName]]) listener(entityId);
  };
  /** A simulation the game opened already (to look around before joining), for the kind to take instead of opening one. */
  let offeredSimulation = null;
  const openAdaptor = () => {
    if (!adaptor) {
      adaptor = offeredSimulation ?? definition.open({ tickDurationSec, ticksPerSec: place.ticksPerSec, isServer: place.isServer, settings: place.settings, room: place.room ?? null });
      offeredSimulation = null;
    }
    return adaptor;
  };
  const isSimulated = (entity) => entity.mode !== "interpolated" && !entity.isRemoved;
  /**
   * Another player's (or the word's own bot's) thing in a world this place runs ahead. This place runs ahead by its
   * whole trip there and back, so its own input is there in time; but what it hears of someone else is only as old as
   * the trip here. The world is still stepped as one, everyone run ahead together, so what two players do to one body
   * meets in one place; but someone else's thing drawn at this place's own step would be drawn ahead of where they
   * are. So it's drawn from this place's own history of it, at the step whoever is in charge is at right now.
   */
  const isOthers = (entity) => !definition.isIndependent && entity.mode === "predicted" && entity.entityKind.hasInput && entity.controllerPlayerId !== place.myPlayerId;

  function newEntity(entityId, entityKind, controllerPlayerId, tableKey, slotIndex, entityData = null) {
    const shape = entityKind.shape;
    return {
      id: entityId,
      entityData,
      entityDataText: entityData === null ? null : JSON.stringify(entityData),
      entityKind,
      shape,
      controllerPlayerId,
      tableKey,
      slotIndex,
      mode: "interpolated",
      spawnNumber: nextSpawnNumber++,
      slots: new Int32Array(shape.slotCount),
      previousSlots: new Int32Array(shape.slotCount),
      declaredSlots: null,
      version: 1,
      /** Raised only when a field everyone gets changes: a view that isn't the thing's own player's is sent nothing for the rest. */
      publicVersion: 1,
      resetCount: 0,
      isResting: false,
      isRemoved: false,
      isConfirmed: true,
      isMirrorStale: true,
      local: null,
      received: null,
      receivedTickIndex: null,
      changedTickIndex: -1,
      inputSlots: entityKind.hasInput && inputShape ? Int32Array.from(idleInputSlots) : null,
      /** The objects a step gets, filled again every step. */
      stepValue: null,
      inputValue: null,
      botInput: null,
      correction: {},
    };
  }

  /** Puts an entity where its mode says: in the simulation when this place steps it, out of it when it's only drawn. */
  function applyMode(entity) {
    const mode = entity.isRemoved ? "interpolated" : modeOf(entity);
    const wasSimulated = isSimulated(entity) && entity.isInAdaptor;
    entity.mode = mode;
    const shouldSimulate = isSimulated(entity);
    if (shouldSimulate && !entity.isInAdaptor) {
      entity.local ??= createStateRing(entity.shape.slotCount, LOCAL_RING_ENTRY_COUNT);
      entity.local.clear();
      if (currentTickIndex !== null) entity.local.push(currentTickIndex, entity.slots, 0, flagsNumberOf(entity.isResting, entity.resetCount));
      entity.previousSlots.set(entity.slots);
      openAdaptor().add({ id: entity.id, entityKindName: entity.entityKind.name, controllerPlayerId: entity.controllerPlayerId, entityData: entity.entityData }, entity.shape.fromSlots(entity.slots));
      entity.isInAdaptor = true;
      entity.correction = {};
    } else if (!shouldSimulate && wasSimulated) {
      adaptor.remove(entity.id);
      entity.isInAdaptor = false;
    }
    if (mode !== "authority") entity.received ??= createStateRing(entity.shape.slotCount, RECEIVED_RING_ENTRY_COUNT);
  }

  function clearOwed(kindView, slotIndex) {
    if (!kindView.owedFlags[slotIndex]) return;
    kindView.owedFlags[slotIndex] = 0;
    kindView.owedCount -= 1;
  }

  function resetSlotInViews(slotIndex, isDeclared) {
    for (const kindView of kindViews) {
      growKindView(kindView, slotIndex + 1);
      clearOwed(kindView, slotIndex);
      kindView.knownCodes[slotIndex] = isDeclared ? KNOWN_CODE : KNOWN_NOT_CODE;
      kindView.acknowledgedVersionNumbers[slotIndex] = 0;
      kindView.acknowledgedTickIndexes[slotIndex] = isDeclared ? DECLARED_BASELINE_TICK_INDEX : NO_BASELINE_TICK_INDEX;
      kindView.sentCounts[slotIndex] = 0;
      kindView.acknowledgedSentCounts[slotIndex] = 0;
      kindView.priorityNumbers[slotIndex] = 0;
    }
  }

  /** Adds a thing this place is the word on. */
  function addOwn(entityId, entityKind, state, controllerPlayerId, isDeclared, entityData = null) {
    const table = tableOf(myTableKey);
    let slotIndex = table.entities.findIndex((held) => held === null || held === undefined);
    if (slotIndex === -1) slotIndex = table.entities.length;
    if (slotIndex >= MAXIMUM_ENTITY_COUNT) refuse("too_many_entities", `A room holds at most ${MAXIMUM_ENTITY_COUNT} things of one kind.`, "entityId", "Remove the ones nobody needs.");
    const entity = newEntity(entityId, entityKind, controllerPlayerId, myTableKey, slotIndex, entityData);
    entity.shape.toSlots(state, entity.slots);
    if (isDeclared) {
      entity.declaredSlots = Int32Array.from(entity.slots);
      entity.version = 0;
      entity.publicVersion = 0;
    }
    table.entities[slotIndex] = entity;
    entitiesById.set(entityId, entity);
    resetSlotInViews(slotIndex, isDeclared);
    applyMode(entity);
    telling("added", entityId);
    return entity;
  }

  /** Takes a thing away for everyone: it stays as a mark in its slot until every view has heard. */
  function removeOwn(entity) {
    if (entity.isInAdaptor) {
      adaptor.remove(entity.id);
      entity.isInAdaptor = false;
    }
    entity.isRemoved = true;
    entity.version += 1;
    entity.removedTickIndex = currentTickIndex ?? 0;
    // A view that was never told of it has nothing left to hear about it.
    for (const kindView of kindViews) if (entity.slotIndex < kindView.capacityCount && kindView.knownCodes[entity.slotIndex] === KNOWN_NOT_CODE) clearOwed(kindView, entity.slotIndex);
    entitiesById.delete(entity.id);
    telling("removed", entity.id);
  }

  /** Forgets a thing this place only followed. */
  function forgetReceived(entity) {
    const table = tables.get(entity.tableKey);
    if (table && table.entities[entity.slotIndex] === entity) table.entities[entity.slotIndex] = null;
    if (entity.isInAdaptor) {
      adaptor.remove(entity.id);
      entity.isInAdaptor = false;
      if (table) table.isRunAgainOwed = true;
    }
    entity.isRemoved = true;
    if (entitiesById.get(entity.id) === entity) {
      entitiesById.delete(entity.id);
      telling("removed", entity.id);
    }
  }

  /** The declared things: there from the start in every place, in the same slots, so nobody has to be told of them. */
  function addDeclared() {
    for (const declared of definition.declaredEntities ?? []) {
      const entityKind = kindByName.get(declared.entityKindName);
      if (place.isServer || isRoomAuthority()) addOwn(declared.id, entityKind, declared.state, declared.controllerPlayerId ?? null, true, declared.entityData ?? null);
      else {
        const table = tableOf("room");
        const entity = newEntity(declared.id, entityKind, declared.controllerPlayerId ?? null, "room", table.entities.length, declared.entityData ?? null);
        entity.shape.toSlots(declared.state, entity.slots);
        entity.declaredSlots = Int32Array.from(entity.slots);
        entity.version = 0;
        entity.publicVersion = 0;
        table.entities.push(entity);
        entitiesById.set(entity.id, entity);
        applyMode(entity);
        telling("added", entity.id);
      }
    }
  }

  // ---- The durable copy: what a game server's room carries on from after a restart, as plain JSON ----

  function restoreDurable() {
    const { durable } = place;
    if (!durable) return;
    durable.entities ??= {};
    durable.removed_declared_ids ??= [];
    for (const removedId of durable.removed_declared_ids) {
      const entity = entitiesById.get(removedId);
      if (entity) removeOwn(entity);
    }
    for (const [entityId, kept] of Object.entries(durable.entities)) {
      const entityKind = kindByName.get(kept.entity_kind);
      if (!entityKind || !Array.isArray(kept.slots)) continue;
      // Kept by the game's earlier version, whose fields may have been others: what both have is carried over. A room kept
      // before layouts were says none, and comes back only when its numbers are as many.
      const keptLayout = durable.layouts?.[kept.entity_kind];
      const isSameLayout = keptLayout ? JSON.stringify(keptLayout) === JSON.stringify(entityKind.shape.layout) : kept.slots.length === entityKind.shape.slotCount;
      const slots = isSameLayout ? kept.slots : entityKind.shape.slotsFromLayout(keptLayout, kept.slots);
      if (!slots || slots.length !== entityKind.shape.slotCount) continue;
      let entity = entitiesById.get(entityId);
      const state = entityKind.shape.fromSlots(slots);
      if (!entity) entity = addOwn(entityId, entityKind, state, kept.controller_player_id ?? null, false, kept.entity_data ?? null);
      else setState(entity, state, true);
      entity.resetCount = (kept.reset_count ?? 0) & 3;
    }
    durable.layouts = Object.fromEntries(kindsByIndex.map((entityKind) => [entityKind.name, entityKind.shape.layout]));
  }

  function mirrorDurable() {
    const { durable } = place;
    if (!durable) return;
    const table = tableOf(myTableKey);
    const liveIds = new Set();
    for (const entity of table.entities) {
      if (!entity) continue;
      if (entity.isRemoved) {
        if (entity.declaredSlots && !durable.removed_declared_ids.includes(entity.id)) durable.removed_declared_ids.push(entity.id);
        continue;
      }
      liveIds.add(entity.id);
      if (!entity.isMirrorStale) continue;
      entity.isMirrorStale = false;
      if (entity.declaredSlots && entity.version === 0) continue;
      durable.entities[entity.id] = { entity_kind: entity.entityKind.name, controller_player_id: entity.controllerPlayerId, slots: Array.from(entity.slots), reset_count: entity.resetCount };
      if (entity.entityData !== null && !entity.declaredSlots) durable.entities[entity.id].entity_data = entity.entityData;
    }
    for (const entityId of Object.keys(durable.entities)) if (!liveIds.has(entityId)) delete durable.entities[entityId];
  }

  // ---- Stepping ----

  /** A thing's new state from the simulation: noted, with its version raised when it differs. */
  const scratchByShape = new Map();
  const beforeScratchByShape = new Map();
  const beforeScratchOf = (shape) => {
    if (!beforeScratchByShape.has(shape)) beforeScratchByShape.set(shape, new Int32Array(shape.slotCount));
    return beforeScratchByShape.get(shape);
  };
  const scratchOf = (shape) => {
    if (!scratchByShape.has(shape)) scratchByShape.set(shape, new Int32Array(shape.slotCount));
    return scratchByShape.get(shape);
  };
  function takeState(entity, tickIndex) {
    // A thing its simulation says is still at rest is as it was: nothing to read.
    if (entity.isResting && !entity.hasInputNews && adaptor.isResting?.(entity.id)) return;
    const read = adaptor.read(entity.id);
    if (!read) return;
    // A step that leaves a value its field can't hold is said once: looked at every step for the first minutes, then now and then.
    if (fitCheckLeftCount > 0 || tickIndex % FIT_CHECK_EVERY_TICK_COUNT === 0) entity.shape.warnUnfit(read, `${entity.id} of the kind ${definition.name}`);
    const scratch = scratchOf(entity.shape);
    entity.shape.toSlots(read, scratch);
    const isResting = adaptor.isResting ? Boolean(adaptor.isResting(entity.id)) : false;
    let isChanged = isResting !== entity.isResting || Boolean(entity.hasInputNews);
    entity.hasInputNews = false;
    for (let index = 0; index < scratch.length; index += 1) if (scratch[index] !== entity.slots[index]) isChanged = true;
    if (adaptor.isStateOnSteps) {
      entity.stepValue = entity.shape.fromSlots(scratch, 0, adaptor.isReusingStates === false ? null : entity.stepValue);
      adaptor.write(entity.id, entity.stepValue, { isResting, isTeleport: false });
    }
    if (!isChanged) return;
    for (let index = 0; index < scratch.length; index += 1) if (scratch[index] !== entity.slots[index]) entity.changedTickIndex = tickIndex;
    if (isResting !== entity.isResting || !entity.shape.isPublicSame(scratch, 0, entity.slots, 0)) entity.publicVersion += 1;
    entity.slots.set(scratch);
    entity.isResting = isResting;
    entity.version += 1;
    entity.isMirrorStale = true;
    entity.local.push(tickIndex, entity.slots, 0, flagsNumberOf(isResting, entity.resetCount));
  }

  /** A player's input buffer where this place is in charge of their things. */
  function bufferOf(playerId) {
    if (!inputBuffers.has(playerId)) {
      inputBuffers.set(playerId, {
        ring: createStateRing(inputShape.slotCount, INPUT_BUFFER_TICK_COUNT),
        newestTickIndex: -1,
        /** For each step's input, the step (with its fraction) its player was drawing everyone else at when they made it. */
        viewTickNumbers: new Float64Array(INPUT_BUFFER_TICK_COUNT),
        heldInputTickIndex: -1,
        heldSlots: Int32Array.from(idleInputSlots),
        heldTickCount: 0,
        carriedPressNames: [],
        /** What the player was drawing when they made a late press that's carried to the next step. */
        carriedViewTickNumber: null,
        /** The input this step took, and the step: every thing the player moves takes the same one. */
        takenTickIndex: null,
        takenSlots: Int32Array.from(idleInputSlots),
        /** What the player was drawing when they made the input taken now, and the step that input was made for. */
        viewTickNumber: null,
        viewInputTickIndex: null,
      });
    }
    return inputBuffers.get(playerId);
  }

  /**
   * The input a player's things take at a step: theirs for that step when it came in time, else their last a little
   * longer, else none (but fields that hold keep their last). A press that came late is never lost. It's worked out
   * once a step: every thing the player moves takes the same input (a walker and the cart they pull, a driver and
   * their car).
   */
  function takeBufferedInput(playerId, tickIndex, entity) {
    const buffer = bufferOf(playerId);
    if (buffer.takenTickIndex !== tickIndex) {
      buffer.takenTickIndex = tickIndex;
      const firstIndex = buffer.ring.firstIndexAt(tickIndex);
      if (firstIndex >= 0) {
        buffer.takenSlots.set(buffer.ring.slots.subarray(firstIndex, firstIndex + inputShape.slotCount));
        buffer.heldSlots.set(buffer.takenSlots);
        buffer.heldInputTickIndex = tickIndex;
        buffer.heldTickCount = 0;
        buffer.isStopped = false;
        buffer.viewTickNumber = buffer.viewTickNumbers[tickIndex % INPUT_BUFFER_TICK_COUNT];
        buffer.viewInputTickIndex = tickIndex;
      } else {
        // None for this step. What they held carries on: for a moment whatever it does, and after that only while it
        // moves nothing (a player standing with their view turned says nothing more, and stays as they are). A thing
        // still moving on an input nobody has confirmed for that long is a player whose connection stalled: it's
        // given none until they're heard again, but what holds (where they aim) stays as it was.
        buffer.heldTickCount += 1;
        if (buffer.heldTickCount > INPUT_HOLD_DURATION_SEC * place.ticksPerSec && entity.changedTickIndex >= tickIndex - 1) buffer.isStopped = true;
        if (buffer.isStopped) inputShape.toSlots(inputShape.idleFrom(buffer.heldSlots), buffer.takenSlots);
        else buffer.takenSlots.set(buffer.heldSlots);
        // What they're drawing moves on with time while they hold.
        if (buffer.viewTickNumber !== null) {
          buffer.viewTickNumber += 1;
          buffer.viewInputTickIndex = tickIndex;
        }
      }
      buffer.pressedNames = buffer.carriedPressNames;
      buffer.carriedPressNames = [];
      if (buffer.pressedNames.length && buffer.carriedViewTickNumber !== null) {
        // A late press is judged by what its player saw when they pressed.
        buffer.viewTickNumber = buffer.carriedViewTickNumber.viewTickNumber;
        buffer.viewInputTickIndex = buffer.carriedViewTickNumber.inputTickIndex;
      }
      buffer.carriedViewTickNumber = null;
    }
    entity.inputValue = inputShape.fromSlots(buffer.takenSlots, 0, entity.inputValue);
    let input = entity.inputValue;
    if (buffer.heldInputTickIndex !== tickIndex) for (const name of inputShape.pressNames) input[name] = false;
    for (const name of buffer.pressedNames) input[name] = true;
    if (place.hasHandlers("beforeInput")) {
      const answered = place.ask("beforeInput", input, { kindName: definition.name, entityId: entity.id, playerId, roomState: place.roomState() });
      input = answered === null ? inputShape.idleFrom(buffer.heldSlots) : inputShape.settle(answered);
    }
    return input;
  }

  /** This player's own input at a step, from what was set when the step first ran. */
  function ownInputAt(tickIndex, entity) {
    const firstIndex = ownInput.ring.firstIndexAt(tickIndex);
    if (firstIndex < 0) return { ...idleInput };
    entity.inputValue = inputShape.fromSlots(ownInput.ring.slots, firstIndex, entity.inputValue);
    return entity.inputValue;
  }

  /** The input each thing takes at a step, by who moves it. */
  function inputFor(entity, tickIndex) {
    if (!entity.entityKind.hasInput || !inputShape) return null;
    let input;
    if (entity.controllerPlayerId !== null && entity.controllerPlayerId === place.myPlayerId) input = ownInputAt(tickIndex, entity);
    else if (entity.mode === "authority") {
      if (entity.controllerPlayerId !== null) input = takeBufferedInput(entity.controllerPlayerId, tickIndex, entity);
      else {
        input = entity.botInput ? { ...entity.botInput } : { ...idleInput };
        if (entity.botInput) for (const name of inputShape.pressNames) entity.botInput[name] = false;
      }
    } else {
      // Someone else's, run ahead: their last known input carries on, without its presses.
      entity.inputValue = inputShape.fromSlots(entity.inputSlots, 0, entity.inputValue);
      input = entity.inputValue;
      for (const name of inputShape.pressNames) input[name] = false;
      return input;
    }
    const slots = inputShape.toSlots(input, scratchOf(inputShape));
    for (let index = 0; index < slots.length; index += 1) {
      if (slots[index] === entity.inputSlots[index]) continue;
      entity.inputSlots[index] = slots[index];
      // Where everyone runs the world ahead, a changed input is news to them even when nothing has moved yet, and
      // it's said at once: a start, a stop or a grab bounds how long anyone is drawn on an old word.
      if (definition.isInputShared && entity.mode === "authority") {
        entity.hasInputNews = true;
        hasUrgentNews = true;
      }
    }
    return input;
  }

  /** One fixed step of what this place simulates: all of it, or only the things named. */
  /** The room's own fields as this place has them now, made again only when they changed. */
  function roomFieldsNow() {
    const roomEntity = definition.roomEntityId ? entitiesById.get(definition.roomEntityId) : null;
    if (!roomEntity) return null;
    let isChanged = !roomEntity.roomFieldsSlots;
    if (!isChanged) for (let index = 0; index < roomEntity.slots.length; index += 1) if (roomEntity.slots[index] !== roomEntity.roomFieldsSlots[index]) isChanged = true;
    if (isChanged) {
      roomEntity.roomFieldsSlots = Int32Array.from(roomEntity.slots);
      roomEntity.roomFieldsValue = Object.freeze(roomEntity.shape.fromSlots(roomEntity.slots));
    }
    return roomEntity.roomFieldsValue;
  }
  // What one step works with, kept and cleared rather than made again every step.
  const stepInputs = new Map();
  const stepped = [];
  const stepTold = [];
  const steppedIds = [];
  let fitCheckLeftCount = FIT_CHECKED_TICK_COUNT;
  function stepLocal(tickIndex, isReplay, entityIds) {
    const inputs = stepInputs;
    inputs.clear();
    stepped.length = 0;
    for (const entity of entityIds ? entityIds.map((entityId) => entitiesById.get(entityId)) : entitiesById.values()) {
      if (!entity || !isSimulated(entity) || !entity.isInAdaptor || entity.id === definition.roomEntityId) continue;
      stepped.push(entity);
      const input = inputFor(entity, tickIndex);
      if (input) inputs.set(entity.id, input);
      entity.steppedInput = input;
      entity.previousSlots.set(entity.slots);
    }
    if (!stepped.length) return;
    if (fitCheckLeftCount > 0 && !isReplay) fitCheckLeftCount -= 1;
    const told = stepTold;
    told.length = 0;
    steppedIds.length = 0;
    if (definition.isIndependent) for (const entity of stepped) steppedIds.push(entity.id);
    adaptor.step({
      tickIndex,
      tickDurationSec,
      isReplay,
      isInCharge: place.isServer || (isRoomTable && isRoomAuthority()),
      isInChargeOf: (entityId) => entitiesById.get(entityId)?.mode === "authority",
      // On a game server, the room's own state: one copy of the server runs many rooms, and a step may need to know whose it is.
      roomState: place.isServer ? place.roomState() : null,
      // The room's own fields (a characters kind's roomFields), as the game server set them: read only.
      roomFields: roomFieldsNow(),
      entityIds: definition.isIndependent ? steppedIds : null,
      inputOf: (entityId) => inputs.get(entityId) ?? null,
      // What happened in this step (a shot, a hit, a jump), said where it's run for the first time: never on a replay.
      emit(eventName, payload = null, emitOptions = undefined) {
        if (typeof eventName !== "string" || !EMITTED_NAME_PATTERN.test(eventName) || (eventNames && !eventNames.includes(eventName))) refuse("unknown_event", `A step emitted ${JSON.stringify(eventName)}, which isn't one of the kind's eventNames.`, "eventName", eventNames ? `Use one of: ${eventNames.join(", ")}; or add it to the kind's eventNames, in the game and on its game server.` : "Give the kind eventNames: the closed list of what its steps emit, lowercase words joined by underscores.");
        if (isReplay) return;
        const entityId = emitOptions?.entityId ?? null;
        const playerId = entityId === null ? null : (entitiesById.get(entityId)?.controllerPlayerId ?? null);
        told.push({ kindName: definition.name, entityId, eventName, payload, tickIndex, playerId, viewTickNumber: playerId !== null && place.isServer ? runtime.viewTickNumber(playerId) : null, isReplay: false });
      },
    });
    for (const entity of stepped) takeState(entity, tickIndex);
    for (const emitted of told) {
      if (place.isServer) {
        keptEmitted.push(emitted);
        if (keptEmitted.length > MAXIMUM_KEPT_EMITTED_COUNT) keptEmitted.shift();
      }
      // A listener stopping (or another starting) while it's told is safe: a Set's walk skips the removed.
      for (const listener of emittedListeners) listener(emitted);
      if (place.hasHandlers("emitted")) place.tell("emitted", emitted);
    }
  }

  // ---- Views: what each one this place speaks to is known to have ----

  function growKindView(kindView, neededCount) {
    if (neededCount <= kindView.capacityCount) return;
    const capacityCount = Math.max(neededCount, kindView.capacityCount * 2, 16);
    const grown = (held, Maker, fillNumber) => {
      const made = new Maker(capacityCount);
      if (fillNumber) made.fill(fillNumber);
      made.set(held);
      return made;
    };
    kindView.knownCodes = grown(kindView.knownCodes, Uint8Array, 0);
    kindView.owedFlags = grown(kindView.owedFlags, Uint8Array, 0);
    kindView.acknowledgedVersionNumbers = grown(kindView.acknowledgedVersionNumbers, Float64Array, 0);
    kindView.acknowledgedTickIndexes = grown(kindView.acknowledgedTickIndexes, Int32Array, NO_BASELINE_TICK_INDEX);
    kindView.sentCounts = grown(kindView.sentCounts, Float64Array, 0);
    kindView.acknowledgedSentCounts = grown(kindView.acknowledgedSentCounts, Float64Array, 0);
    kindView.priorityNumbers = grown(kindView.priorityNumbers, Float32Array, 0);
    kindView.capacityCount = capacityCount;
  }

  /** Starts a view over: nothing is known of what it has but the declared things as they were declared. */
  function resetKindView(kindView) {
    const table = tableOf(myTableKey);
    growKindView(kindView, table.entities.length);
    kindView.owedCount = 0;
    for (let slotIndex = 0; slotIndex < kindView.capacityCount; slotIndex += 1) {
      const entity = table.entities[slotIndex];
      const isDeclared = Boolean(entity?.declaredSlots);
      kindView.knownCodes[slotIndex] = isDeclared ? KNOWN_CODE : KNOWN_NOT_CODE;
      kindView.acknowledgedVersionNumbers[slotIndex] = 0;
      kindView.acknowledgedTickIndexes[slotIndex] = isDeclared ? DECLARED_BASELINE_TICK_INDEX : NO_BASELINE_TICK_INDEX;
      kindView.sentCounts[slotIndex] = 0;
      kindView.acknowledgedSentCounts[slotIndex] = 0;
      kindView.priorityNumbers[slotIndex] = 0;
      // Owed: what this view must hear before it has the room as it is.
      const isOwed = entity && (entity.isRemoved ? isDeclared : !isDeclared || entity.version !== 0);
      kindView.owedFlags[slotIndex] = isOwed ? 1 : 0;
      if (isOwed) kindView.owedCount += 1;
    }
  }

  /** How urgent a thing is for a viewer: 0 hides it from them. */
  function priorityNumberOf(entity, viewerPlayerId) {
    let priorityNumber = viewerPlayerId !== null && entity.controllerPlayerId === viewerPlayerId ? 8 : 1;
    if (place.hasHandlers("entityPriority")) {
      const answered = place.ask("entityPriority", priorityNumber, { kindName: definition.name, entityId: entity.id, viewerPlayerId, roomState: place.roomState() });
      priorityNumber = typeof answered === "number" && Number.isFinite(answered) ? Math.max(answered, 0) : priorityNumber;
    }
    return priorityNumber;
  }

  /** The other side got a record: what it carried is now what they're known to have. */
  function acknowledgeRecord(kindView, slotIndex, versionNumber, sentCount, spawnNumber, recordCode, tickIndex) {
    const entity = tableOf(myTableKey).entities[slotIndex];
    if (!entity || entity.spawnNumber !== spawnNumber || slotIndex >= kindView.capacityCount) return;
    clearOwed(kindView, slotIndex);
    if (recordCode === RECORD_REMOVED_CODE) {
      if (sentCount >= kindView.acknowledgedSentCounts[slotIndex]) {
        kindView.knownCodes[slotIndex] = KNOWN_NOT_CODE;
        kindView.acknowledgedTickIndexes[slotIndex] = NO_BASELINE_TICK_INDEX;
        kindView.acknowledgedSentCounts[slotIndex] = sentCount;
      }
      return;
    }
    if (sentCount < kindView.acknowledgedSentCounts[slotIndex]) return;
    kindView.knownCodes[slotIndex] = KNOWN_CODE;
    kindView.acknowledgedVersionNumbers[slotIndex] = versionNumber;
    kindView.acknowledgedTickIndexes[slotIndex] = tickIndex;
    kindView.acknowledgedSentCounts[slotIndex] = sentCount;
  }

  /**
   * Writes this place's own things for one view: those the view doesn't have as they are now, the most urgent
   * first when they don't all fit budgetBitCount. Each record written is noted in sentRecords (SENT_RECORD_NUMBER_COUNT
   * numbers each) for the acknowledgement to come; a view over a lane that never loses anything (isReliable) counts
   * each as got at once. Answers how many records it wrote.
   */
  function writeRecords(kindView, viewerPlayerId, isReliable, writer, tickIndex, budgetBitCount, sentRecords) {
    const table = tableOf(myTableKey);
    growKindView(kindView, table.entities.length);
    const chosen = [];
    let neededBitCount = 0;
    for (let slotIndex = 0; slotIndex < table.entities.length; slotIndex += 1) {
      const entity = table.entities[slotIndex];
      if (!entity) continue;
      const knownCode = kindView.knownCodes[slotIndex];
      let recordCode;
      if (entity.isRemoved) {
        if (knownCode === KNOWN_NOT_CODE) continue;
        recordCode = RECORD_REMOVED_CODE;
        kindView.priorityNumbers[slotIndex] += 4;
      } else {
        const priorityNumber = priorityNumberOf(entity, viewerPlayerId);
        if (priorityNumber <= 0) {
          if (knownCode === KNOWN_NOT_CODE) {
            clearOwed(kindView, slotIndex);
            continue;
          }
          recordCode = RECORD_REMOVED_CODE;
          kindView.priorityNumbers[slotIndex] += 4;
        } else {
          if (knownCode === KNOWN_CODE && kindView.acknowledgedVersionNumbers[slotIndex] === versionFor(entity, viewerPlayerId)) continue;
          recordCode = knownCode === KNOWN_CODE ? RECORD_CHANGES_CODE : RECORD_IDENTITY_CODE;
          kindView.priorityNumbers[slotIndex] += priorityNumber;
        }
      }
      const sizeBitCount = recordCode === RECORD_REMOVED_CODE ? 12 : entity.shape.wholeBitCount + 24 + (recordCode === RECORD_IDENTITY_CODE ? (entity.id.length + (entity.controllerPlayerId?.length ?? 0) + (entity.declaredSlots ? 0 : (entity.entityDataText?.length ?? 0) * 3)) * 8 + 24 : 0) + (entity.inputSlots && definition.isInputShared ? inputShape.wholeBitCount + 1 : 0);
      neededBitCount += sizeBitCount;
      chosen.push({ slotIndex, entity, recordCode, sizeBitCount });
    }
    if (!chosen.length) return 0;
    let records = chosen;
    // Whether this says everything this view lacks: then anything it doesn't mention is, at this step, as the view has it.
    writer.flag(neededBitCount <= budgetBitCount);
    if (neededBitCount > budgetBitCount) {
      // It doesn't all fit: the most urgent go now, the rest wait and grow more urgent.
      chosen.sort((first, second) => kindView.priorityNumbers[second.slotIndex] - kindView.priorityNumbers[first.slotIndex]);
      records = [];
      let takenBitCount = 0;
      for (const record of chosen) {
        if (records.length && takenBitCount + record.sizeBitCount > budgetBitCount) continue;
        records.push(record);
        takenBitCount += record.sizeBitCount;
      }
      records.sort((first, second) => first.slotIndex - second.slotIndex);
    }
    writer.smallCount(records.length);
    let previousSlotIndex = -1;
    for (const { slotIndex, entity, recordCode: wantedCode } of records) {
      let recordCode = wantedCode;
      let baseSlots = null;
      let baseFirstIndex = 0;
      let baseTickIndex = NO_BASELINE_TICK_INDEX;
      if (recordCode === RECORD_CHANGES_CODE) {
        baseTickIndex = kindView.acknowledgedTickIndexes[slotIndex];
        const sentSinceCount = kindView.sentCounts[slotIndex] - kindView.acknowledgedSentCounts[slotIndex];
        if (baseTickIndex === DECLARED_BASELINE_TICK_INDEX && entity.declaredSlots) baseSlots = entity.declaredSlots;
        else if (baseTickIndex >= 0 && tickIndex - baseTickIndex < 4096 && sentSinceCount <= MAXIMUM_SENT_SINCE_ACKNOWLEDGED_COUNT) {
          const orderIndex = entity.local.orderIndexAtOrBefore(baseTickIndex);
          if (orderIndex >= 0) {
            baseSlots = entity.local.slots;
            baseFirstIndex = entity.local.firstIndexOf(orderIndex);
          }
        }
        if (!baseSlots) recordCode = RECORD_WHOLE_CODE;
      }
      writer.smallCount(slotIndex - previousSlotIndex - 1);
      previousSlotIndex = slotIndex;
      writer.bits(recordCode, 2);
      kindView.sentCounts[slotIndex] += 1;
      kindView.priorityNumbers[slotIndex] = 0;
      if (recordCode !== RECORD_REMOVED_CODE) {
        if (kindBitCount) writer.bits(entity.entityKind.index, kindBitCount);
        if (recordCode === RECORD_IDENTITY_CODE) {
          writer.text(entity.id);
          writer.flag(entity.controllerPlayerId !== null);
          if (entity.controllerPlayerId !== null) writer.text(entity.controllerPlayerId);
          // What it's made of goes with it, once; a declared thing's is in every game already.
          const hasEntityData = entity.entityDataText !== null && !entity.declaredSlots;
          writer.flag(hasEntityData);
          if (hasEntityData) writer.text(entity.entityDataText);
          kindView.knownCodes[slotIndex] = KNOWN_SENT_CODE;
        }
        writer.flag(entity.isResting);
        writer.bits(entity.resetCount, 2);
        const isOwnerView = isOwnerViewOf(entity, viewerPlayerId);
        // A kind with fields only a thing's own player gets says which this record is, so it's read right even by a side that can't place it.
        if (entity.shape.hasOwnFields) writer.flag(isOwnerView);
        if (recordCode === RECORD_CHANGES_CODE) {
          writer.smallCount(baseTickIndex === DECLARED_BASELINE_TICK_INDEX ? 0 : tickIndex - baseTickIndex + 1);
          entity.shape.writeChanges(writer, entity.slots, 0, baseSlots, baseFirstIndex, isOwnerView);
        } else entity.shape.writeWhole(writer, entity.slots, 0, isOwnerView);
        if (entity.entityKind.hasInput && definition.isInputShared) inputShape.writeWhole(writer, entity.inputSlots, 0);
      }
      const sentVersionNumber = versionFor(entity, viewerPlayerId);
      if (isReliable) acknowledgeRecord(kindView, slotIndex, sentVersionNumber, kindView.sentCounts[slotIndex], entity.spawnNumber, recordCode, tickIndex);
      else sentRecords.push(slotIndex, sentVersionNumber, kindView.sentCounts[slotIndex], entity.spawnNumber, recordCode);
    }
    return records.length;
  }

  /** Whether a viewer is a thing's own player, who's sent every field: anyone else is sent only those everyone gets. */
  const isOwnerViewOf = (entity, viewerPlayerId) => viewerPlayerId !== null && entity.controllerPlayerId === viewerPlayerId;
  /** The version a viewer has to be told of: every change for the thing's own player, the changes everyone gets for anyone else. */
  const versionFor = (entity, viewerPlayerId) => (entity.shape.hasOwnFields && !isOwnerViewOf(entity, viewerPlayerId) ? entity.publicVersion : entity.version);

  /** Frees the slots of removed things that every view has heard of. A declared thing's mark stays: late joiners must hear too. */
  function sweepRemoved(tickIndex) {
    lastSweptTickIndex = tickIndex;
    const table = tableOf(myTableKey);
    for (let slotIndex = 0; slotIndex < table.entities.length; slotIndex += 1) {
      const entity = table.entities[slotIndex];
      if (!entity?.isRemoved || entity.declaredSlots) continue;
      let isKnownSomewhere = false;
      for (const kindView of kindViews) if (slotIndex < kindView.capacityCount && kindView.knownCodes[slotIndex] !== KNOWN_NOT_CODE) isKnownSomewhere = true;
      // A view that hasn't heard for five seconds is one whose player is gone or stalled: it starts over when they're back.
      if (isKnownSomewhere && tickIndex - entity.removedTickIndex < place.ticksPerSec * 5) continue;
      if (isKnownSomewhere) for (const kindView of kindViews) if (slotIndex < kindView.capacityCount && kindView.knownCodes[slotIndex] !== KNOWN_NOT_CODE) kindView.isBroken = true;
      table.entities[slotIndex] = null;
    }
  }

  // ---- Following: what arrives from whoever is the word ----

  /** The table a sender's snapshot of this kind speaks for, or null when they aren't the word on anything here. */
  function tableKeyFor(senderPlayerId) {
    if (place.isServer) return null;
    if (place.authorityKind === "server") return senderPlayerId === null ? "room" : null;
    if (senderPlayerId === null || senderPlayerId === place.myPlayerId) return null;
    if (definition.relayAuthorityKind === "host") return senderPlayerId === place.authorityPlayerId() ? "room" : null;
    return senderPlayerId;
  }

  /** Whether a sender may say a thing is theirs to be the word on. */
  function mayClaim(tableKey, controllerPlayerId) {
    if (tableKey === "room") return true;
    return controllerPlayerId === tableKey || (controllerPlayerId === null && tableKey === place.authorityPlayerId());
  }

  function bindReceived(table, slotIndex, entityId, entityKind, controllerPlayerId, entityData) {
    if (!mayClaim(table.tableKey, controllerPlayerId)) return null;
    const displaced = table.entities[slotIndex];
    let entity = entitiesById.get(entityId) ?? null;
    if (displaced && displaced !== entity) forgetReceived(displaced);
    if (entity && (entity.entityKind !== entityKind || (entity.mode === "authority" && isAuthorityOf({ ...entity, tableKey: table.tableKey, controllerPlayerId })))) return null;
    if (entity && entity.tableKey === table.tableKey && entity.slotIndex !== slotIndex && table.entities[entity.slotIndex] === entity) {
      // The same id in another slot of the same sender: it removed one thing and added another under that id. The old
      // one goes, with what it was made of, and the new one starts from what's said of it.
      forgetReceived(entity);
      entity = null;
    }
    if (entity) {
      orphans.delete(entity);
      // The same thing, now said by someone else (a new host): it carries on from where it's drawn.
      const earlier = tables.get(entity.tableKey);
      if (earlier && earlier.entities[entity.slotIndex] === entity && (earlier !== table || entity.slotIndex !== slotIndex)) earlier.entities[entity.slotIndex] = null;
      if (entity.tableKey !== table.tableKey) entity.received?.clear();
      entity.tableKey = table.tableKey;
      entity.slotIndex = slotIndex;
      entity.controllerPlayerId = controllerPlayerId;
      table.entities[slotIndex] = entity;
      applyMode(entity);
      return entity;
    }
    if (entitiesById.size >= MAXIMUM_ENTITY_COUNT) return null;
    entity = newEntity(entityId, entityKind, controllerPlayerId, table.tableKey, slotIndex, entityData);
    entity.received = createStateRing(entity.shape.slotCount, RECEIVED_RING_ENTRY_COUNT);
    entity.isFresh = true;
    table.entities[slotIndex] = entity;
    entitiesById.set(entityId, entity);
    return entity;
  }

  /**
   * Reads a snapshot's records of this kind, said by the table's authority at tickIndex. Answers false when the
   * bits aren't whole or aren't this kind's: the rest of the frame can't be trusted then.
   */
  function readRecords(tableKey, reader, tickIndex) {
    const table = tableOf(tableKey);
    table.isLastComplete = reader.flag();
    const recordCount = reader.smallCount();
    if (recordCount > MAXIMUM_ENTITY_COUNT) return false;
    let slotIndex = -1;
    const added = [];
    for (let recordIndex = 0; recordIndex < recordCount; recordIndex += 1) {
      slotIndex += reader.smallCount() + 1;
      const recordCode = reader.bits(2);
      if (!reader.isWhole || slotIndex >= MAXIMUM_ENTITY_COUNT) return false;
      if (recordCode === RECORD_REMOVED_CODE) {
        const removed = table.entities[slotIndex];
        if (removed && removed.mode !== "authority") forgetReceived(removed);
        continue;
      }
      const entityKind = kindsByIndex[kindBitCount ? reader.bits(kindBitCount) : 0];
      if (!entityKind) return false;
      let entity = table.entities[slotIndex] ?? null;
      if (recordCode === RECORD_IDENTITY_CODE) {
        const entityId = reader.text(64);
        const controllerPlayerId = reader.flag() ? reader.text(64) : null;
        let entityData = null;
        if (reader.flag()) {
          const entityDataText = reader.text(MAXIMUM_ENTITY_DATA_SIZE_BYTES);
          try {
            entityData = JSON.parse(entityDataText);
          } catch {
            return false;
          }
        }
        if (!reader.isWhole) return false;
        entity = SHARED_ID_PATTERN.test(entityId) ? bindReceived(table, slotIndex, entityId, entityKind, controllerPlayerId, entityData) : null;
      }
      const isResting = reader.flag();
      const resetCount = reader.bits(2);
      const isOwnerView = entityKind.shape.hasOwnFields ? reader.flag() : true;
      const scratch = scratchOf(entityKind.shape);
      let isRead = true;
      if (recordCode === RECORD_CHANGES_CODE) {
        const baseOffsetNumber = reader.smallCount();
        let baseSlots = null;
        let baseFirstIndex = 0;
        if (entity && entity.entityKind === entityKind && entity.mode !== "authority" && entity.received) {
          if (baseOffsetNumber === 0) baseSlots = entity.declaredSlots;
          else {
            const firstIndex = entity.received.firstIndexAt(tickIndex - baseOffsetNumber + 1);
            if (firstIndex >= 0) {
              baseSlots = entity.received.slots;
              baseFirstIndex = firstIndex;
            }
          }
        }
        isRead = entityKind.shape.readChanges(reader, scratch, 0, baseSlots, baseFirstIndex, isOwnerView);
      } else entityKind.shape.readWhole(reader, scratch, 0, isOwnerView);
      const inputScratch = entityKind.hasInput && definition.isInputShared ? scratchOf(inputShape) : null;
      if (inputScratch) inputShape.readWhole(reader, inputScratch, 0);
      if (!reader.isWhole) return false;
      if (!entity || entity.entityKind !== entityKind || !isRead) {
        // A record this side can't place: it asks whoever sent it to start over.
        if (!entity || entity.mode !== "authority") needsResync = true;
        continue;
      }
      if (entity.mode === "authority") continue;
      if (entity.resetCount !== resetCount) {
        // A teleport: nothing is blended or eased across it. (What arrived before it stays: later changes may be said against it.)
        entity.correction = {};
        entity.hasTeleported = true;
      }
      entity.received.push(tickIndex, scratch, 0, flagsNumberOf(isResting, resetCount));
      entity.receivedTickIndex = tickIndex;
      entity.resetCount = resetCount;
      entity.isConfirmed = true;
      if (inputScratch && entity.controllerPlayerId !== place.myPlayerId) {
        // Someone else's input changed: what this game ran ahead with the old one since that step is wrong.
        for (let index = 0; index < inputScratch.length; index += 1) if (inputScratch[index] !== entity.inputSlots[index]) entity.hasInputNews = true;
        entity.inputSlots.set(inputScratch);
      }
      if (entity.isFresh || entity.mode === "interpolated") {
        entity.slots.set(scratch);
        entity.isResting = isResting;
      }
      if (entity.isFresh) {
        entity.isFresh = false;
        applyMode(entity);
        added.push(entity.id);
      }
    }
    for (const entityId of added) telling("added", entityId);
    return reader.isWhole;
  }

  /**
   * After a snapshot's records: the things this place runs ahead are checked against the word for that step. The
   * same, and nothing happens; different, and they go back to the step with the word and run the steps since
   * again. Answers the step whoever is in charge was at when this place turned out to be behind it, else null.
   */
  function reconcile(tableKey, tickIndex, isComplete, wordAheadTickNumber = null) {
    const table = tables.get(tableKey);
    if (!table) return null;
    // Where whoever is in charge is right now against this place's clock, evened out over the snapshots: where the
    // others' things are drawn (above, isOthers). A jump in it is a new host or a room that started again.
    if (wordAheadTickNumber !== null) table.wordAheadTickNumber = table.wordAheadTickNumber === null || Math.abs(wordAheadTickNumber - table.wordAheadTickNumber) > place.ticksPerSec / 2 ? wordAheadTickNumber : table.wordAheadTickNumber + (wordAheadTickNumber - table.wordAheadTickNumber) * 0.2;
    const fresh = [];
    for (const entity of table.entities) {
      if (!entity || entity.mode !== "predicted" || !entity.isInAdaptor) continue;
      if (entity.receivedTickIndex === tickIndex) {
        fresh.push(entity);
        continue;
      }
      // The snapshot said everything this place lacks and didn't mention this thing: at that step it was as the word
      // last had it (as it was declared, when the word never said). If this place ran it somewhere else, that's wrong too.
      if (!isComplete || table.isConfirming || currentTickIndex === null || tickIndex >= currentTickIndex) continue;
      const newestOrderIndex = entity.received.entryCount - 1;
      const wordSlots = newestOrderIndex >= 0 ? entity.received.slots : entity.declaredSlots;
      if (!wordSlots) continue;
      const wordFirstIndex = newestOrderIndex >= 0 ? entity.received.firstIndexOf(newestOrderIndex) : 0;
      const localOrderIndex = entity.local.orderIndexAtOrBefore(tickIndex);
      if (localOrderIndex < 0 || entity.shape.isSame(entity.local.slots, entity.local.firstIndexOf(localOrderIndex), wordSlots, wordFirstIndex, definition.toleranceStepCount)) continue;
      entity.received.push(tickIndex, wordSlots, wordFirstIndex, newestOrderIndex >= 0 ? entity.received.flagsNumberOf(newestOrderIndex) : 0);
      entity.receivedTickIndex = tickIndex;
      fresh.push(entity);
    }
    // Something this place was stepping is gone from the world: what it ran since the word's step counted on it.
    const isRunAgainOwed = Boolean(table.isRunAgainOwed) && !definition.isIndependent;
    table.isRunAgainOwed = false;
    if (!fresh.length && !isRunAgainOwed) return null;
    const receivedFirstIndexOf = (entity) => entity.received.firstIndexAt(tickIndex);
    const putAt = (entity, firstIndex, atTickIndex) => {
      const orderFlagsNumber = flagsNumberOf(entity.isResting, entity.resetCount);
      entity.slots.set(entity.received.slots.subarray(firstIndex, firstIndex + entity.shape.slotCount));
      entity.local.dropAfter(atTickIndex - 1);
      entity.local.push(atTickIndex, entity.slots, 0, orderFlagsNumber);
      adaptor.write(entity.id, entity.shape.fromSlots(entity.slots), { isResting: entity.isResting, isTeleport: Boolean(entity.hasTeleported) });
    };
    const noteResting = (entity) => {
      const orderIndex = entity.received.orderIndexAtOrBefore(tickIndex);
      entity.isResting = orderIndex >= 0 && (entity.received.flagsNumberOf(orderIndex) & 1) === 1;
    };
    if (currentTickIndex === null || tickIndex >= currentTickIndex) {
      // Nothing was run past this step here: the word is simply where things are.
      table.owedReplayTickIndex = null;
      for (const entity of fresh) {
        noteResting(entity);
        putAt(entity, receivedFirstIndexOf(entity), tickIndex);
        entity.previousSlots.set(entity.slots);
        entity.hasTeleported = false;
      }
      return tickIndex;
    }
    // Someone else's new input alone isn't a reason to go back: it moves their thing from now on, and only where the
    // word for a step is further off than the tolerance does this game run the steps since again. Going back on
    // every change in a crowded world runs it again many times a second, in every game.
    const wrong = fresh.filter((entity) => {
      const hasInputNews = Boolean(entity.hasInputNews);
      entity.hasInputNews = false;
      if (entity.hasTeleported || (hasInputNews && definition.isIndependent)) return true;
      const orderIndex = entity.local.orderIndexAtOrBefore(tickIndex);
      return orderIndex < 0 || !entity.shape.isSame(entity.local.slots, entity.local.firstIndexOf(orderIndex), entity.received.slots, receivedFirstIndexOf(entity), definition.toleranceStepCount);
    });
    if (!wrong.length && !isRunAgainOwed) {
      table.owedReplayTickIndex = null;
      return null;
    }
    // In a world, running again is held to its share of the work: past it (and with no teleport, which can't wait),
    // the correction is owed and runs at the next step with room for it, unless a newer word settles it first.
    if (!definition.isIndependent && !place.isServer && replayCreditTickNumber !== null && replayCreditTickNumber <= 0 && !wrong.some((entity) => entity.hasTeleported)) {
      table.owedReplayTickIndex = tickIndex;
      if (isRunAgainOwed) table.isRunAgainOwed = true;
      return null;
    }
    table.owedReplayTickIndex = null;
    const affected = definition.isIndependent ? wrong : [...entitiesById.values()].filter((entity) => entity.mode === "predicted" && entity.isInAdaptor);
    // What eases is what's drawn: this place's own things at its newest step, someone else's at the step the word is at now.
    const reconciledAtMs = place.nowMs();
    const drawnOf = (entity) => (upLeadOf(entity, reconciledAtMs, lastFractionNumber) > 0 && entity.local.entryCount ? localAt(entity, currentTickIndex - upLeadOf(entity, reconciledAtMs, lastFractionNumber)) : entity.shape.fromSlots(entity.slots));
    const before = new Map(affected.map((entity) => [entity, drawnOf(entity)]));
    const isTooFarBack = currentTickIndex - tickIndex > MAXIMUM_REPLAY_DURATION_SEC * place.ticksPerSec;
    if (isTooFarBack) {
      // Too far back to run again: everything is put, now, where it was at the word's step (the word's own where it
      // spoke, this place's history for the rest), so nothing run wrongly since is left standing.
      const freshNow = new Set(fresh);
      for (const entity of affected) {
        entity.correction = {};
        entity.hasTeleported = false;
        if (freshNow.has(entity)) {
          noteResting(entity);
          putAt(entity, receivedFirstIndexOf(entity), currentTickIndex);
          entity.previousSlots.set(entity.slots);
          continue;
        }
        const orderIndex = entity.local.orderIndexAtOrBefore(tickIndex);
        if (orderIndex < 0 || orderIndex === entity.local.entryCount - 1) continue;
        const firstIndex = entity.local.firstIndexOf(orderIndex);
        entity.slots.set(entity.local.slots.subarray(firstIndex, firstIndex + entity.shape.slotCount));
        entity.isResting = (entity.local.flagsNumberOf(orderIndex) & 1) === 1;
        entity.local.dropAfter(tickIndex);
        entity.local.push(currentTickIndex, entity.slots, 0, flagsNumberOf(entity.isResting, entity.resetCount));
        entity.previousSlots.set(entity.slots);
        adaptor.write(entity.id, entity.shape.fromSlots(entity.slots), { isResting: entity.isResting, isTeleport: true });
      }
      return null;
    }
    if (!definition.isIndependent && replayCreditTickNumber !== null) replayCreditTickNumber -= currentTickIndex - tickIndex;
    const freshSet = new Set(fresh);
    for (const entity of affected) {
      if (freshSet.has(entity)) {
        noteResting(entity);
        putAt(entity, receivedFirstIndexOf(entity), tickIndex);
        continue;
      }
      // Not in this snapshot: it goes back to where this place had it at that step, unless it hasn't changed since.
      const orderIndex = entity.local.orderIndexAtOrBefore(tickIndex);
      if (orderIndex < 0 || orderIndex === entity.local.entryCount - 1) continue;
      const firstIndex = entity.local.firstIndexOf(orderIndex);
      entity.slots.set(entity.local.slots.subarray(firstIndex, firstIndex + entity.shape.slotCount));
      entity.isResting = (entity.local.flagsNumberOf(orderIndex) & 1) === 1;
      entity.local.dropAfter(tickIndex);
      adaptor.write(entity.id, entity.shape.fromSlots(entity.slots), { isResting: entity.isResting, isTeleport: false });
    }
    const replayedIds = definition.isIndependent ? wrong.map((entity) => entity.id) : null;
    for (let replayTickIndex = tickIndex + 1; replayTickIndex <= currentTickIndex; replayTickIndex += 1) stepLocal(replayTickIndex, true, replayedIds);
    for (const entity of affected) {
      const orderIndex = entity.local.orderIndexAtOrBefore(currentTickIndex - 1);
      if (orderIndex >= 0) {
        const firstIndex = entity.local.firstIndexOf(orderIndex);
        entity.previousSlots.set(entity.local.slots.subarray(firstIndex, firstIndex + entity.shape.slotCount));
      } else entity.previousSlots.set(entity.slots);
      if (entity.hasTeleported) {
        entity.hasTeleported = false;
        entity.correction = {};
        entity.previousSlots.set(entity.slots);
        if (entity.controllerPlayerId === place.myPlayerId) place.tell("corrected", { kindName: definition.name, entityId: entity.id, difference: {}, isSnapped: true });
        continue;
      }
      const difference = entity.shape.difference(before.get(entity), drawnOf(entity));
      if (entity.shape.offsetSizeNumber(difference) <= MINIMUM_TOLD_CORRECTION_NUMBER) continue;
      entity.correction = entity.shape.addOffsets(entity.correction, difference);
      if (entity.controllerPlayerId === place.myPlayerId) place.tell("corrected", { kindName: definition.name, entityId: entity.id, difference, isSnapped: false });
    }
    return null;
  }

  /** A sender starts over: what this place holds from them waits to be said again. */
  function beginConfirming(tableKey) {
    const table = tableOf(tableKey);
    table.isConfirming = true;

    for (const entity of table.entities) {
      if (!entity || entity.mode === "authority") continue;
      entity.isConfirmed = false;
      entity.received.clear();
    }
  }

  /**
   * The sender has said everything again, as of its step tickIndex: what wasn't said is gone, and a declared thing
   * not said was, at that step, as it was declared. (Call before reconcile: a thing this place runs ahead is then
   * checked against that like any other word.)
   */
  function endConfirming(tableKey, tickIndex) {
    const table = tables.get(tableKey);
    if (!table?.isConfirming) return;
    table.isConfirming = false;
    // The new host has said everything it's the word on: what the old host had that it didn't say is gone.
    if (!isRoomTable && tableKey === place.authorityPlayerId()) {
      for (const orphan of orphans) forgetReceived(orphan);
      orphans.clear();
    }
    for (const entity of [...table.entities]) {
      if (!entity || entity.isConfirmed || entity.mode === "authority") continue;
      entity.isConfirmed = true;
      if (!entity.declaredSlots) {
        forgetReceived(entity);
        continue;
      }
      entity.received.push(tickIndex, entity.declaredSlots, 0, 0);
      entity.receivedTickIndex = tickIndex;
      if (entity.mode === "interpolated") {
        entity.slots.set(entity.declaredSlots);
        entity.isResting = false;
      }
    }
  }

  /** Notes that a snapshot from a table's authority arrived, for the moment its things are drawn at. */
  function noteArrival(tableKey, tickIndex, nowMs) {
    const table = tableOf(tableKey);
    table.clock.noteArrival(tickIndex, nowMs);
    table.lastSnapshotTickIndex = tickIndex;
  }

  // ---- Inputs on their way to whoever is in charge ----

  /** Whether this place sends inputs of this kind: it moves something someone else is the word on. */
  function sendsInputs() {
    if (!inputShape || place.isServer || place.isSpectator || isRoomAuthority() || !isRoomTable) return false;
    for (const entity of entitiesById.values()) if (entity.controllerPlayerId === place.myPlayerId && entity.mode !== "authority") return true;
    return false;
  }

  /** Writes this player's inputs up to tickIndex: every step whoever is in charge hasn't said it got, so one lost on the way is in the next. */
  function writeInputs(writer, tickIndex) {
    const ring = ownInput.ring;
    let firstTickIndex = Math.max(ownInput.acknowledgedTickIndex + 1, tickIndex - MAXIMUM_INPUT_COUNT_PER_FRAME + 1);
    while (firstTickIndex <= tickIndex && ring.firstIndexAt(firstTickIndex) < 0) firstTickIndex += 1;
    const inputCount = Math.max(tickIndex - firstTickIndex + 1, 0);
    writer.bits(inputCount, 5);
    let previousFirstIndex = -1;
    for (let inputTickIndex = firstTickIndex; inputTickIndex <= tickIndex; inputTickIndex += 1) {
      const firstIndex = ring.firstIndexAt(inputTickIndex);
      const sourceSlots = firstIndex >= 0 ? ring.slots : idleInputSlots;
      const sourceFirstIndex = Math.max(firstIndex, 0);
      if (previousFirstIndex === -1) inputShape.writeWhole(writer, sourceSlots, sourceFirstIndex);
      else {
        let isSame = true;
        for (let offsetIndex = 0; offsetIndex < inputShape.slotCount; offsetIndex += 1) if (sourceSlots[sourceFirstIndex + offsetIndex] !== ring.slots[previousFirstIndex + offsetIndex]) isSame = false;
        writer.flag(isSame);
        if (!isSame) inputShape.writeChanges(writer, sourceSlots, sourceFirstIndex, ring.slots, previousFirstIndex);
      }
      previousFirstIndex = firstIndex >= 0 ? firstIndex : previousFirstIndex;
    }
    ownInput.hasUnsent = false;
  }

  /**
   * Reads a player's inputs up to their step senderTickIndex, keeping each new one for its step. viewDelayTickNumber
   * is how far behind their newest input's step they were drawing everyone else. Answers false when the bits aren't whole.
   */
  function readInputs(playerId, reader, senderTickIndex, viewDelayTickNumber) {
    const inputCount = reader.bits(5);
    const buffer = bufferOf(playerId);
    const scratch = scratchOf(inputShape);
    const previous = new Int32Array(inputShape.slotCount);
    const steppedTickIndex = currentTickIndex ?? -1;
    for (let inputIndex = 0; inputIndex < inputCount; inputIndex += 1) {
      const inputTickIndex = senderTickIndex - inputCount + 1 + inputIndex;
      if (inputIndex === 0) inputShape.readWhole(reader, scratch, 0);
      else if (reader.flag()) scratch.set(previous);
      else inputShape.readChanges(reader, scratch, 0, previous, 0);
      if (!reader.isWhole) return false;
      previous.set(scratch);
      if (inputTickIndex <= buffer.newestTickIndex || inputTickIndex > steppedTickIndex + MAXIMUM_INPUT_LEAD_DURATION_SEC * place.ticksPerSec) continue;
      buffer.newestTickIndex = inputTickIndex;
      if (inputTickIndex <= steppedTickIndex) {
        // Too late for its step: what it holds carries on from now, and a press in it still counts, at the next step.
        const late = inputShape.fromSlots(scratch);
        for (const name of inputShape.pressNames) {
          if (!late[name] || buffer.carriedPressNames.includes(name)) continue;
          buffer.carriedPressNames.push(name);
          buffer.carriedViewTickNumber ??= { viewTickNumber: inputTickIndex - viewDelayTickNumber, inputTickIndex };
        }
        buffer.heldSlots.set(scratch);
        buffer.heldInputTickIndex = inputTickIndex;
        buffer.heldTickCount = 0;
        buffer.isStopped = false;
        continue;
      }
      buffer.ring.push(inputTickIndex, scratch, 0);
      buffer.viewTickNumbers[inputTickIndex % INPUT_BUFFER_TICK_COUNT] = inputTickIndex - viewDelayTickNumber;
    }
    return true;
  }

  // ---- Drawing ----

  /** Where a thing this place only follows is at a step with a fraction: blended between what arrived around it. */
  function receivedAt(entity, table, drawnTickNumber) {
    const ring = entity.received;
    if (!ring || !ring.entryCount) return entity.shape.fromSlots(entity.slots);
    const shape = entity.shape;
    const laterOrderIndex = ring.orderIndexAtOrBefore(Math.floor(drawnTickNumber)) + 1;
    if (laterOrderIndex === 0) return shape.fromSlots(ring.slots, ring.firstIndexOf(0));
    const earlierOrderIndex = laterOrderIndex - 1;
    const earlier = shape.fromSlots(ring.slots, ring.firstIndexOf(earlierOrderIndex));
    const earlierTickIndex = ring.tickIndexOf(earlierOrderIndex);
    const intervalTickCount = table.clock.intervalTickCount();
    const isEarlierResting = (ring.flagsNumberOf(earlierOrderIndex) & 1) === 1;
    if (laterOrderIndex >= ring.entryCount) {
      // Past the newest. When its sender has said something since without it, it simply hasn't changed: it stays.
      if (table.lastSnapshotTickIndex !== null && table.lastSnapshotTickIndex > earlierTickIndex) return earlier;
      // Otherwise the next snapshot is late: a short guess along the last two. If still nothing comes, it eases back to
      // the last word, which a long silence most likely means still holds.
      const maximumPastTickNumber = (place.settings.get("maximumExtrapolationMs") / 1000) * place.ticksPerSec;
      const pastTickNumber = drawnTickNumber - earlierTickIndex;
      if (isEarlierResting || earlierOrderIndex === 0 || pastTickNumber <= 0 || maximumPastTickNumber <= 0 || pastTickNumber >= maximumPastTickNumber * 2) return earlier;
      const beforeTickIndex = ring.tickIndexOf(earlierOrderIndex - 1);
      if (earlierTickIndex - beforeTickIndex > intervalTickCount * BLENDED_GAP_INTERVAL_COUNT || (ring.flagsNumberOf(earlierOrderIndex - 1) & 1) === 1 || ring.flagsNumberOf(earlierOrderIndex - 1) >> 1 !== ring.flagsNumberOf(earlierOrderIndex) >> 1) return earlier;
      const guessed = shape.blend(shape.fromSlots(ring.slots, ring.firstIndexOf(earlierOrderIndex - 1)), earlier, 1 + Math.min(pastTickNumber, maximumPastTickNumber) / (earlierTickIndex - beforeTickIndex));
      return pastTickNumber <= maximumPastTickNumber ? guessed : shape.blend(guessed, earlier, pastTickNumber / maximumPastTickNumber - 1);
    }
    const laterTickIndex = ring.tickIndexOf(laterOrderIndex);
    // A teleport between the two: it stays where it was until the step it jumped at.
    if (ring.flagsNumberOf(laterOrderIndex) >> 1 !== ring.flagsNumberOf(earlierOrderIndex) >> 1) return earlier;
    // Two values far apart, or the earlier one at rest: it stayed where it was until just before the later one.
    const fromTickNumber = isEarlierResting || laterTickIndex - earlierTickIndex > intervalTickCount * BLENDED_GAP_INTERVAL_COUNT ? laterTickIndex - intervalTickCount : earlierTickIndex;
    if (drawnTickNumber <= fromTickNumber) return earlier;
    return shape.blend(earlier, shape.fromSlots(ring.slots, ring.firstIndexOf(laterOrderIndex)), (drawnTickNumber - fromTickNumber) / (laterTickIndex - fromTickNumber));
  }

  /**
   * How far behind this place's own step a thing is drawn: someone else's thing in a world run ahead, by how far this
   * place runs ahead of whoever is in charge; a thing the simulation says is drawn with one of those (what another
   * player carries), eased to the same; anything else, not at all.
   */
  function upLeadOf(entity, nowMs, fractionNumber) {
    if (!isOthers(entity)) return entity.drawnBehindTickNumber ?? 0;
    const wordAheadTickNumber = tables.get(entity.tableKey)?.wordAheadTickNumber ?? null;
    if (wordAheadTickNumber === null || currentTickIndex === null) return 0;
    // This place's own step, with its fraction, less the step whoever is in charge is at by this place's clock.
    return Math.max(currentTickIndex + fractionNumber - ((nowMs * place.ticksPerSec) / 1000 + wordAheadTickNumber), 0);
  }

  /** Where this place had a thing it steps at a step with a fraction, from its own history of it. */
  function localAt(entity, tickNumber) {
    const ring = entity.local;
    const flooredTickIndex = Math.floor(tickNumber);
    const earlierOrderIndex = Math.max(ring.orderIndexAtOrBefore(flooredTickIndex), 0);
    const laterOrderIndex = Math.max(ring.orderIndexAtOrBefore(flooredTickIndex + 1), 0);
    const earlier = entity.shape.fromSlots(ring.slots, ring.firstIndexOf(earlierOrderIndex));
    if (laterOrderIndex === earlierOrderIndex || ring.flagsNumberOf(laterOrderIndex) >> 1 !== ring.flagsNumberOf(earlierOrderIndex) >> 1) return earlier;
    return entity.shape.blend(earlier, entity.shape.fromSlots(ring.slots, ring.firstIndexOf(laterOrderIndex)), tickNumber - flooredTickIndex);
  }

  /** Sets a thing's state from outside a step: by the game's own code where this place is the word. */
  function setState(entity, changes, isTeleport) {
    const next = entity.shape.merged(entity.shape.fromSlots(entity.slots), changes);
    // What it was, in a scratch kept for the shape: a game server sets every moving thing every step, so nothing new is made for it.
    const before = beforeScratchOf(entity.shape);
    before.set(entity.slots);
    entity.shape.toSlots(next, entity.slots);
    entity.version += 1;
    if (!entity.shape.isPublicSame(before, 0, entity.slots, 0) || isTeleport) entity.publicVersion += 1;
    entity.isMirrorStale = true;
    if (isTeleport) {
      entity.resetCount = (entity.resetCount + 1) & 3;
      entity.previousSlots.set(entity.slots);
      entity.correction = {};
    }
    if (entity.isInAdaptor) {
      // The value set, on the shape's steps: the merged one filled again (it's this call's own), never a new one.
      adaptor.write(entity.id, entity.shape.fromSlots(entity.slots, 0, next), { isResting: false, isTeleport });
      entity.isResting = false;
      // Before this step's snapshot has gone (a game server's own tick), it's what this step ends as. After, it's so from the
      // next step on: what a snapshot already said must stay what its step was.
      entity.local.push((currentTickIndex ?? -1) + (isSnapshotOfTickSent ? 1 : 0), entity.slots, 0, flagsNumberOf(false, entity.resetCount));
    }
  }

  const entityOrRefuse = (entityId) => {
    const entity = entitiesById.get(entityId);
    if (!entity) refuse("unknown_id", `There's nothing with the id ${JSON.stringify(entityId)} here.`, "entityId", "Give an id from ids(): a player's own thing has the player's id.");
    return entity;
  };

  const runtime = {
    name: definition.name,
    definition,
    /** What two sides must agree on to read each other's snapshots and inputs of this kind. */
    hashText: `${definition.name}:${entityKinds.map((entityKind) => `${entityKind.name}=${entityKind.shape.hashNumber}${entityKind.hasInput ? "i" : ""}`).join(",")}:${inputShape ? inputShape.hashNumber : 0}:${definition.isInputShared ? 1 : 0}`,
    get needsResync() {
      return needsResync;
    },
    clearResync() {
      needsResync = false;
    },
    /** Whether something happened this step that's said at once instead of at the next snapshot's turn. Asking clears it. */
    takeUrgentNews() {
      const had = hasUrgentNews;
      hasUrgentNews = false;
      return had;
    },
    /** Starts: the declared things are there, and on a game server what the room kept comes back. */
    start(tickIndex) {
      currentTickIndex = tickIndex;
      addDeclared();
      restoreDurable();
      if (place.durable) mirrorDurable();
    },
    /** What the room carries on from, as it is at this moment (its durable copy is brought up to date when it's read, never on a clock). */
    durableNow() {
      mirrorDurable();
      return place.durable;
    },
    get currentTickIndex() {
      return currentTickIndex;
    },
    /** This place's steps are counted from somewhere else from now on: what was kept by step number starts again at tickIndex. */
    rebase(tickIndex) {
      currentTickIndex = tickIndex;
      for (const entity of entitiesById.values()) {
        if (!entity.isInAdaptor) continue;
        entity.local.clear();
        entity.local.push(tickIndex, entity.slots, 0, flagsNumberOf(entity.isResting, entity.resetCount));
      }
      if (ownInput) {
        ownInput.ring.clear();
        ownInput.acknowledgedTickIndex = -1;
        ownInput.changedTickIndex = -1;
      }
      inputBuffers.clear();
    },
    /** One fixed step here: this player's input is taken for it, and everything this place simulates moves. */
    localTick(tickIndex) {
      if (!definition.isIndependent && !place.isServer) {
        // A run again that waited for room goes now, from the word it was owed for, before this step is run.
        const capacityTickNumber = replayCreditCapacityTickNumber();
        replayCreditTickNumber = Math.min(capacityTickNumber, (replayCreditTickNumber ?? capacityTickNumber) + capacityTickNumber / (place.ticksPerSec / 2));
        for (const table of tables.values()) {
          if (table.owedReplayTickIndex === null || table.owedReplayTickIndex === undefined || replayCreditTickNumber <= 0) continue;
          const owedTickIndex = table.owedReplayTickIndex;
          table.owedReplayTickIndex = null;
          reconcile(table.tableKey, owedTickIndex, false);
        }
      }
      currentTickIndex = tickIndex;
      isSnapshotOfTickSent = !place.isServer;
      if (ownInput && !place.isServer && !place.isSpectator) {
        const slots = inputShape.toSlots(ownInput.current, scratchOf(inputShape));
        const firstIndex = ownInput.ring.entryCount ? ownInput.ring.firstIndexOf(ownInput.ring.entryCount - 1) : -1;
        let isChanged = firstIndex < 0;
        for (let offsetIndex = 0; !isChanged && offsetIndex < slots.length; offsetIndex += 1) if (slots[offsetIndex] !== ownInput.ring.slots[firstIndex + offsetIndex]) isChanged = true;
        if (isChanged) {
          ownInput.hasUnsent = true;
          ownInput.changedTickIndex = tickIndex;
        }
        ownInput.ring.push(tickIndex, slots, 0);
        for (const name of inputShape.pressNames) ownInput.current[name] = false;
        // What the player saw of everyone else when they last set their input (now, when they haven't since the last step): how far behind this step that was.
        const roomClock = place.authorityKind === "server" || definition.relayAuthorityKind === "host" ? clockFor("room") : null;
        const drawnTickNumber = ownInput.viewDrawnTickNumber ?? (definition.isIndependent && roomClock?.hasArrivals ? seenTickNumber(roomClock) : null);
        ownInput.viewDelayTickNumber = drawnTickNumber === null ? 0 : Math.max(tickIndex - drawnTickNumber, 0);
        ownInput.viewDrawnTickNumber = null;
      }
      stepLocal(tickIndex, false, null);
      if (tickIndex - lastSweptTickIndex >= place.ticksPerSec) sweepRemoved(tickIndex);
    },
    /** Every frame: corrections ease away. */
    frame(frameDurationSec, nowMs = place.nowMs(), fractionNumber = 0) {
      lastFractionNumber = fractionNumber;
      const smoothingSec = place.settings.get("correctionSmoothingSec");
      const keptFractionNumber = smoothingSec > 0 ? Math.exp(-frameDurationSec / smoothingSec) : 0;
      // In a world, what isn't this player's own (someone else's thing, a body anyone may push) eases more gently.
      const othersKeptFractionNumber = smoothingSec > 0 ? Math.exp(-frameDurationSec / (smoothingSec * OTHERS_SMOOTHING_FACTOR_NUMBER)) : 0;
      for (const entity of entitiesById.values()) if (entity.mode === "predicted" && !entity.shape.isOffsetZero(entity.correction)) entity.correction = entity.shape.scaleOffset(entity.correction, !definition.isIndependent && entity.controllerPlayerId !== place.myPlayerId ? othersKeptFractionNumber : keptFractionNumber);
      // What the simulation says is drawn with someone else's thing (a box another player carries) moves into that
      // thing's time, so it's drawn in their hands and not ahead of them; let go, it moves back out.
      if (definition.isIndependent || !adaptor?.drawnWith) return;
      const easedFractionNumber = 1 - Math.exp(-frameDurationSec / DRAWN_WITH_EASING_SEC);
      for (const entity of entitiesById.values()) {
        if (entity.mode !== "predicted" || !entity.isInAdaptor || isOthers(entity)) continue;
        const drawnWith = entity.isResting && !entity.drawnBehindTickNumber ? null : entitiesById.get(adaptor.drawnWith(entity.id) ?? "");
        const wantedTickNumber = drawnWith && isOthers(drawnWith) ? upLeadOf(drawnWith, nowMs, fractionNumber) : 0;
        const behindTickNumber = entity.drawnBehindTickNumber ?? 0;
        if (behindTickNumber === wantedTickNumber) continue;
        entity.drawnBehindTickNumber = Math.abs(wantedTickNumber - behindTickNumber) < 0.02 ? wantedTickNumber : behindTickNumber + (wantedTickNumber - behindTickNumber) * easedFractionNumber;
      }
    },

    // -- Speaking: this place's own things, to its views --
    /** Whether this place is the word on anything of this kind now, or has marks of removed things still to say. */
    hasOwn: () => (place.isServer || isRoomAuthority() || !isRoomTable) && (tables.get(myTableKey)?.entities.some((entity) => entity && (entity.isRemoved || entity.mode === "authority")) ?? false),
    createView() {
      const kindView = { capacityCount: 0, knownCodes: new Uint8Array(0), owedFlags: new Uint8Array(0), acknowledgedVersionNumbers: new Float64Array(0), acknowledgedTickIndexes: new Int32Array(0), sentCounts: new Float64Array(0), acknowledgedSentCounts: new Float64Array(0), priorityNumbers: new Float32Array(0), owedCount: 0, isBroken: false };
      resetKindView(kindView);
      kindViews.add(kindView);
      return kindView;
    },
    resetView: resetKindView,
    dropView(kindView) {
      kindViews.delete(kindView);
    },
    writeRecords,
    acknowledgeRecord,
    readInputs,
    /** A player whose inputs this place took is gone, or back after a drop: their waiting inputs are forgotten. */
    forgetInputs(playerId) {
      inputBuffers.delete(playerId);
    },

    // -- Following --
    tableKeyFor,
    readRecords,
    reconcile,
    beginConfirming,
    endConfirming,
    noteArrival,
    /** Whether the newest records read for a table said everything this place lacked. */
    wasComplete: (tableKey) => Boolean(tables.get(tableKey)?.isLastComplete),
    /** The moment a table's things are drawn at: its head step, and the step drawn now with its fraction. */
    clockOf: (tableKey) => tables.get(tableKey)?.clock ?? null,
    sendsInputs,
    writeInputs,
    /** Whether this player's input changed since it was last sent. */
    hasUnsentInput: () => Boolean(ownInput?.hasUnsent),
    /** Whether this player holds something (their input isn't the idle one), or whoever is in charge hasn't said they got the newest change: said again every so often, so it carries on there. */
    isInputHeld() {
      if (!ownInput || !ownInput.ring.entryCount) return false;
      const firstIndex = ownInput.ring.firstIndexOf(ownInput.ring.entryCount - 1);
      if (ownInput.acknowledgedTickIndex < ownInput.changedTickIndex) return true;
      let isIdle = true;
      for (let offsetIndex = 0; offsetIndex < inputShape.slotCount; offsetIndex += 1) if (ownInput.ring.slots[firstIndex + offsetIndex] !== idleInputSlots[offsetIndex]) isIdle = false;
      if (isIdle) return false;
      // Held, and still moving this player's own thing: it's said again so it carries on. Held and moving nothing (a view turned, standing still), it needn't be.
      for (const entity of entitiesById.values()) if (entity.controllerPlayerId === place.myPlayerId && entity.isInAdaptor && entity.changedTickIndex >= currentTickIndex - 2) return true;
      return false;
    },
    /** Whoever is in charge got this player's inputs up to a step: they needn't be sent again. */
    noteInputAcknowledged(tickIndex) {
      if (ownInput && tickIndex > ownInput.acknowledgedTickIndex) ownInput.acknowledgedTickIndex = tickIndex;
    },

    // -- Who's here --
    /**
     * The players, or who's in charge, changed: every thing takes the part this place now plays for it. A host that
     * just took over carries its things on from where it had them, and one that stopped being the host follows.
     */
    refreshModes() {
      if (place.isServer) return false;
      const roomTable = tables.get("room");
      let hasTakenOver = false;
      for (const entity of [...entitiesById.values()]) {
        const wasAuthority = entity.mode === "authority";
        if (!isRoomTable && entity.controllerPlayerId === null && place.authorityKind === "host" && isRoomAuthority() && entity.tableKey !== place.myPlayerId) {
          // The host's own things (bots) pass to the new host: this place, now.
          const earlier = tables.get(entity.tableKey);
          if (earlier && earlier.entities[entity.slotIndex] === entity) earlier.entities[entity.slotIndex] = null;
          const table = tableOf(myTableKey);
          let slotIndex = table.entities.findIndex((held) => held === null || held === undefined);
          if (slotIndex === -1) slotIndex = table.entities.length;
          table.entities[slotIndex] = entity;
          entity.tableKey = myTableKey;
          entity.slotIndex = slotIndex;
          entity.spawnNumber = nextSpawnNumber++;
          resetSlotInViews(slotIndex, false);
        }
        applyMode(entity);
        if (entity.mode === "authority" && !wasAuthority) {
          hasTakenOver = true;
          // Version 0 says "as it was declared": everything else is owed to whoever this place now speaks to.
          const isAsDeclared = Boolean(entity.declaredSlots) && entity.declaredSlots.every((stored, index) => stored === entity.slots[index]);
          entity.version = isAsDeclared ? 0 : entity.version + 1;
          entity.correction = {};
        }
        if (entity.mode !== "authority" && wasAuthority) entity.received?.clear();
      }
      if (!roomTable || !isRoomTable) return hasTakenOver;
      if (isRoomAuthority()) for (const kindView of kindViews) resetKindView(kindView);
      // A place that's no longer the word keeps no marks of what it removed: the new host says what's there.
      else for (let slotIndex = 0; slotIndex < roomTable.entities.length; slotIndex += 1) if (roomTable.entities[slotIndex]?.isRemoved && !roomTable.entities[slotIndex].declaredSlots) roomTable.entities[slotIndex] = null;
      return hasTakenOver;
    },
    /** A player left: where this place is the word, their things go with them. */
    playerLeft(playerId) {
      inputBuffers.delete(playerId);
      for (const entity of [...entitiesById.values()]) {
        if (entity.controllerPlayerId !== playerId) continue;
        if (entity.mode === "authority") removeOwn(entity);
        else if (entity.mode !== "authority" && !isRoomTable) forgetReceived(entity);
      }
      // What the leaver was the word on without it being theirs (a host's bots) waits for the next host to say it.
      if (!isRoomTable) for (const entity of tables.get(playerId)?.entities ?? []) if (entity && !entity.isRemoved && entity.mode !== "authority" && entitiesById.get(entity.id) === entity) orphans.add(entity);
      tables.delete(playerId);
    },
    /** This player was moved to another room: nothing held belongs to the new one. */
    reset() {
      for (const entity of [...entitiesById.values()]) {
        if (entity.isInAdaptor) adaptor.remove(entity.id);
        entity.isInAdaptor = false;
        entitiesById.delete(entity.id);
        telling("removed", entity.id);
      }
      tables.clear();
      orphans.clear();
      inputBuffers.clear();
      for (const kindView of kindViews) resetKindView(kindView);
      if (ownInput) {
        ownInput.ring.clear();
        ownInput.acknowledgedTickIndex = -1;
      }
      addDeclared();
    },
    close() {
      adaptor?.close?.();
    },

    /** Takes a simulation the game already opened, before anything is added to it. */
    offerSimulation(simulation) {
      offeredSimulation = simulation;
    },
    /** This step's snapshot has gone (or there's none to wait for): a change made now is so from the next step on. */
    noteSnapshotSent() {
      isSnapshotOfTickSent = true;
    },
    /** What steps said happened since this was last asked, oldest first: on a game server, for its own tick. */
    takeEmitted() {
      return keptEmitted.splice(0, keptEmitted.length);
    },
    /** Hears what steps say happened, where they're run for the first time. Answers a function that stops it. */
    onEmitted(listener) {
      emittedListeners.add(listener);
      return () => emittedListeners.delete(listener);
    },
    /** The step of the newest snapshot this place holds for a thing it follows, or null for one it's the word on. */
    newestTickIndex(entity) {
      if (entity.mode === "authority") return null;
      return tables.get(entity.tableKey)?.lastSnapshotTickIndex ?? entity.receivedTickIndex ?? null;
    },

    // -- What the kinds build their calls from --
    entitiesById,
    kindByName,
    inputShape,
    isRoomAuthority,
    isAuthorityOf,
    get simulation() {
      return adaptor;
    },
    openSimulation: openAdaptor,
    entityOrRefuse,
    addOwn(entityId, entityKindName, state, controllerPlayerId, entityData = null) {
      checkSharedId(entityId, "entityId");
      const entityKind = kindByName.get(entityKindName);
      if (!entityKind) refuse("unknown_entity_kind", `There's no entity kind ${JSON.stringify(entityKindName)}.`, "entityKindName", `Use: ${[...kindByName.keys()].join(", ")}.`);
      if (entityData !== null && jsonSizeBytes(entityData) > MAXIMUM_ENTITY_DATA_SIZE_BYTES) refuse("entity_data_too_big", `entityData is over ${MAXIMUM_ENTITY_DATA_SIZE_BYTES} bytes as JSON, or isn't JSON.`, "entityData", "Give what the thing is made of as plain JSON up to 12 KB: for more, name something every game already has (a model's id) instead of sending it.");
      if (entitiesById.has(entityId)) return null;
      return addOwn(entityId, entityKind, state, controllerPlayerId, false, entityData === null ? null : JSON.parse(JSON.stringify(entityData)));
    },
    removeOwn,
    setState,
    /** Sets this player's input from now on: only the fields given change, and a press counts once, at the next step. */
    setOwnInput(input, viewTickNumber) {
      for (const [name, given] of Object.entries(inputShape.held(input, "input"))) ownInput.current[name] = inputShape.pressNames.includes(name) ? ownInput.current[name] || given : given;
      if (viewTickNumber !== undefined) ownInput.viewDrawnTickNumber = viewTickNumber;
      else if (definition.isIndependent && place.authorityKind === "server" && clockFor("room").hasArrivals) ownInput.viewDrawnTickNumber = seenTickNumber(clockFor("room"));
    },
    /** A bot's input from now on, where this place moves it. */
    setBotInput(entity, input) {
      entity.botInput ??= { ...idleInput };
      for (const [name, given] of Object.entries(inputShape.held(input, "input"))) entity.botInput[name] = inputShape.pressNames.includes(name) ? entity.botInput[name] || given : given;
      // On the wire's steps, as a player's input is: every game steps the bot with what the wire carries, so the
      // place moving it steps it with the very same numbers.
      entity.botInput = inputShape.onSteps(entity.botInput);
    },
    /** Where to draw a thing now: one this place steps, between its last two steps with any correction easing away; any other, blended a moment behind. */
    drawn(entity, nowMs, fractionNumber) {
      if (isSimulated(entity) && entity.isInAdaptor) {
        const upLeadTickNumber = upLeadOf(entity, nowMs, fractionNumber);
        // Someone else's: where this place had it at the step whoever is in charge is at right now. Its own: between its last two steps.
        const blended = upLeadTickNumber > 0 && entity.local.entryCount ? localAt(entity, currentTickIndex - 1 + fractionNumber - upLeadTickNumber) : entity.shape.blend(entity.shape.fromSlots(entity.previousSlots), entity.shape.fromSlots(entity.slots), fractionNumber);
        return entity.shape.isOffsetZero(entity.correction) ? blended : entity.shape.moved(blended, entity.correction);
      }
      const table = tables.get(entity.tableKey);
      const drawnTickNumber = table?.clock.drawnTickNumber(nowMs) ?? null;
      return drawnTickNumber === null ? entity.shape.fromSlots(entity.slots) : receivedAt(entity, table, drawnTickNumber);
    },
    /** The step with its fraction a thing is drawn at now: the newest here for one this place steps, a moment behind for any other. */
    drawnTickNumber(entity, nowMs) {
      if (isSimulated(entity) && entity.isInAdaptor) return currentTickIndex - upLeadOf(entity, nowMs, lastFractionNumber);
      return tables.get(entity.tableKey)?.clock.drawnTickNumber(nowMs) ?? null;
    },
    /** Where a thing was at a step with a fraction, from this place's own history of it: for judging a hit by what a player saw. */
    stateAt(entity, tickNumber) {
      const ring = entity.local;
      if (!ring || !ring.entryCount) return entity.shape.fromSlots(entity.slots);
      const flooredTickIndex = Math.floor(tickNumber);
      const earlierOrderIndex = Math.max(ring.orderIndexAtOrBefore(flooredTickIndex), 0);
      const laterOrderIndex = Math.max(ring.orderIndexAtOrBefore(flooredTickIndex + 1), 0);
      const earlier = entity.shape.fromSlots(ring.slots, ring.firstIndexOf(earlierOrderIndex));
      if (laterOrderIndex === earlierOrderIndex || (ring.flagsNumberOf(laterOrderIndex) >> 1) !== (ring.flagsNumberOf(earlierOrderIndex) >> 1)) return earlier;
      return entity.shape.blend(earlier, entity.shape.fromSlots(ring.slots, ring.firstIndexOf(laterOrderIndex)), tickNumber - flooredTickIndex);
    },
    /** The step with its fraction a player was seeing everyone else at, when their newest input was made; held to maximumRewindMs back. */
    viewTickNumber(playerId) {
      const nowTickIndex = currentTickIndex ?? 0;
      const buffer = inputBuffers.get(playerId);
      if (!buffer || buffer.viewTickNumber === null) return nowTickIndex;
      // The rewind is counted from the step the input was made for, so the time it waited here doesn't use it up; an
      // input a stall made late may be judged a little later than its own step, never more.
      const maximumRewindTickNumber = (place.settings.get("maximumRewindMs") / 1000) * place.ticksPerSec;
      const lateTickNumber = Math.min(Math.max(nowTickIndex - buffer.viewInputTickIndex, 0), MAXIMUM_LATE_VIEW_DURATION_SEC * place.ticksPerSec);
      return Math.min(Math.max(buffer.viewTickNumber, nowTickIndex - lateTickNumber - maximumRewindTickNumber), nowTickIndex);
    },
    /** How far behind this player's newest input's step everyone else's things were drawn when they made it, in steps: sent with inputs, for judging hits. */
    viewDelayTickNumber: () => ownInput?.viewDelayTickNumber ?? 0,
    on(eventName, listener) {
      if (!(eventName in listeners)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", "Listen for: added, removed.");
      if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (id) => { ... }.");
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
    /** A setting changed while playing: it reaches what's already made. */
    settingChanged(name) {
      if (!place.clockFor) for (const clock of ownClocks.values()) clock.applySettings(place.settings);
    },
  };
  return runtime;
}
