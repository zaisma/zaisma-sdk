// Physics as a world on the online core (@zaisma/net's worldKind), and the same world played alone.
//
// The core does everything about sharing: who is the word on the world (the game server, or the host's game),
// every player's game running it ahead from its own input, going back and running again when the word differs,
// saying only what changed, and nothing at all while the world rests. This file gives the core the world to do it
// with: what a body, a character and the world's rules share, field by field, and how the simulation is added to,
// read, written and stepped (openWorld). The rest is what a game calls (physicsCalls), the same alone and online.
import statement from "./piece.json.js";
import { camelName, openPiece, openSettings } from "../piece/index.js";
import { checkBody, checkId, refuse, rotationFromDeg, worldOf, MAXIMUM_BODY_COUNT, MAXIMUM_CHARACTER_COUNT, WORLD_REACH_M } from "./declare.js";
import { physicsEngine } from "./engine.js";
import { SYNCED_SETTING_NAMES, tuningOf } from "./feel.js";
import { BODY_NUMBER_COUNT, CHARACTER_NUMBER_COUNT, IDLE_INPUT, createSimulation, turned } from "./simulation.js";

/** The one thing in every world that holds its rules: the settings every side must step by. */
const RULES_ID = "physics:rules";
const INPUT_KEYS = ["moveX", "moveY", "viewYawRad", "liftPct", "isGrabbing", "jump", "throw"];
const LISTENED_EVENT_NAMES = ["bodyAdded", "bodyRemoved", "characterAdded", "characterRemoved"];
// How far a game may be off the room's word, field by field, before it goes back and runs again: two copies of the
// engine drift a hair apart after going back, and nobody sees three centimetres. Whole numbers and yes-or-no fields
// are never off at all.
const place = (name) => ({ name, valueKind: "number", minimumNumber: -WORLD_REACH_M, maximumNumber: WORLD_REACH_M, stepSizeNumber: 0.001, toleranceNumber: 0.03, snapAboveNumber: 3 });
const speed = (name) => ({ name, valueKind: "number", minimumNumber: -250, maximumNumber: 250, stepSizeNumber: 0.02, toleranceNumber: 0.6 });
const BODY_FIELDS = [
  place("x"),
  place("y"),
  place("z"),
  { name: "rotation", valueKind: "rotation", componentBitCount: 12, toleranceNumber: 0.05 },
  speed("velocityX"),
  speed("velocityY"),
  speed("velocityZ"),
  ...["spinX", "spinY", "spinZ"].map((name) => ({ name, valueKind: "number", minimumNumber: -120, maximumNumber: 120, stepSizeNumber: 0.05, toleranceNumber: 1.5 })),
  // Which body it is in every side's simulation, so a character's hold can name it; and which of the world's kinds it's made as (0: declared with shapes of its own).
  { name: "bodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT },
  { name: "bodyKindNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 255 },
];
const CHARACTER_FIELDS = [
  place("x"),
  place("y"),
  place("z"),
  speed("velocityX"),
  speed("velocityY"),
  speed("velocityZ"),
  { name: "facingYawRad", valueKind: "angle", toleranceNumber: 0.05 },
  { name: "isGrounded", valueKind: "boolean" },
  { name: "airTickCount", valueKind: "integer", minimumNumber: 0, maximumNumber: 250 },
  // The body in its hands, and the one it was refused: a body's number and one more, 0 for none.
  { name: "heldBodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT + 1 },
  ...["anchorX", "anchorY", "anchorZ"].map((name) => ({ name, valueKind: "number", minimumNumber: -32, maximumNumber: 32, stepSizeNumber: 0.0005, toleranceNumber: 0.02 })),
  { name: "hasThrown", valueKind: "boolean" },
  { name: "refusedBodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT + 1 },
];
const statedSettings = new Map(statement.settings.map((stated) => [camelName(stated.name), stated]));
const RULES_FIELDS = SYNCED_SETTING_NAMES.map((name) => {
  const stated = statedSettings.get(name);
  return stated.value_kind === "choice" ? { name, valueKind: "choice", choices: stated.choices, defaultValue: stated.default_value } : { name, valueKind: "number", minimumNumber: stated.minimum_number, maximumNumber: stated.maximum_number, stepSizeNumber: 0.001, defaultValue: stated.default_value };
});
const INPUT_FIELDS = [
  { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "viewYawRad", valueKind: "angle" },
  { name: "liftPct", valueKind: "number", minimumNumber: 0, maximumNumber: 100, stepSizeNumber: 0.5, defaultValue: 50 },
  { name: "isGrabbing", valueKind: "boolean" },
  { name: "jump", valueKind: "press" },
  { name: "throw", valueKind: "press" },
];
const DEFAULT_RULES = Object.fromEntries(SYNCED_SETTING_NAMES.map((name) => [name, statedSettings.get(name).default_value]));

const heldNumberOf = (bodyIndex) => (bodyIndex >= 0 ? bodyIndex + 1 : 0);
const bodyIndexOfHeld = (heldBodyNumber) => heldBodyNumber - 1;
const isSameRules = (first, second) => SYNCED_SETTING_NAMES.every((name) => (typeof first[name] === "number" ? Math.abs(first[name] - second[name]) < 1e-6 : first[name] === second[name]));

/** A body's shared fields from the simulation's numbers. */
function bodyFields(numbers, bodyIndex, bodyKindNumber) {
  return {
    x: numbers[0],
    y: numbers[1],
    z: numbers[2],
    rotation: { x: numbers[3], y: numbers[4], z: numbers[5], w: numbers[6] },
    velocityX: numbers[7],
    velocityY: numbers[8],
    velocityZ: numbers[9],
    spinX: numbers[10],
    spinY: numbers[11],
    spinZ: numbers[12],
    bodyNumber: bodyIndex,
    bodyKindNumber,
  };
}
const bodyNumbers = (fields) => [fields.x, fields.y, fields.z, fields.rotation.x, fields.rotation.y, fields.rotation.z, fields.rotation.w, fields.velocityX, fields.velocityY, fields.velocityZ, fields.spinX, fields.spinY, fields.spinZ];
function characterFields(numbers) {
  return {
    x: numbers[0],
    y: numbers[1],
    z: numbers[2],
    velocityX: numbers[3],
    velocityY: numbers[4],
    velocityZ: numbers[5],
    facingYawRad: numbers[6],
    isGrounded: numbers[7] === 1,
    airTickCount: numbers[8],
    heldBodyNumber: heldNumberOf(numbers[9]),
    anchorX: numbers[10],
    anchorY: numbers[11],
    anchorZ: numbers[12],
    hasThrown: numbers[13] === 1,
    refusedBodyNumber: heldNumberOf(numbers[14]),
  };
}
const characterNumbers = (fields) => [fields.x, fields.y, fields.z, fields.velocityX, fields.velocityY, fields.velocityZ, fields.facingYawRad, fields.isGrounded ? 1 : 0, fields.airTickCount, bodyIndexOfHeld(fields.heldBodyNumber), fields.anchorX, fields.anchorY, fields.anchorZ, fields.hasThrown ? 1 : 0, bodyIndexOfHeld(fields.refusedBodyNumber)];

/** An input a game gave, checked: only the fields it has, each what it takes, a stick held to its range. */
function checkInput(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) refuse("bad_input", "setInput takes an object.", "input", `Give some of { ${INPUT_KEYS.join(", ")} }.`);
  for (const [key, given] of Object.entries(input)) {
    if (!INPUT_KEYS.includes(key)) refuse("bad_input", `An input has no "${key}".`, key, `It takes: ${INPUT_KEYS.join(", ")}.`);
    if (key === "moveX" || key === "moveY") {
      if (typeof given !== "number" || !Number.isFinite(given)) refuse("bad_input", `${key} is ${JSON.stringify(given)}.`, key, "Give a number from -1 to 1, as a stick gives.");
    } else if (key === "viewYawRad") {
      if (typeof given !== "number" || !Number.isFinite(given)) refuse("bad_input", `viewYawRad is ${JSON.stringify(given)}.`, key, "Give where the player looks, in radians about the Y axis: 0 looks along +Z.");
    } else if (key === "liftPct") {
      if (typeof given !== "number" || !(given >= 0 && given <= 100)) refuse("bad_input", `liftPct is ${JSON.stringify(given)}.`, key, "Give how high the hands are held, from 0 (by the feet) to 100 (overhead).");
    } else if (typeof given !== "boolean") refuse("bad_input", `${key} is ${JSON.stringify(given)}.`, key, "Give true or false.");
  }
  // A stick worked out from a camera's angle lands a hair past 1 now and then: it's held to the stick's range, never refused.
  const held = { ...input };
  if (held.moveX !== undefined) held.moveX = Math.min(Math.max(held.moveX, -1), 1);
  if (held.moveY !== undefined) held.moveY = Math.min(Math.max(held.moveY, -1), 1);
  return held;
}

function pointOrRefuse(given, what, fix) {
  if (!given || !["x", "y", "z"].every((axis) => Number.isFinite(given[axis]))) refuse("bad_argument", `${what} isn't { x, y, z }.`, what, fix);
  return given;
}

/**
 * Opens a world's simulation for whoever steps it: what the online core's worldKind calls open, and what a game
 * played alone steps itself. It answers how to add, remove, read, write and step the world, with the simulation
 * itself and the world's rules on it. Each step says whether this place is the word on the world now (isInCharge):
 * only there are grabs asked of the game (beforeGrab) and things that fell out of the world put back
 * (beforePutBack). isInChargeAtFirst is the best guess before the first step.
 */
function openWorld({ world, settings, ask, tell, tickDurationSec, isInChargeAtFirst, tracksTouches = false }) {
  // The rules start as the word's own settings where this place is the word, and as declared (the piece's defaults)
  // where it follows, until the word says otherwise: decided at the first step, when it's known which.
  let rules = null;
  let isTakingRoomRules = false;
  let isInCharge = isInChargeAtFirst;
  const opened = {
    /** The game's own state, for hooks to read: set by whoever opened the world. */
    roomState: () => null,
    /** This game's own character, in a player's game: set by whoever opened the world; null where the world is only run. */
    ownCharacterId: null,
  };
  const simulation = createSimulation(physicsEngine(), world, tuningOf({ ...settings.values, ...DEFAULT_RULES }), tickDurationSec, {
    tracksTouches,
    canGrab: (characterIndex, bodyIndex) => !isInCharge || ask("beforeGrab", true, { characterId: simulation.characters[characterIndex].id, bodyId: simulation.bodies[bodyIndex].declaration.id, roomState: opened.roomState() }) !== false,
  });
  /** Where each character started, to put it back when it falls out of the world. */
  const startOf = new Map();
  /** The kind of thing each id is: "body", "character" or "rules". */
  const kindOf = new Map();
  const scratch = new Float64Array(Math.max(BODY_NUMBER_COUNT, CHARACTER_NUMBER_COUNT));
  const fallen = [];

  function takeRules(next, isFromRoom) {
    rules = { ...next };
    simulation.setTuning(tuningOf({ ...settings.values, ...rules }));
    if (!isFromRoom) return;
    // What the room steps by is what this side's settings show.
    isTakingRoomRules = true;
    try {
      settings.set(rules);
    } catch {
      // Rules another version of the piece takes: stepped by, but not shown.
    } finally {
      isTakingRoomRules = false;
    }
  }
  const ownRules = () => Object.fromEntries(SYNCED_SETTING_NAMES.map((name) => [name, settings.get(name)]));
  settings.onChange(({ name }) => {
    if (!isTakingRoomRules && SYNCED_SETTING_NAMES.includes(name) && isInCharge) takeRules(ownRules(), false);
  });
  const decideRules = () => {
    if (rules) return;
    if (isInCharge) takeRules(ownRules(), false);
    else takeRules(DEFAULT_RULES, true);
  };

  function putBack(position, id, isCharacter) {
    const answered = ask("beforePutBack", { ...position }, { id, isCharacter, roomState: opened.roomState() });
    return answered && ["x", "y", "z"].every((axis) => Number.isFinite(answered[axis])) ? { x: answered.x, y: answered.y, z: answered.z } : position;
  }

  Object.assign(opened, {
    simulation,
    world,
    /** The rules the world steps by now. */
    currentRules() {
      decideRules();
      return { ...rules };
    },
    /** The word's own change of rules, for this room alone. */
    setRules(next) {
      decideRules();
      takeRules({ ...rules, ...next }, false);
    },
    /** The next body number nothing has. */
    freeBodyNumber() {
      const freeIndex = simulation.bodies.findIndex((held) => held === null);
      return freeIndex === -1 ? simulation.bodies.length : freeIndex;
    },
    add(entity, state) {
      kindOf.set(entity.id, entity.entityKindName);
      if (entity.entityKindName === "rules") {
        // As declared, it says nothing yet. Anything else is the room's word: kept from before a restart, or the word's own.
        if (!isSameRules(state, DEFAULT_RULES)) takeRules(state, true);
        return;
      }
      if (entity.entityKindName === "character") {
        if (simulation.characterIndexById.has(entity.id)) return;
        const feetM = { x: state.x, y: state.y - world.character.heightM / 2, z: state.z };
        const characterIndex = simulation.addCharacter(entity.id, feetM);
        startOf.set(entity.id, feetM);
        simulation.writeCharacter(characterIndex, characterNumbers(state));
        return;
      }
      let bodyIndex = simulation.bodyIndexById.get(entity.id);
      if (bodyIndex === undefined) {
        // One added while playing: made as the world's kind it names, with the number the word gave it.
        const bodyKind = world.bodyKinds[state.bodyKindNumber - 1];
        if (!bodyKind || simulation.bodies[state.bodyNumber]) return;
        bodyIndex = simulation.addBody(checkBody({ id: entity.id, bodyKindName: bodyKind.name }, "body", world.bodyKinds), state.bodyNumber);
      }
      simulation.writeBody(bodyIndex, bodyNumbers(state));
    },
    remove(entityId) {
      const entityKindName = kindOf.get(entityId);
      kindOf.delete(entityId);
      if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        if (characterIndex !== undefined) simulation.removeCharacter(characterIndex);
        startOf.delete(entityId);
      } else if (entityKindName === "body") {
        const bodyIndex = simulation.bodyIndexById.get(entityId);
        if (bodyIndex !== undefined) simulation.removeBody(bodyIndex);
      }
    },
    read(entityId) {
      const entityKindName = kindOf.get(entityId);
      if (entityKindName === "rules") {
        decideRules();
        return { ...rules };
      }
      if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        return characterIndex === undefined ? null : characterFields(simulation.readCharacter(characterIndex, scratch));
      }
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      if (bodyIndex === undefined) return null;
      return bodyFields(simulation.readBody(bodyIndex, scratch), bodyIndex, simulation.bodies[bodyIndex].declaration.bodyKindNumber);
    },
    write(entityId, state, writeInfo) {
      const entityKindName = kindOf.get(entityId);
      if (entityKindName === "rules") {
        if (!rules || !isSameRules(state, rules)) takeRules(state, true);
      } else if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        if (characterIndex !== undefined) simulation.writeCharacter(characterIndex, characterNumbers(state), 0, writeInfo.isResting);
      } else {
        const bodyIndex = simulation.bodyIndexById.get(entityId);
        if (bodyIndex !== undefined) simulation.writeBody(bodyIndex, bodyNumbers(state), 0, writeInfo.isResting);
      }
    },
    /**
     * Whose time a thing is drawn in: a body only other players hold or push is drawn with the first of them, so it
     * sits in their hands or against them. One this game's own character holds or pushes too stays with that
     * character, run ahead.
     */
    drawnWith(entityId) {
      if (kindOf.get(entityId) !== "body") return null;
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      if (bodyIndex === undefined) return null;
      let holderId = null;
      for (const character of simulation.characters) {
        if (character?.grab?.bodyIndex !== bodyIndex) continue;
        if (character.id === opened.ownCharacterId) return null;
        holderId ??= character.id;
      }
      let pusherId = null;
      for (const characterIndex of simulation.touchingCharacterIndexes(bodyIndex)) {
        const characterId = simulation.characters[characterIndex].id;
        if (characterId === opened.ownCharacterId) return null;
        pusherId ??= characterId;
      }
      return holderId ?? pusherId;
    },
    isResting(entityId) {
      const entityKindName = kindOf.get(entityId);
      // The rules are read every step: a change of them is the word's to say at once.
      if (entityKindName === "rules") return false;
      if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        return characterIndex !== undefined && simulation.isCharacterResting(characterIndex);
      }
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      return bodyIndex !== undefined && simulation.isBodyResting(bodyIndex);
    },
    step({ isReplay, inputOf, isInCharge: isInChargeNow }) {
      isInCharge = isInChargeNow;
      decideRules();
      for (const character of simulation.characters) {
        if (!character) continue;
        const input = inputOf(character.id);
        character.input = input ? { moveX: input.moveX, moveY: input.moveY, viewYawRad: input.viewYawRad, liftPct: input.liftPct, isGrabbing: input.isGrabbing, jump: input.jump, throw: input.throw } : IDLE_INPUT;
      }
      simulation.step();
      const grabChanges = simulation.takeGrabChanges();
      const hits = simulation.takeHits();
      // A step run again already happened: no sound, no hook, twice.
      if (!isReplay) {
        for (const change of grabChanges) {
          tell(change.isGrabbed ? "grabbed" : "released", { characterId: simulation.characters[change.characterIndex]?.id ?? null, bodyId: simulation.bodies[change.bodyIndex]?.declaration.id ?? null, isThrown: change.isThrown });
        }
        for (const hit of hits) {
          tell("bodyHit", { bodyId: simulation.bodies[hit.bodyIndex]?.declaration.id ?? null, otherBodyId: hit.otherBodyIndex >= 0 ? (simulation.bodies[hit.otherBodyIndex]?.declaration.id ?? null) : null, otherCharacterId: hit.otherCharacterIndex >= 0 ? (simulation.characters[hit.otherCharacterIndex]?.id ?? null) : null, speedMPerSec: hit.speedMPerSec });
        }
      }
      if (!isInCharge) return;
      // Where the world is run, anything that fell out of it goes back to where it started.
      for (const character of simulation.characters) {
        if (!character) continue;
        simulation.readCharacter(character.index, scratch);
        if (scratch[1] >= world.fallOutHeightM) continue;
        const backM = putBack(startOf.get(character.id) ?? world.startPositionsM[0], character.id, true);
        simulation.letGo(character.index);
        simulation.writeCharacter(character.index, [backM.x, backM.y + world.character.heightM / 2, backM.z, 0, 0, 0, scratch[6], 0, 0, -1, 0, 0, 0, 0, -1]);
      }
      simulation.forEachAwakeBody((bodyIndex) => {
        simulation.readBody(bodyIndex, scratch);
        if (scratch[1] < world.fallOutHeightM) fallen.push(bodyIndex);
      });
      for (const bodyIndex of fallen.splice(0)) {
        const declaration = simulation.bodies[bodyIndex].declaration;
        const backM = putBack(declaration.positionM, declaration.id, false);
        for (const character of simulation.characters) if (character?.grab?.bodyIndex === bodyIndex) simulation.letGo(character.index);
        simulation.writeBody(bodyIndex, [backM.x, backM.y, backM.z, declaration.rotation.x, declaration.rotation.y, declaration.rotation.z, declaration.rotation.w, 0, 0, 0, 0, 0, 0]);
      }
    },
    close() {
      simulation.dispose();
    },
  });
  for (const body of world.bodies) if (body.motionKind === "moving") kindOf.set(body.id, "body");
  return opened;
}

/** What the online core's worldKind is declared with for a world, but for open. */
function worldFields(world) {
  return {
    entityKinds: {
      // A character first: a thing added with no kind named is one.
      character: { stateFields: CHARACTER_FIELDS, hasInput: true },
      body: { stateFields: BODY_FIELDS },
      rules: { stateFields: RULES_FIELDS },
    },
    inputFields: INPUT_FIELDS,
    // The bodies that move, as declared, and the rules as the piece has them: the same in every game, so nothing of
    // them is sent until it changes.
    entities: [
      { id: RULES_ID, entityKindName: "rules", state: { ...DEFAULT_RULES } },
      ...world.bodies.flatMap((body, bodyIndex) => (body.motionKind === "moving" ? [{ id: body.id, entityKindName: "body", state: bodyFields([body.positionM.x, body.positionM.y, body.positionM.z, body.rotation.x, body.rotation.y, body.rotation.z, body.rotation.w, 0, 0, 0, 0, 0, 0], bodyIndex, body.bodyKindNumber) }] : [])),
    ],
  };
}

/** Where the next character starts, as a character's fields: each takes the next of the world's start places, round again. */
function startStates(world) {
  let startCount = 0;
  return () => {
    const feetM = world.startPositionsM[startCount % world.startPositionsM.length];
    startCount += 1;
    return { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z };
  };
}

/** A character standing at a place with empty hands, as its fields. */
const standingAt = (world, feetM) => ({ x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z, velocityX: 0, velocityY: 0, velocityZ: 0, isGrounded: false, airTickCount: 0, heldBodyNumber: 0, hasThrown: false, refusedBodyNumber: 0 });

/** A body added while playing, checked: one of the world's kinds of body, somewhere. */
function checkAddedBody(world, declaration) {
  if (declaration === null || typeof declaration !== "object" || declaration.bodyKindName === undefined) {
    refuse("bad_body", "A body added while playing names one of the world's bodyKinds.", "body.bodyKindName", `Declare what it's made of in the world's bodyKinds, and add it as { id, bodyKindName, positionM }${world.bodyKinds.length ? `: this world has ${world.bodyKinds.map((bodyKind) => bodyKind.name).join(", ")}` : ""}. Every player's game then knows how to make it.`);
  }
  return checkBody(declaration, "body", world.bodyKinds);
}
const addedBodyFields = (checked, bodyNumber) => bodyFields([checked.positionM.x, checked.positionM.y, checked.positionM.z, checked.rotation.x, checked.rotation.y, checked.rotation.z, checked.rotation.w, 0, 0, 0, 0, 0, 0], bodyNumber, checked.bodyKindNumber);

/** What setBody was given, as the body's fields. */
function bodyChanges(changes) {
  for (const key of Object.keys(changes ?? {})) if (!["positionM", "rotationDeg", "velocityMPerSec", "spinRadPerSec"].includes(key)) refuse("unknown_argument", `setBody has no "${key}".`, key, "It takes: positionM, rotationDeg, velocityMPerSec, spinRadPerSec.");
  const fields = {};
  const { positionM, rotationDeg, velocityMPerSec, spinRadPerSec } = changes ?? {};
  if (positionM !== undefined) Object.assign(fields, { x: pointOrRefuse(positionM, "positionM", "Give three numbers: x, y and z.").x, y: positionM.y, z: positionM.z });
  if (rotationDeg !== undefined) fields.rotation = rotationFromDeg(pointOrRefuse(rotationDeg, "rotationDeg", "Give the turn about each axis in degrees."));
  if (velocityMPerSec !== undefined) Object.assign(fields, { velocityX: pointOrRefuse(velocityMPerSec, "velocityMPerSec", "Give three numbers: x, y and z.").x, velocityY: velocityMPerSec.y, velocityZ: velocityMPerSec.z });
  if (spinRadPerSec !== undefined) Object.assign(fields, { spinX: pointOrRefuse(spinRadPerSec, "spinRadPerSec", "Give three numbers: x, y and z.").x, spinY: spinRadPerSec.y, spinZ: spinRadPerSec.z });
  return fields;
}

/** A body as a simulation has it now, or null. */
function bodyStateOf(simulation, bodyId) {
  const bodyIndex = simulation?.bodyIndexById.get(bodyId);
  if (bodyIndex === undefined) return null;
  const numbers = simulation.readBody(bodyIndex, new Float64Array(BODY_NUMBER_COUNT));
  return {
    positionM: { x: numbers[0], y: numbers[1], z: numbers[2] },
    rotation: { x: numbers[3], y: numbers[4], z: numbers[5], w: numbers[6] },
    velocityMPerSec: { x: numbers[7], y: numbers[8], z: numbers[9] },
    spinRadPerSec: { x: numbers[10], y: numbers[11], z: numbers[12] },
    isResting: simulation.bodies[bodyIndex].isMoving ? simulation.isBodyResting(bodyIndex) : true,
    holderCharacterIds: simulation.characters.filter((character) => character?.grab?.bodyIndex === bodyIndex).map((character) => character.id),
  };
}

const isFixedBody = (world, bodyId) => world.bodies.some((body) => body.id === bodyId && body.motionKind === "fixed");
const unknownBody = (bodyId) => refuse("unknown_body", `There's no body ${JSON.stringify(bodyId)} in this world.`, "bodyId", "Give the id of a body in bodyIds(): one the world declares, or one added with addBody.");
const unknownCharacter = (characterId) => refuse("unknown_character", `There's no character ${JSON.stringify(characterId)} here.`, "characterId", "Give the id of a character in characterIds(): a player's has the player's id.");

/**
 * What a game calls on a world in play, alone or online, over the few calls both have: things is the world as the
 * online core's World gives it (ids, has, entityKindName, state, drawn, add, remove, set, setInput, on, simulation),
 * and the rest says who this game is in it.
 */
function physicsCalls({ world, settings, hooks, things, ownCharacterId, isInCharge, isReady, hasGameServer }) {
  const listeners = Object.fromEntries(LISTENED_EVENT_NAMES.map((eventName) => [eventName, new Set()]));
  /** Each thing's kind, kept so a removal can still say what was removed. */
  const kindById = new Map(things.ids().map((id) => [id, things.entityKindName(id)]));
  const telling = (eventName, id) => {
    for (const listener of [...listeners[eventName]]) listener(id);
  };
  things.on("added", (id) => {
    const entityKindName = things.entityKindName(id);
    kindById.set(id, entityKindName);
    if (entityKindName === "body") telling("bodyAdded", id);
    else if (entityKindName === "character") telling("characterAdded", id);
  });
  things.on("removed", (id) => {
    const entityKindName = kindById.get(id);
    kindById.delete(id);
    if (entityKindName === "body") telling("bodyRemoved", id);
    else if (entityKindName === "character") telling("characterRemoved", id);
  });
  const simulationNow = () => things.simulation?.simulation ?? null;
  const isBody = (bodyId) => things.entityKindName(bodyId) === "body";
  const isCharacter = (characterId) => things.entityKindName(characterId) === "character";
  /** The world's calls where this game runs it; a refusal with a game server, and null where another player's game does. */
  const inCharge = (what) => {
    if (isInCharge()) return things;
    if (hasGameServer) refuse("not_in_charge", `With a game server, ${what} there.`, null, "Call it in the game server's code, on physics.onServer(state, room).");
    return null;
  };
  /** Where a body is drawn: a moving one from the world in play, a fixed one where it's declared. */
  const drawnOf = (bodyId) => {
    const drawn = isBody(bodyId) ? things.drawn(bodyId) : null;
    if (drawn) return drawn;
    const declaration = world.bodies.find((body) => body.id === bodyId && body.motionKind === "fixed");
    return declaration ? { x: declaration.positionM.x, y: declaration.positionM.y, z: declaration.positionM.z, rotation: declaration.rotation } : null;
  };

  return {
    settings,
    hooks,
    world,
    /** Whether this game runs the world: alone, or as the room's host on the relay. */
    get isInCharge() {
      return isInCharge();
    },
    /** Whether the world is here yet: at once alone or in charge, else once the room has said how it is. */
    get isReady() {
      return isReady();
    },
    ownCharacterId,
    bodyIds: () => [...world.bodies.filter((body) => body.motionKind === "fixed").map((body) => body.id), ...things.ids("body")],
    hasBody: (bodyId) => isBody(bodyId) || isFixedBody(world, bodyId),
    /** A body's declaration, checked: its shapes and sizes, to build what's drawn from. */
    bodyDeclaration(bodyId) {
      const simulation = simulationNow();
      if (simulation) return simulation.bodies[simulation.bodyIndexById.get(bodyId)]?.declaration ?? null;
      return world.bodies.find((body) => body.id === bodyId) ?? null;
    },
    /** Where to draw a body this frame: { positionM, rotation }. null for a body that isn't here. */
    drawnBody(bodyId) {
      const drawn = drawnOf(bodyId);
      return drawn ? { positionM: { x: drawn.x, y: drawn.y, z: drawn.z }, rotation: { ...drawn.rotation } } : null;
    },
    /** Puts a three.js object (anything with position.set and quaternion.set) where a body is drawn this frame. */
    applyTo(object3d, bodyId) {
      const drawn = drawnOf(bodyId);
      if (!drawn) return false;
      object3d.position.set(drawn.x, drawn.y, drawn.z);
      object3d.quaternion.set(drawn.rotation.x, drawn.rotation.y, drawn.rotation.z, drawn.rotation.w);
      return true;
    },
    /** A body as this game's world has it now. */
    bodyState: (bodyId) => bodyStateOf(simulationNow(), bodyId),
    /** Where this game is in charge: adds a body of one of the world's bodyKinds. */
    addBody(declaration) {
      const running = inCharge("bodies are added");
      const checked = checkAddedBody(world, declaration);
      if (!running || things.has(checked.id) || world.bodies.some((body) => body.id === checked.id)) return false;
      if (things.ids("body").length >= MAXIMUM_BODY_COUNT) refuse("too_many_bodies", `A world holds at most ${MAXIMUM_BODY_COUNT} bodies.`, "body", "Remove bodies nobody needs.");
      return Boolean(running.add(checked.id, { entityKindName: "body", state: addedBodyFields(checked, things.simulation.freeBodyNumber()) }));
    },
    removeBody: (bodyId) => Boolean(inCharge("bodies are removed") && isBody(bodyId) && things.remove(bodyId)),
    setBody(bodyId, changes) {
      const running = inCharge("bodies are set");
      const fields = bodyChanges(changes);
      if (!isBody(bodyId)) return world.bodies.some((body) => body.id === bodyId) ? false : unknownBody(bodyId);
      return Boolean(running && running.set(bodyId, fields, { isTeleport: true }));
    },
    pushBody(bodyId, pushMPerSec) {
      pointOrRefuse(pushMPerSec, "pushMPerSec", "Give the change of speed in metres a second along each axis.");
      const running = inCharge("bodies are pushed");
      const state = running && isBody(bodyId) ? things.state(bodyId) : null;
      return Boolean(state && running.set(bodyId, { velocityX: state.velocityX + pushMPerSec.x, velocityY: state.velocityY + pushMPerSec.y, velocityZ: state.velocityZ + pushMPerSec.z }, { isTeleport: false }));
    },
    characterIds: () => things.ids("character"),
    hasCharacter: isCharacter,
    /** This player's input from now on, or with { characterId } a bot's this game moves. Only the fields given change. */
    setInput(given, setOptions = {}) {
      const input = checkInput(given);
      if (setOptions === null || typeof setOptions !== "object" || Object.keys(setOptions).some((key) => key !== "characterId")) refuse("unknown_argument", "setInput's options are { characterId }.", "setOptions", "Leave them out for this player's own character.");
      const characterId = setOptions.characterId ?? ownCharacterId;
      return Boolean(characterId === ownCharacterId ? things.setInput(input) : things.setInput(input, characterId));
    },
    /** Where and how to draw a character this frame. */
    drawnCharacter(characterId) {
      const drawn = isCharacter(characterId) ? things.drawn(characterId) : null;
      if (!drawn) return null;
      const simulation = simulationNow();
      const character = simulation?.characters[simulation.characterIndexById.get(characterId)] ?? null;
      const heldIndex = bodyIndexOfHeld(drawn.heldBodyNumber);
      const heldBodyId = heldIndex >= 0 ? (simulation?.bodies[heldIndex]?.declaration.id ?? null) : null;
      // Its hands are on the thing where it took hold, as the thing is drawn: everything on screen is from what's drawn.
      const heldDrawn = heldBodyId === null ? null : things.drawn(heldBodyId);
      const reachM = heldDrawn ? turned({ x: drawn.anchorX, y: drawn.anchorY, z: drawn.anchorZ }, heldDrawn.rotation) : null;
      return {
        positionM: { x: drawn.x, y: drawn.y - world.character.heightM / 2, z: drawn.z },
        facingYawRad: drawn.facingYawRad,
        velocityMPerSec: { x: drawn.velocityX, y: drawn.velocityY, z: drawn.velocityZ },
        speedMPerSec: Math.hypot(drawn.velocityX, drawn.velocityZ),
        riseSpeedMPerSec: drawn.velocityY,
        isOnGround: drawn.isGrounded,
        heldBodyId,
        handPositionM: reachM ? { x: heldDrawn.x + reachM.x, y: heldDrawn.y + reachM.y, z: heldDrawn.z + reachM.z } : null,
        loadPct: character?.loadPct ?? 0,
      };
    },
    addCharacter(characterId, addOptions = {}) {
      checkId(characterId, "bad_character_id", "characterId");
      const running = inCharge("characters are added");
      if (!running || things.has(characterId)) return false;
      if (things.ids("character").length >= MAXIMUM_CHARACTER_COUNT) refuse("too_many_characters", `A world holds at most ${MAXIMUM_CHARACTER_COUNT} characters.`, "characterId", "Remove characters nobody needs.");
      const feetM = addOptions?.positionM === undefined ? null : pointOrRefuse(addOptions.positionM, "positionM", "Give where its feet stand, in metres.");
      return Boolean(running.add(characterId, { entityKindName: "character", ...(feetM ? { state: { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z } } : {}) }));
    },
    removeCharacter: (characterId) => Boolean(inCharge("characters are removed") && isCharacter(characterId) && things.remove(characterId)),
    setCharacter(characterId, changes) {
      const running = inCharge("characters are set");
      const feetM = pointOrRefuse(changes?.positionM, "positionM", "Give where its feet stand, in metres.");
      if (!isCharacter(characterId)) unknownCharacter(characterId);
      return Boolean(running && running.set(characterId, standingAt(world, feetM), { isTeleport: true }));
    },
    /** Hears "bodyAdded", "bodyRemoved", "characterAdded" or "characterRemoved": listener(id). Answers a function that stops listening. */
    on(eventName, listener) {
      if (!LISTENED_EVENT_NAMES.includes(eventName)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", `Listen for: ${LISTENED_EVENT_NAMES.join(", ")}.`);
      if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (id) => { ... }.");
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
  };
}

/**
 * Answers physicsKind for one side's online core (its worldKind, from index.js in a game and server.js on a game
 * server). physicsKind(world, { settings, hooks }) is shared physics for a world: a kind of sync for
 * createNet(room).use and defineNetServer's kinds.
 */
export const physicsKindFrom = (worldKind) => (givenWorld, given = {}) => {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => key !== "settings" && key !== "hooks")) refuse("unknown_argument", "physicsKind takes a world, then { settings, hooks }.", "given", "Give the world first, then an object with settings and hooks, each optional.");
  const world = worldOf(givenWorld);
  const { settings, hooks, ask, tell } = openPiece(statement, { settings: given.settings, hooks: given.hooks });
  const nextStart = startStates(world);
  const kind = worldKind({
    name: "physics",
    ...worldFields(world),
    ...(world.playerCharacterMode === "on_join" ? { playerEntityKindName: "character" } : {}),
    startState: (entityId, entityKindName) => (entityKindName === "character" ? nextStart() : {}),
    // Every field that may be a little off says how far itself; the rest are exact.
    toleranceStepCount: 0,
    // In a player's game the world steps by that game's own settings object. On a game server every room has rules of
    // its own, starting as the kind's settings, so one room turning its feel never turns another's.
    open: ({ tickDurationSec, isServer }) => openWorld({ world, settings: isServer ? openSettings(statement, settings.values) : settings, ask, tell, tickDurationSec, isInChargeAtFirst: isServer, tracksTouches: !isServer }),
    // What net.use answers: physics' own calls over the core's world.
    calls(things, kindContext) {
      const isInCharge = () => kindContext.authorityKind === "host" && kindContext.isAuthority() && !kindContext.isSpectator;
      // The simulation is opened when the world first needs it, and again after a restart: each is told whose game it is.
      kindContext.onTick(() => {
        if (things.simulation) things.simulation.ownCharacterId = kindContext.myPlayerId;
      });
      return physicsCalls({
        world,
        settings,
        hooks,
        things,
        ownCharacterId: kindContext.myPlayerId,
        isInCharge,
        isReady: () => isInCharge() || (world.playerCharacterMode === "on_join" && !kindContext.isSpectator ? things.drawn(kindContext.myPlayerId) !== null : kindContext.tickIndex() !== null),
        hasGameServer: kindContext.authorityKind === "server",
      });
    },
    // What physics.onServer(state, room) answers on a game server.
    serverCalls: (things, kindContext) => physicsServerCalls({ world, settings, things, roomState: kindContext.roomState }),
  });
  return Object.assign(kind, { settings, hooks, world });
};

/** Physics' calls on a game server, over the core's world there. */
function physicsServerCalls({ world, settings, things, roomState }) {
  const opened = things.simulation;
  opened.roomState = () => roomState;
  const simulation = opened.simulation;
  const isBody = (bodyId) => things.entityKindName(bodyId) === "body";
  const isCharacter = (characterId) => things.entityKindName(characterId) === "character";
  return {
    /** This room's settings: they start as the kind's, are kept with the room's state, and changing them changes this room alone. */
    get settings() {
      const roomSettings = openSettings(statement, { ...settings.values, ...opened.currentRules() });
      roomSettings.onChange(({ name, newValue }) => {
        if (SYNCED_SETTING_NAMES.includes(name)) opened.setRules({ [name]: newValue });
      });
      return roomSettings;
    },
    bodyIds: () => [...world.bodies.filter((body) => body.motionKind === "fixed").map((body) => body.id), ...things.ids("body")],
    hasBody: (bodyId) => isBody(bodyId) || isFixedBody(world, bodyId),
    bodyState: (bodyId) => bodyStateOf(simulation, bodyId),
    addBody(declaration) {
      const checked = checkAddedBody(world, declaration);
      if (things.has(checked.id) || world.bodies.some((body) => body.id === checked.id)) return false;
      if (things.ids("body").length >= MAXIMUM_BODY_COUNT) refuse("too_many_bodies", `A world holds at most ${MAXIMUM_BODY_COUNT} bodies.`, "body", "Remove bodies nobody needs.");
      return Boolean(things.add(checked.id, { entityKindName: "body", state: addedBodyFields(checked, opened.freeBodyNumber()) }));
    },
    removeBody: (bodyId) => isBody(bodyId) && Boolean(things.remove(bodyId)),
    setBody(bodyId, changes) {
      const fields = bodyChanges(changes);
      if (!isBody(bodyId)) return world.bodies.some((body) => body.id === bodyId) ? false : unknownBody(bodyId);
      return Boolean(things.set(bodyId, fields, { isTeleport: true }));
    },
    pushBody(bodyId, pushMPerSec) {
      pointOrRefuse(pushMPerSec, "pushMPerSec", "Give the change of speed in metres a second along each axis.");
      if (!isBody(bodyId)) return false;
      const fields = things.state(bodyId);
      return Boolean(things.set(bodyId, { velocityX: fields.velocityX + pushMPerSec.x, velocityY: fields.velocityY + pushMPerSec.y, velocityZ: fields.velocityZ + pushMPerSec.z }, { isTeleport: false }));
    },
    characterIds: () => things.ids("character"),
    hasCharacter: isCharacter,
    characterState(characterId) {
      if (!isCharacter(characterId)) return null;
      const fields = things.state(characterId);
      const heldIndex = bodyIndexOfHeld(fields.heldBodyNumber);
      return {
        positionM: { x: fields.x, y: fields.y - world.character.heightM / 2, z: fields.z },
        facingYawRad: fields.facingYawRad,
        velocityMPerSec: { x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ },
        isOnGround: fields.isGrounded,
        heldBodyId: heldIndex >= 0 ? (simulation.bodies[heldIndex]?.declaration.id ?? null) : null,
      };
    },
    addCharacter(characterId, addOptions = {}) {
      checkId(characterId, "bad_character_id", "characterId");
      if (things.has(characterId)) return false;
      const feetM = addOptions?.positionM === undefined ? null : pointOrRefuse(addOptions.positionM, "positionM", "Give where its feet stand, in metres.");
      return Boolean(things.add(characterId, { entityKindName: "character", ...(feetM ? { state: { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z } } : {}) }));
    },
    removeCharacter: (characterId) => isCharacter(characterId) && Boolean(things.remove(characterId)),
    setCharacter(characterId, changes) {
      const feetM = pointOrRefuse(changes?.positionM, "positionM", "Give where its feet stand, in metres.");
      if (!isCharacter(characterId)) unknownCharacter(characterId);
      return Boolean(things.set(characterId, standingAt(world, feetM), { isTeleport: true }));
    },
    /** A bot's input from now on: only the fields given change. Answers false for a player's character. */
    setInput: (characterId, input) => isCharacter(characterId) && Boolean(things.setInput(characterId, checkInput(input))),
  };
}

/**
 * A world played alone: the same calls over the same simulation, stepped here with no room. update(nowMs) runs the
 * fixed steps that are due on the clock it's given.
 */
export function alonePhysics(givenWorld, { settings: givenSettings, hooks: givenHooks, ticksPerSec, playerId }) {
  const world = worldOf(givenWorld);
  const { settings, hooks, ask, tell } = openPiece(statement, { settings: givenSettings, hooks: givenHooks });
  const tickDurationSec = 1 / ticksPerSec;
  const opened = openWorld({ world, settings, ask, tell, tickDurationSec, isInChargeAtFirst: true });
  const defaultsOf = (stateFields) => Object.fromEntries(stateFields.map((field) => [field.name, field.defaultValue ?? (field.valueKind === "boolean" ? false : field.valueKind === "rotation" ? { x: 0, y: 0, z: 0, w: 1 } : 0)]));
  const defaults = { body: defaultsOf(BODY_FIELDS), character: defaultsOf(CHARACTER_FIELDS), rules: { ...DEFAULT_RULES } };
  /** Every thing in the world: id to { entityKindName, earlier, later }, its fields after the last two steps. */
  const entities = new Map();
  const inputs = new Map();
  const listeners = { added: new Set(), removed: new Set() };
  const nextStart = startStates(world);
  let lastTickIndex = null;
  let lastTickAtMs = 0;
  let nowMs = 0;

  const things = {
    simulation: opened,
    ids: (entityKindName) => [...entities].filter(([, entity]) => entity.entityKindName !== "rules" && (entityKindName === undefined || entity.entityKindName === entityKindName)).map(([id]) => id),
    has: (id) => entities.has(id),
    entityKindName: (id) => entities.get(id)?.entityKindName ?? null,
    state: (id) => entities.get(id)?.later ?? null,
    /** A thing's fields between its last two steps, by how far the frame is into the next. */
    drawn(id) {
      const entity = entities.get(id);
      if (!entity) return null;
      const fractionNumber = Math.min(Math.max((nowMs - lastTickAtMs) / (tickDurationSec * 1000), 0), 1);
      const { earlier, later } = entity;
      const drawn = { ...later };
      for (const name of ["x", "y", "z"]) drawn[name] = earlier[name] + (later[name] - earlier[name]) * fractionNumber;
      if (later.rotation) {
        const sameSideNumber = earlier.rotation.x * later.rotation.x + earlier.rotation.y * later.rotation.y + earlier.rotation.z * later.rotation.z + earlier.rotation.w * later.rotation.w < 0 ? -1 : 1;
        const mixed = Object.fromEntries(["x", "y", "z", "w"].map((part) => [part, earlier.rotation[part] + (later.rotation[part] * sameSideNumber - earlier.rotation[part]) * fractionNumber]));
        const lengthNumber = Math.hypot(mixed.x, mixed.y, mixed.z, mixed.w) || 1;
        drawn.rotation = { x: mixed.x / lengthNumber, y: mixed.y / lengthNumber, z: mixed.z / lengthNumber, w: mixed.w / lengthNumber };
      }
      return drawn;
    },
    add(id, { entityKindName = "character", state = {} } = {}) {
      if (entities.has(id)) return false;
      const whole = { ...defaults[entityKindName], ...(entityKindName === "character" ? nextStart() : {}), ...state };
      opened.add({ id, entityKindName, controllerPlayerId: id === playerId ? playerId : null }, whole);
      const read = opened.read(id) ?? whole;
      entities.set(id, { entityKindName, earlier: read, later: read });
      if (entityKindName === "character") inputs.set(id, { ...IDLE_INPUT });
      for (const listener of [...listeners.added]) listener(id);
      return true;
    },
    remove(id) {
      if (!entities.has(id)) return false;
      opened.remove(id);
      entities.delete(id);
      inputs.delete(id);
      for (const listener of [...listeners.removed]) listener(id);
      return true;
    },
    set(id, changes) {
      const entity = entities.get(id);
      if (!entity) return false;
      opened.write(id, { ...entity.later, ...changes }, { isResting: false, isTeleport: true });
      const read = opened.read(id);
      entity.earlier = read;
      entity.later = read;
      return true;
    },
    setInput(input, id = playerId) {
      const held = inputs.get(id);
      if (!held) return false;
      inputs.set(id, { ...held, ...input, jump: held.jump || Boolean(input.jump), throw: held.throw || Boolean(input.throw) });
      return true;
    },
    on(eventName, listener) {
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
  };
  for (const entity of worldFields(world).entities) things.add(entity.id, { entityKindName: entity.entityKindName, state: entity.state });
  if (world.playerCharacterMode === "on_join") things.add(playerId, { entityKindName: "character" });

  const calls = physicsCalls({ world, settings, hooks, things, ownCharacterId: playerId, isInCharge: () => true, isReady: () => true, hasGameServer: false });
  return Object.assign(calls, {
    /**
     * Call every frame: runs the fixed steps that are due. Give the game's own clock in milliseconds to pause the
     * world (a clock that stops) or slow it (one that runs slow); left out, it's the page's.
     */
    update(givenNowMs = typeof performance === "object" ? performance.now() : Date.now()) {
      if (typeof givenNowMs !== "number" || !Number.isFinite(givenNowMs)) refuse("bad_argument", "update takes the clock in milliseconds, or nothing.", "nowMs", "Leave it out, or give a number that only grows, like performance.now().");
      nowMs = givenNowMs;
      const currentTickIndex = Math.floor(nowMs / (tickDurationSec * 1000));
      if (lastTickIndex === null) lastTickIndex = currentTickIndex - 1;
      // After a long pause (a hidden tab) only the newest few steps run, never thousands at once.
      for (let tickIndex = Math.max(lastTickIndex + 1, currentTickIndex - 7); tickIndex <= currentTickIndex; tickIndex += 1) {
        opened.step({ tickIndex, tickDurationSec, isReplay: false, isInCharge: true, inputOf: (id) => inputs.get(id) ?? null });
        for (const [id, held] of inputs) if (held.jump || held.throw) inputs.set(id, { ...held, jump: false, throw: false });
        for (const [id, entity] of entities) {
          if (entity.entityKindName === "rules") continue;
          const isResting = opened.isResting(id);
          // A thing at rest is as it was: read once where it stopped, then nothing to read and nothing to blend.
          if (isResting && entity.isSettled) continue;
          entity.earlier = entity.isSettled ? (opened.read(id) ?? entity.later) : entity.later;
          entity.later = opened.read(id) ?? entity.later;
          entity.isSettled = isResting;
          if (isResting) entity.earlier = entity.later;
        }
        lastTickAtMs = nowMs;
      }
      lastTickIndex = Math.max(lastTickIndex, currentTickIndex);
    },
  });
}
