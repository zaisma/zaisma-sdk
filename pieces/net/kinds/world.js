// A world: things that step together every fixed step, like bodies several players push at once. One place is
// the word on all of it (the game server, or with no server code the host's game) and steps it from everyone's
// inputs. Every other player's game steps the whole world ahead too, from its own inputs at once and everyone
// else's last known ones, and when the word arrives for a step it already ran and differs, goes back to that step
// and runs the steps since again: so what two players do to one body meets in one place, on every screen, and a
// player's own push answers at once. What moved on screen eases to where it should be; a body at rest is said
// once and then not at all.
//
// A game gives the step in one of two ways. With step(world, stepContext), the core keeps each thing's state as a
// plain object and the game moves them all in one call. With open(openContext), the game (or a piece, like a
// physics engine's) keeps the state itself and answers how to add, remove, read, write and step it: the core
// reads what's true after each step and writes the word back when it must go back.
import { createObjectAdaptor } from "../simulation.js";
import { defineShape } from "../shape.js";
import { SHARED_ID_PATTERN, isPlainObject, refuse, refuseUnknown } from "../wire.js";
import { checkKindName, openedOrRefuse, serverContext } from "./define.js";

const ENTITY_KIND_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const OPENED_NAMES = ["add", "remove", "read", "write", "step"];

/**
 * A kind that moves every step, as net.use and defineNetServer take it: its simulation's definition, and what the
 * game and the game server's code call on it.
 */
export function simulatedKind({ name, definition, clientApi, serverApi }) {
  const kind = {
    name,
    simulation: definition,
    isTickNeeded: true,
    clientApi,
    serverApi,
    /** In a game server's own code: this kind's calls there, for the room's state as its handlers get it. */
    onServer(state, room) {
      const opened = openedOrRefuse(state, name, kind, room);
      return serverApi(opened.runtimeOf(name), serverContext(name, room, opened, state));
    },
  };
  return kind;
}

/** Where a thing added while playing starts: its kind's defaults, then the kind's startState, then what was given. */
function startingState(runtime, entityKind, entityId, entityKindName, givenState) {
  const shape = entityKind.shape;
  const started = shape.merged(shape.defaults(), runtime.definition.startState?.(entityId, entityKindName) ?? {});
  return shape.merged(started, givenState);
}

/** Checks a kind's eventNames: the closed list of what its steps may emit. */
export function checkEventNames(eventNames) {
  if (eventNames === null || eventNames === undefined) return null;
  if (!Array.isArray(eventNames) || eventNames.length > 200 || eventNames.some((eventName) => typeof eventName !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(eventName)) || new Set(eventNames).size !== eventNames.length) {
    refuse("bad_event_names", "eventNames isn't a list of up to 200 different names.", "eventNames", 'Give lowercase words joined by underscores, like ["shot_fired", "landed"]: what the kind\'s steps may emit.');
  }
  return [...eventNames];
}

/** What a simulated kind's calls in a player's game share, whatever its things are called. */
export function simulatedClientApi(runtime, kindContext, { noun, defaultEntityKindName }) {
  const { inputShape } = runtime;
  const entityOf = (entityId) => runtime.entitiesById.get(entityId) ?? null;
  const mayChange = (entity) => entity.mode === "authority";
  return {
    /** Every thing's id, in the order they came; with an entity kind's name, only that kind's. */
    ids: (entityKindName) => [...runtime.entitiesById.values()].filter((entity) => entityKindName === undefined || entity.entityKind.name === entityKindName).map((entity) => entity.id),
    has: (entityId) => runtime.entitiesById.has(entityId),
    /** Which entity kind a thing is, or null. */
    entityKindName: (entityId) => entityOf(entityId)?.entityKind.name ?? null,
    /** The player whose inputs move a thing, or null when nobody's do. */
    controllerPlayerId: (entityId) => entityOf(entityId)?.controllerPlayerId ?? null,
    /**
     * The input for this player's own thing from now on, or with an id a thing this game moves itself (a bot the
     * host moves on the relay). Only the fields given change; a press (valueKind "press") counts once, at the next step.
     */
    setInput(input, entityId, viewTickNumber) {
      if (!inputShape) refuse("no_input", `This kind has no inputFields, so nothing takes an input.`, "input", "Declare inputFields, or leave setInput out.");
      if (entityId === undefined || entityId === kindContext.myPlayerId) {
        if (kindContext.isSpectator) return false;
        runtime.setOwnInput(input, viewTickNumber);
        return true;
      }
      const entity = entityOf(entityId);
      if (!entity || !mayChange(entity) || entity.controllerPlayerId !== null) return Boolean(inputShape.held(input, "input")) && false;
      runtime.setBotInput(entity, input);
      return true;
    },
    /**
     * Where to draw a thing now: one this game steps, between its last two steps with any correction easing away;
     * anyone else's, blended a moment behind. null for a thing not here yet.
     */
    drawn(entityId) {
      const entity = entityOf(entityId);
      return entity ? runtime.drawn(entity, kindContext.serverTimeMs(), kindContext.fractionNumber()) : null;
    },
    /** The step, with its fraction, a thing is drawn at now: this game's newest for one it steps, a moment behind for anyone else's. null for a thing not here. */
    drawnTickNumber(entityId) {
      const entity = entityOf(entityId);
      return entity ? runtime.drawnTickNumber(entity, kindContext.serverTimeMs()) : null;
    },
    /** A thing's newest state: this game's own step's, or the newest that arrived. null for a thing not here yet. */
    state(entityId) {
      const entity = entityOf(entityId);
      return entity ? entity.shape.fromSlots(entity.slots) : null;
    },
    /** Whether this game steps a thing itself: one it's the word on, or one it runs ahead of the word. */
    isSimulated: (entityId) => Boolean(entityOf(entityId)?.isInAdaptor),
    /** Whether this game is the word on a thing now. */
    isInCharge: (entityId) => Boolean(entityOf(entityId) && mayChange(entityOf(entityId))),
    /** Adds a thing this game is the word on. Answers false when the id is taken or it isn't this game's to add. */
    add(entityId, addOptions) {
      refuseUnknown(addOptions, ["entityKindName", "state", "controllerPlayerId", "entityData"], "addOptions");
      const entityKindName = addOptions?.entityKindName ?? defaultEntityKindName;
      const entityKind = runtime.kindByName.get(entityKindName);
      if (!entityKind) refuse("unknown_entity_kind", `There's no entity kind ${JSON.stringify(entityKindName)}.`, "entityKindName", `Use: ${[...runtime.kindByName.keys()].join(", ")}.`);
      const givenState = addOptions?.state === undefined ? {} : entityKind.shape.held(addOptions.state, "state", `${noun} ${entityId} of the kind ${runtime.name}`);
      if (typeof entityId !== "string" || !SHARED_ID_PATTERN.test(entityId)) refuse("bad_id", `${JSON.stringify(entityId)} isn't an id.`, "entityId", 'Give 1 to 64 letters, digits, "_", ".", ":" or "-", like "bot:1".');
      if (kindContext.authorityKind === "server") refuse("not_in_charge", `With a game server, ${noun}s are added there.`, "entityId", `Add it in the game server's code, with the kind's onServer(state, room).add(...).`);
      if (kindContext.isSpectator || runtime.entitiesById.has(entityId)) return false;
      const controllerPlayerId = addOptions?.controllerPlayerId !== undefined ? addOptions.controllerPlayerId : kindContext.playerIds().includes(entityId) ? entityId : null;
      // On the relay a player adds their own; anything else is the host's to add.
      const isOwn = runtime.definition.relayAuthorityKind === "controller" && controllerPlayerId === kindContext.myPlayerId;
      if (!isOwn && !kindContext.isAuthority()) return false;
      if (runtime.definition.relayAuthorityKind === "controller" && controllerPlayerId !== null && !isOwn) return false;
      return Boolean(runtime.addOwn(entityId, entityKindName, startingState(runtime, entityKind, entityId, entityKindName, givenState), controllerPlayerId, addOptions?.entityData ?? null));
    },
    /** What a thing is made of, as it was given when it was added (or declared): plain JSON, or null. */
    entityData: (entityId) => entityOf(entityId)?.entityData ?? null,
    /** Removes a thing this game is the word on. Answers false otherwise. */
    remove(entityId) {
      const entity = entityOf(entityId);
      if (!entity || !mayChange(entity)) return false;
      runtime.removeOwn(entity);
      return true;
    },
    /**
     * Sets fields of a thing this game is the word on, at once and for everyone, like a respawn. With isTeleport
     * (the default) others jump to it instead of blending there. Answers false otherwise; with a game server, the
     * server does this.
     */
    set(entityId, changes, setOptions) {
      refuseUnknown(setOptions, ["isTeleport"], "setOptions");
      const entity = runtime.entityOrRefuse(entityId);
      const heldChanges = entity.shape.held(changes, "changes", `${noun} ${entityId} of the kind ${runtime.name}`);
      if (!mayChange(entity)) return false;
      runtime.setState(entity, heldChanges, setOptions?.isTeleport !== false);
      return true;
    },
    /**
     * The step of the newest snapshot this game holds for a thing it follows (how far ahead of it the thing may be
     * drawn while the next is late), or null for one this game is the word on, or that isn't here.
     */
    newestTickIndex(entityId) {
      const entity = entityOf(entityId);
      return entity ? runtime.newestTickIndex(entity) : null;
    },
    /**
     * Hears "added" or "removed": listener(id); or "emitted": listener(emitted), what a step said happened, once, as
     * this game first runs it ({ entityId, eventName, payload, tickIndex }), never on a replay. Answers a function
     * that stops listening.
     */
    on: (eventName, listener) => (eventName === "emitted" ? runtime.onEmitted(listener) : runtime.on(eventName, listener)),
  };
}

/** What a simulated kind's calls on a game server share. */
export function simulatedServerApi(runtime, kindContext, { defaultEntityKindName }) {
  const { inputShape } = runtime;
  return {
    ids: (entityKindName) => [...runtime.entitiesById.values()].filter((entity) => entityKindName === undefined || entity.entityKind.name === entityKindName).map((entity) => entity.id),
    has: (entityId) => runtime.entitiesById.has(entityId),
    entityKindName: (entityId) => runtime.entitiesById.get(entityId)?.entityKind.name ?? null,
    controllerPlayerId: (entityId) => runtime.entitiesById.get(entityId)?.controllerPlayerId ?? null,
    /** A thing's state now. */
    state(entityId) {
      const entity = runtime.entityOrRefuse(entityId);
      return entity.shape.fromSlots(entity.slots);
    },
    /**
     * Adds a thing. With a player's id (or controllerPlayerId) it's that player's, moved by their inputs; otherwise
     * the server moves it with setInput. Answers false when the id is taken.
     */
    add(entityId, addOptions) {
      refuseUnknown(addOptions, ["entityKindName", "state", "controllerPlayerId", "entityData"], "addOptions");
      const entityKindName = addOptions?.entityKindName ?? defaultEntityKindName;
      const entityKind = runtime.kindByName.get(entityKindName);
      if (!entityKind) refuse("unknown_entity_kind", `There's no entity kind ${JSON.stringify(entityKindName)}.`, "entityKindName", `Use: ${[...runtime.kindByName.keys()].join(", ")}.`);
      const givenState = addOptions?.state === undefined ? {} : entityKind.shape.held(addOptions.state, "state", `${entityId} of the kind ${runtime.name}`);
      const controllerPlayerId = addOptions?.controllerPlayerId !== undefined ? addOptions.controllerPlayerId : kindContext.playerIds().includes(entityId) ? entityId : null;
      return Boolean(runtime.addOwn(entityId, entityKindName, startingState(runtime, entityKind, entityId, entityKindName, givenState), controllerPlayerId, addOptions?.entityData ?? null));
    },
    /** What a thing is made of, as it was given when it was added (or declared): plain JSON, or null. */
    entityData: (entityId) => runtime.entitiesById.get(entityId)?.entityData ?? null,
    /** Removes a thing. Answers false when there's none. */
    remove(entityId) {
      const entity = runtime.entitiesById.get(entityId);
      if (!entity) return false;
      runtime.removeOwn(entity);
      return true;
    },
    /** Sets fields of any thing at once, like a respawn or a knockback. With isTeleport (the default) everyone jumps to it, its own player included, instead of easing there. */
    set(entityId, changes, setOptions) {
      refuseUnknown(setOptions, ["isTeleport"], "setOptions");
      const entity = runtime.entityOrRefuse(entityId);
      runtime.setState(entity, entity.shape.held(changes, "changes", `${entityId} of the kind ${runtime.name}`), setOptions?.isTeleport !== false);
      return true;
    },
    /**
     * What steps said happened since this was last asked (emit), oldest first, each with the step it happened in
     * and, for a player's thing, viewTickNumber: the step that player was seeing everyone else at when they made the
     * input (for judging a hit by what they saw). Ask in the game server's own onTick.
     */
    takeEmitted: () => runtime.takeEmitted(),
    /** The input a thing stepped with in the newest step: a player's as it arrived (after beforeInput), or a bot's. A copy; null for a thing that takes none. */
    input(entityId) {
      const entity = runtime.entityOrRefuse(entityId);
      return entity.steppedInput ? { ...entity.steppedInput } : inputShape && entity.entityKind.hasInput ? inputShape.defaults() : null;
    },
    /** The input of a thing the server moves, from now on: only the fields given change; a press counts once. Answers false for a player's. */
    setInput(entityId, input) {
      if (!inputShape) refuse("no_input", "This kind has no inputFields, so nothing takes an input.", "input", "Declare inputFields, or leave setInput out.");
      const entity = runtime.entityOrRefuse(entityId);
      if (entity.controllerPlayerId !== null) return Boolean(inputShape.held(input, "input")) && false;
      runtime.setBotInput(entity, input);
      return true;
    },
    /**
     * Where a thing was at a step (with a fraction), blended, from the last second or so: to judge a hit by what the
     * attacker saw, ask at viewTickNumber(attackerPlayerId). The oldest or newest held outside it.
     */
    stateAt: (entityId, tickNumber) => runtime.stateAt(runtime.entityOrRefuse(entityId), tickNumber),
    /** The step, with its fraction, a player was seeing everyone else at when they made their newest input; at most the setting maximumRewindMs back. The newest step when they haven't said. */
    viewTickNumber: (playerId) => runtime.viewTickNumber(playerId),
    /** The newest step the server has run. */
    get tickIndex() {
      return runtime.currentTickIndex;
    },
  };
}

/**
 * A world. entityKinds names each kind of thing in it with its stateFields (and hasInput: true for the kind a
 * player's inputs move); inputFields is what a player's input holds; step or open says how it moves (above);
 * entities lists the things there from the start, the same in every game and on the game server, so nobody is
 * ever sent them; playerEntityKindName gives every player a thing of that kind as they join, with their id,
 * starting at startState(playerId). name tells two worlds in one room apart.
 */
export function worldKind(given) {
  refuseUnknown(given, ["name", "entityKinds", "inputFields", "step", "open", "entities", "playerEntityKindName", "startState", "toleranceStepCount", "drawnWith", "calls", "serverCalls", "eventNames"], "worldKind");
  const { name = "world", step = null, open = null, entities = [], playerEntityKindName = null, startState = null, toleranceStepCount = open ? 2 : 0, drawnWith = null, calls = null, serverCalls = null } = given ?? {};
  for (const [optionName, option] of Object.entries({ drawnWith, calls, serverCalls })) if (option !== null && typeof option !== "function") refuse("bad_argument", `${optionName} isn't a function.`, optionName, "Give a function, or leave it out.");
  if (drawnWith && open) refuse("bad_argument", "drawnWith goes with step; a simulation given through open answers its own.", "drawnWith", "Answer drawnWith(entityId) from what open answers instead.");
  checkKindName(name);
  if (!isPlainObject(given?.entityKinds) || !Object.keys(given.entityKinds).length || Object.keys(given.entityKinds).length > 16) refuse("bad_entity_kinds", "worldKind needs entityKinds: 1 to 16 kinds of thing, by name.", "entityKinds", 'Give an object like { crate: { stateFields: [...] }, mover: { stateFields: [...], hasInput: true } }.');
  const entityKinds = Object.entries(given.entityKinds).map(([entityKindName, declared]) => {
    if (!ENTITY_KIND_NAME_PATTERN.test(entityKindName)) refuse("bad_entity_kinds", `"${entityKindName}" isn't an entity kind's name.`, `entityKinds.${entityKindName}`, 'Give lowercase words joined by underscores, like "crate".');
    refuseUnknown(declared, ["stateFields", "hasInput"], `entityKinds.${entityKindName}`);
    const shape = defineShape(declared?.stateFields, { what: `entityKinds.${entityKindName}.stateFields`, isPressAllowed: false });
    // In a world every player's game runs everyone's things ahead, so each needs every field: none can be one player's alone.
    if (shape.hasOwnFields) refuse("bad_fields", `entityKinds.${entityKindName}.stateFields has a field with audience "own" or othersStepSizeNumber (${(shape.ownFields[0] ?? shape.coarseFields[0]).key}).`, `entityKinds.${entityKindName}.stateFields`, "In a world every player's game runs every thing, so every field goes to everyone, whole: leave audience and othersStepSizeNumber out. A character (charactersKind) can keep fields to its own player, or send them coarser to everyone else.");
    return { name: entityKindName, shape, hasInput: Boolean(declared?.hasInput) };
  });
  const hasInputs = entityKinds.some((entityKind) => entityKind.hasInput);
  const inputShape = hasInputs || given?.inputFields !== undefined ? defineShape(given?.inputFields, { what: "inputFields", isPressAllowed: true }) : null;
  if ((typeof step === "function") === (typeof open === "function")) refuse("step_missing", "worldKind needs step or open: how the world moves in one fixed step.", "step", "Give step(world, stepContext) to move plain states the core keeps, or open(openContext) answering { add, remove, read, write, step } for a simulation of your own, like a physics engine's.");
  if (startState !== null && typeof startState !== "function") refuse("bad_argument", "startState isn't a function.", "startState", "Give startState(entityId, entityKindName) answering the fields a thing starts with, or leave it out.");
  if (playerEntityKindName !== null && !entityKinds.some((entityKind) => entityKind.name === playerEntityKindName && entityKind.hasInput)) refuse("bad_argument", `playerEntityKindName is ${JSON.stringify(playerEntityKindName)}.`, "playerEntityKindName", "Give the name of an entity kind with hasInput: true, or leave it out.");
  if (!(Number.isInteger(toleranceStepCount) && toleranceStepCount >= 0 && toleranceStepCount <= 1000)) refuse("bad_argument", `toleranceStepCount is ${JSON.stringify(toleranceStepCount)}.`, "toleranceStepCount", "Give a whole number from 0 to 1000: how many of a field's steps a player's game may be off the word before it goes back.");
  if (!Array.isArray(entities) || entities.length > 2048) refuse("bad_argument", "entities isn't a list of up to 2,048 things.", "entities", "Give [{ id, entityKindName, state }], or leave it out.");
  const seenIds = new Set();
  const declaredEntities = entities.map((declared, index) => {
    refuseUnknown(declared, ["id", "entityKindName", "state", "controllerPlayerId", "entityData"], `entities[${index}]`);
    const entityKind = entityKinds.find((each) => each.name === declared?.entityKindName);
    if (typeof declared?.id !== "string" || !SHARED_ID_PATTERN.test(declared.id) || seenIds.has(declared.id) || !entityKind) refuse("bad_argument", `entities[${index}] isn't a thing with an id of its own and an entity kind.`, `entities[${index}]`, "Give { id, entityKindName, state }: each id once, entityKindName one of entityKinds.");
    seenIds.add(declared.id);
    if (declared.state !== undefined) entityKind.shape.check(declared.state, `entities[${index}].state`);
    return { id: declared.id, entityKindName: declared.entityKindName, state: { ...entityKind.shape.defaults(), ...(declared.state ?? {}) }, controllerPlayerId: declared.controllerPlayerId ?? null, entityData: declared.entityData ?? null };
  });
  const idleInput = inputShape ? inputShape.defaults() : null;
  const definition = {
    name,
    entityKinds,
    inputShape,
    isIndependent: false,
    isInputShared: Boolean(inputShape),
    relayAuthorityKind: "host",
    toleranceStepCount,
    playerEntityKindName,
    startState,
    declaredEntities,
    eventNames: checkEventNames(given?.eventNames),
    isOpenedByGame: Boolean(open),
    open(openContext) {
      if (!open) return createObjectAdaptor({ stepWorld: step, drawnWith, idleInput });
      const opened = open(openContext);
      for (const openedName of OPENED_NAMES) if (typeof opened?.[openedName] !== "function") refuse("bad_simulation", `The world "${name}"'s open answered no ${openedName}.`, "open", `Answer { ${OPENED_NAMES.join(", ")} }, and isResting when things come to rest.`);
      return opened;
    },
  };
  const noun = "thing";
  return simulatedKind({
    name,
    definition,
    clientApi(runtime, kindContext) {
      const shared = simulatedClientApi(runtime, kindContext, { noun, defaultEntityKindName: entityKinds[0].name });
      // With no server code, the host gives every player their thing.
      const giveEveryone = () => {
        if (!playerEntityKindName || kindContext.authorityKind !== "host" || !kindContext.isAuthority()) return;
        for (const playerId of kindContext.playerIds()) if (!runtime.entitiesById.has(playerId)) shared.add(playerId, { entityKindName: playerEntityKindName, controllerPlayerId: playerId });
      };
      kindContext.onPlayersChanged(giveEveryone);
      giveEveryone();
      const world = {
        ...shared,
        inputShape,
        /** This player's own thing's id: their player id. */
        get ownEntityId() {
          return kindContext.myPlayerId;
        },
        /** What open answered, in this game: a simulation of the game's own, to draw from or ask. null while this game doesn't step the world (a spectator's). */
        get simulation() {
          return open ? runtime.simulation : null;
        },
      };
      // A piece built on a world answers its own calls from net.use: it's given the world's.
      return calls ? calls(world, kindContext) : world;
    },
    serverApi(runtime, kindContext) {
      const serverWorld = {
        ...simulatedServerApi(runtime, kindContext, { defaultEntityKindName: entityKinds[0].name }),
        /** The newest step the server has run. */
        get tickIndex() {
          return runtime.currentTickIndex;
        },
        /** What open answered, on the game server. */
        get simulation() {
          return open ? runtime.openSimulation() : null;
        },
      };
      return serverCalls ? serverCalls(serverWorld, kindContext) : serverWorld;
    },
  });
}
