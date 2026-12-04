// Physics as a world on the online core (@zaisma/net's worldKind), and the same world played alone.
//
// The core does everything about sharing: who is the word on the world (the game server, or the host's game),
// every player's game running it ahead from its own input, going back and running again when the word differs,
// saying only what changed, and nothing at all while the world rests. This file gives the core the world to do it
// with: what a body, a character, a joint and the world's rules share, field by field, and how the simulation is
// added to, read, written and stepped (openWorld). Every place steps on exactly the numbers the wire carries
// (isStateOnSteps), so a player's game and the game server never drift apart between words. The rest is what a game
// calls (physicsCalls), the same alone and online.
import statement from "./piece.json.js";
import { camelName, openPiece, openSettings } from "../piece/index.js";
import { checkBody, checkId, checkJoint, refuse, rotationFromDeg, worldOf, MAXIMUM_BODY_COUNT, MAXIMUM_CHARACTER_COUNT, MAXIMUM_JOINT_COUNT, MAXIMUM_TRIANGLE_GROUP_NUMBER, MOTION_KINDS, WORLD_REACH_M } from "./declare.js";
import { physicsEngine } from "./engine.js";
import { defineCharacterKind, walkingCharacters } from "./characters.js";
import { createSimulation, turned } from "./simulation.js";

/** The one thing in every world that holds its rules: the settings every side must step by. */
const RULES_ID = "physics:rules";
/** The one thing that says which of the world's triangle groups are off (a door, a bridge), in a world whose meshes have them. */
const TRIANGLE_GROUPS_ID = "physics:triangle_groups";
const TRIANGLE_GROUP_FIELDS = [{ name: "offMaskNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 2 ** MAXIMUM_TRIANGLE_GROUP_NUMBER - 1 }];
const hasTriangleGroups = (world) => world.bodies.some((body) => body.shapes.some((shape) => shape.triangleGroupNumbers));
/** The piece's settings every side steps by, in the order they're sent. */
const BASE_SYNCED_SETTING_NAMES = ["gravityMPerSecPerSec", "bouncePct", "gripPct", "walkSpeedMPerSec", "jumpHeightM", "characterMassKg"];
const LISTENED_EVENT_NAMES = ["bodyAdded", "bodyRemoved", "characterAdded", "characterRemoved"];
const SET_BODY_KEYS = ["positionM", "rotationDeg", "velocityMPerSec", "spinRadPerSec", "motionKind", "collisionLayerName", "massKg"];
const SET_CHARACTER_KEYS = ["positionM", "velocityMPerSec", "facingYawRad", "collisionLayerName", "own"];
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
  // Which body it is in every side's simulation, so a joint and a seat can name it; and which of the world's kinds it's made as (0: declared with shapes of its own).
  { name: "bodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT },
  { name: "bodyKindNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 255 },
  // Which of the world's collision layers it's on, and how it moves now (moving, kinematic or fixed): a parked cart made fixed.
  { name: "layerNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 15, defaultValue: 1 },
  { name: "motionNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 2 },
  // A vehicle's steering, for drawing its wheels.
  { name: "steerNumber", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01, toleranceNumber: 0.2 },
  // How heavy it is now (0 for one that doesn't move): what rides in a cart's bed weighs on it.
  { name: "massKg", valueKind: "number", minimumNumber: 0, maximumNumber: 100_000, stepSizeNumber: 0.01 },
];
const CHARACTER_BASE_FIELDS = [
  place("x"),
  place("y"),
  place("z"),
  speed("velocityX"),
  speed("velocityY"),
  speed("velocityZ"),
  { name: "facingYawRad", valueKind: "angle", toleranceNumber: 0.05 },
  { name: "isGrounded", valueKind: "boolean" },
  { name: "airTickCount", valueKind: "integer", minimumNumber: 0, maximumNumber: 250 },
  // The body it rides in (its number and one more, 0 for none), and which of its seats.
  { name: "rideBodyNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: MAXIMUM_BODY_COUNT + 1 },
  { name: "seatIndex", valueKind: "integer", minimumNumber: 0, maximumNumber: 7 },
  { name: "layerNumber", valueKind: "integer", minimumNumber: 0, maximumNumber: 15, defaultValue: 2 },
];
const JOINT_FIELDS = [{ name: "isEnabled", valueKind: "boolean", defaultValue: true }];

/** A rules field for a setting, as its statement states it. */
const ruleFieldOf = (stated) => (stated.valueKind === "choice" ? { name: stated.name, valueKind: "choice", choices: stated.choices, defaultValue: stated.defaultValue } : { name: stated.name, valueKind: "number", minimumNumber: stated.minimumNumber, maximumNumber: stated.maximumNumber, stepSizeNumber: 0.001, defaultValue: stated.defaultValue });
const isSameRules = (names, first, second) => names.every((name) => (typeof first[name] === "number" ? Math.abs(first[name] - second[name]) < 1e-6 : first[name] === second[name]));

/** The world's numbers from the piece's settings: what the simulation steps by before a character kind turns them. */
function baseTuningOf(rules) {
  const gravityMPerSecPerSec = rules.gravityMPerSecPerSec;
  return {
    gravityMPerSecPerSec,
    bouncePct: rules.bouncePct,
    gripPct: rules.gripPct,
    linearDampingNumber: 0.05,
    angularDampingNumber: 0.2,
    characterMassKg: rules.characterMassKg,
    walkSpeedMPerSec: rules.walkSpeedMPerSec,
    // The speed that reaches jump_height_m against this gravity.
    jumpSpeedMPerSec: Math.sqrt(2 * Math.max(gravityMPerSecPerSec, 0.01) * rules.jumpHeightM),
  };
}

function pointOrRefuse(given, what, fix) {
  if (!given || !["x", "y", "z"].every((axis) => Number.isFinite(given[axis]))) refuse("bad_argument", `${what} isn't { x, y, z }.`, what, fix);
  return given;
}

/**
 * Everything one world needs that's the same wherever it's opened: the world, its character kind, the fields each
 * thing shares, and which settings every side steps by.
 */
function worldPlan(world, kind) {
  const kindSyncedNames = kind.syncedSettingNames ?? [];
  const baseStated = new Map(openSettings(statement).list().map((stated) => [stated.name, stated]));
  const kindStated = kind.settingsStatement ? new Map(openSettings(kind.settingsStatement).list().map((stated) => [stated.name, stated])) : new Map();
  const rulesFields = [...BASE_SYNCED_SETTING_NAMES.map((name) => ruleFieldOf(baseStated.get(name))), ...kindSyncedNames.map((name) => ruleFieldOf(kindStated.get(name)))];
  const defaultRules = Object.fromEntries(rulesFields.map((field) => [field.name, field.defaultValue]));
  // A field the kind keeps locally (isShared: false) is worked out by each step and never goes on the wire.
  const characterFields = characterFieldsOf(kind);
  return { world, kind, kindSyncedNames, rulesFields, ruleNames: rulesFields.map((field) => field.name), defaultRules, characterFields };
}

/**
 * Opens a world's simulation for whoever steps it: what the online core's worldKind calls open, and what a game
 * played alone steps itself. It answers how to add, remove, read, write and step the world, with the simulation
 * itself and the world's rules on it. Each step says whether this place is the word on the world now (isInCharge):
 * only there are things that fell out of the world put back (beforePutBack). isInChargeAtFirst is the best guess
 * before the first step.
 */
function openWorld({ plan, settings, kindSettings, ask, tell, tickDurationSec, isInChargeAtFirst, tracksTouches = false, readDataFile = null }) {
  const { world, kind, ruleNames, defaultRules } = plan;
  // The rules start as the word's own settings where this place is the word, and as declared (the pieces' defaults)
  // where it follows, until the word says otherwise: decided at the first step, when it's known which.
  let rules = null;
  let isTakingRoomRules = false;
  let isInCharge = isInChargeAtFirst;
  const tuningOf = (rulesNow) => (kind.tuning ? kind.tuning(baseTuningOf(rulesNow), rulesNow) : baseTuningOf(rulesNow));
  const opened = {
    /** The game's own state, for hooks to read: set by whoever opened the world. */
    roomState: () => null,
    /** This game's own character, in a player's game: set by whoever opened the world; null where the world is only run. */
    ownCharacterId: null,
    isStateOnSteps: true,
  };
  const ownRules = () => Object.fromEntries(ruleNames.map((name) => [name, BASE_SYNCED_SETTING_NAMES.includes(name) ? settings.get(name) : kindSettings.get(name)]));
  const simulation = createSimulation(physicsEngine(), world, { tickDurationSec, characterKind: kind, tuning: tuningOf({ ...defaultRules, ...ownRules() }), readDataFile, tracksTouches });
  /** Where each character started, to put it back when it falls out of the world. */
  const startOf = new Map();
  /** The kind of thing each id is: "body", "character", "joint" or "rules". */
  const kindOf = new Map();
  const fallen = [];

  function takeRules(next, isFromRoom) {
    rules = { ...next };
    simulation.setTuning(tuningOf(rules));
    if (!isFromRoom) return;
    // What the room steps by is what this side's settings show.
    isTakingRoomRules = true;
    try {
      settings.set(Object.fromEntries(BASE_SYNCED_SETTING_NAMES.map((name) => [name, rules[name]])));
      if (kindSettings && plan.kindSyncedNames.length) kindSettings.set(Object.fromEntries(plan.kindSyncedNames.map((name) => [name, rules[name]])));
    } catch {
      // Rules another version of the piece takes: stepped by, but not shown.
    } finally {
      isTakingRoomRules = false;
    }
  }
  const onOwnChange = ({ name }) => {
    if (!isTakingRoomRules && ruleNames.includes(name) && isInCharge) takeRules(ownRules(), false);
  };
  settings.onChange(onOwnChange);
  kindSettings?.onChange(onOwnChange);
  const decideRules = () => {
    if (rules) return;
    if (isInCharge) takeRules(ownRules(), false);
    else takeRules(defaultRules, true);
  };

  function putBack(position, id, isCharacter) {
    const answered = ask("beforePutBack", { ...position }, { id, isCharacter, roomState: opened.roomState() });
    return answered && ["x", "y", "z"].every((axis) => Number.isFinite(answered[axis])) ? { x: answered.x, y: answered.y, z: answered.z } : position;
  }

  Object.assign(opened, {
    simulation,
    world,
    plan,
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
        if (!isSameRules(ruleNames, state, defaultRules)) takeRules(state, true);
        return;
      }
      if (entity.entityKindName === "character") {
        if (simulation.characterIndexById.has(entity.id)) return;
        const feetM = { x: state.x, y: state.y - world.character.heightM / 2, z: state.z };
        const characterIndex = simulation.addCharacter(entity.id, feetM);
        startOf.set(entity.id, feetM);
        simulation.writeCharacter(characterIndex, state);
        retryJoints();
        return;
      }
      if (entity.entityKindName === "triangle_groups") {
        simulation.setOffTriangleGroups(state.offMaskNumber);
        return;
      }
      if (entity.entityKindName === "joint") {
        const declaration = world.joints.find((joint) => joint.id === entity.id) ?? (entity.entityData ? checkJoint({ ...entity.entityData, id: entity.id }, "joint") : null);
        if (declaration) pendingJoints.set(entity.id, { declaration, isEnabled: state.isEnabled });
        retryJoints();
        return;
      }
      let bodyIndex = simulation.bodyIndexById.get(entity.id);
      if (bodyIndex === undefined) {
        // One added while playing: made as the world's kind it names, with the number the word gave it.
        const bodyKind = world.bodyKinds[state.bodyKindNumber - 1];
        if (!bodyKind || simulation.bodies[state.bodyNumber]) return;
        bodyIndex = simulation.addBody(checkBody({ id: entity.id, bodyKindName: bodyKind.name }, "body", world.bodyKinds), state.bodyNumber);
      }
      simulation.writeBody(bodyIndex, state);
      retryJoints();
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
      } else if (entityKindName === "joint") {
        pendingJoints.delete(entityId);
        simulation.removeJoint(entityId);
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
        return characterIndex === undefined ? null : simulation.readCharacter(characterIndex);
      }
      if (entityKindName === "triangle_groups") return { offMaskNumber: simulation.offTriangleGroupMaskNumber() };
      if (entityKindName === "joint") {
        const isEnabled = simulation.joints.has(entityId) ? simulation.isJointEnabled(entityId) : pendingJoints.has(entityId) ? pendingJoints.get(entityId).isEnabled : null;
        if (isEnabled !== null) readJointEnabled.set(entityId, isEnabled);
        return isEnabled === null ? null : { isEnabled };
      }
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      if (bodyIndex === undefined) return null;
      return { ...simulation.readBody(bodyIndex), bodyNumber: bodyIndex, bodyKindNumber: simulation.bodies[bodyIndex].declaration.bodyKindNumber };
    },
    write(entityId, state, writeInfo) {
      const entityKindName = kindOf.get(entityId);
      if (entityKindName === "rules") {
        if (!rules || !isSameRules(ruleNames, state, rules)) takeRules(state, true);
      } else if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        if (characterIndex !== undefined) simulation.writeCharacter(characterIndex, state, writeInfo.isResting);
      } else if (entityKindName === "triangle_groups") {
        simulation.setOffTriangleGroups(state.offMaskNumber);
      } else if (entityKindName === "joint") {
        if (simulation.joints.has(entityId)) simulation.setJointEnabled(entityId, state.isEnabled);
        else if (pendingJoints.has(entityId)) pendingJoints.get(entityId).isEnabled = state.isEnabled;
      } else {
        const bodyIndex = simulation.bodyIndexById.get(entityId);
        if (bodyIndex !== undefined) simulation.writeBody(bodyIndex, state, writeInfo.isResting);
      }
    },
    /**
     * Whose time a thing is drawn in: a body only other players hold, push or ride is drawn with the first of them,
     * so it sits in their hands, against them or under them. One this game's own character holds, pushes or rides too
     * stays with that character, run ahead.
     */
    drawnWith(entityId) {
      if (kindOf.get(entityId) !== "body") return null;
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      if (bodyIndex === undefined) return null;
      const kindAnswer = kind.drawnWith?.(bodyIndex, opened.ownCharacterId, simulation.stepTools);
      if (kindAnswer === null) return null;
      let otherId = kindAnswer ?? null;
      for (const character of simulation.characters) {
        if (character?.rideBodyIndex !== bodyIndex) continue;
        if (character.id === opened.ownCharacterId) return null;
        otherId ??= character.id;
      }
      for (const characterIndex of simulation.touchingCharacterIndexes(bodyIndex)) {
        const characterId = simulation.characters[characterIndex].id;
        if (characterId === opened.ownCharacterId) return null;
        otherId ??= characterId;
      }
      return otherId;
    },
    isResting(entityId) {
      const entityKindName = kindOf.get(entityId);
      // The rules are read every step: a change of them is the word's to say at once.
      if (entityKindName === "rules") return false;
      // Groups change only when the game switches one, which the core already knows.
      if (entityKindName === "triangle_groups") return true;
      // A joint rests until a step ties or lets it go (setJoint from a character kind's step).
      if (entityKindName === "joint") return !simulation.joints.has(entityId) || readJointEnabled.get(entityId) === simulation.isJointEnabled(entityId);
      if (entityKindName === "character") {
        const characterIndex = simulation.characterIndexById.get(entityId);
        return characterIndex !== undefined && simulation.isCharacterResting(characterIndex);
      }
      const bodyIndex = simulation.bodyIndexById.get(entityId);
      return bodyIndex !== undefined && simulation.isBodyResting(bodyIndex);
    },
    step({ tickIndex, isReplay, inputOf, isInCharge: isInChargeNow, emit }) {
      isInCharge = isInChargeNow;
      decideRules();
      simulation.step({ tickIndex, isReplay, isInCharge, inputOf, emit: emit ?? (() => {}), roomState: opened.roomState, ask, tell });
      const hits = simulation.takeHits();
      // A step run again already happened: no sound, no hook, twice.
      if (!isReplay) {
        for (const hit of hits) {
          tell("bodyHit", { bodyId: simulation.bodies[hit.bodyIndex]?.declaration.id ?? null, otherBodyId: hit.otherBodyIndex >= 0 ? (simulation.bodies[hit.otherBodyIndex]?.declaration.id ?? null) : null, otherCharacterId: hit.otherCharacterIndex >= 0 ? (simulation.characters[hit.otherCharacterIndex]?.id ?? null) : null, speedMPerSec: hit.speedMPerSec });
        }
      }
      if (!isInCharge) return;
      // Where the world is run, anything that fell out of it goes back to where it started.
      for (const character of simulation.characters) {
        if (!character || character.isWaiting) continue;
        const fields = simulation.readCharacter(character.index);
        if (fields.y >= world.fallOutHeightM) continue;
        const backM = putBack(startOf.get(character.id) ?? world.startPositionsM[0], character.id, true);
        simulation.writeCharacter(character.index, { ...fields, x: backM.x, y: backM.y + world.character.heightM / 2, z: backM.z, velocityX: 0, velocityY: 0, velocityZ: 0, isGrounded: false, airTickCount: 0, rideBodyNumber: 0, seatIndex: 0, ...startFieldsOf(kind, simulation.stepTools) });
      }
      simulation.forEachAwakeBody((bodyIndex) => {
        if (simulation.readBody(bodyIndex).y < world.fallOutHeightM) fallen.push(bodyIndex);
      });
      for (const bodyIndex of fallen.splice(0)) {
        const declaration = simulation.bodies[bodyIndex].declaration;
        const backM = putBack(declaration.positionM, declaration.id, false);
        kind.onBodyRemoved?.(bodyIndex, simulation.stepTools);
        simulation.writeBody(bodyIndex, { ...simulation.readBody(bodyIndex), x: backM.x, y: backM.y, z: backM.z, rotation: declaration.rotation, velocityX: 0, velocityY: 0, velocityZ: 0, spinX: 0, spinY: 0, spinZ: 0 });
      }
    },
    close() {
      simulation.dispose();
    },
  });
  /** Joints whose ends aren't here yet (a character that hasn't arrived): made as soon as they are. */
  const pendingJoints = new Map();
  /** Whether each joint held when it was last read: one that changed since doesn't rest. */
  const readJointEnabled = new Map();
  function retryJoints() {
    for (const [jointId, pending] of pendingJoints) {
      if (simulation.addJoint(pending.declaration, pending.isEnabled)) pendingJoints.delete(jointId);
    }
  }
  for (const body of world.bodies) if (body.motionKind !== "fixed") kindOf.set(body.id, "body");
  return opened;
}

/** What the online core's worldKind is declared with for a world, but for open. */
function worldFields(plan) {
  const { world } = plan;
  return {
    entityKinds: {
      // A character first: a thing added with no kind named is one.
      character: { stateFields: plan.characterFields, hasInput: true },
      body: { stateFields: BODY_FIELDS },
      joint: { stateFields: JOINT_FIELDS },
      rules: { stateFields: plan.rulesFields },
      ...(hasTriangleGroups(world) ? { triangle_groups: { stateFields: TRIANGLE_GROUP_FIELDS } } : {}),
    },
    inputFields: plan.kind.inputFields,
    // The bodies that move, the joints, and the rules as the pieces have them: the same in every game, so nothing of
    // them is sent until it changes.
    entities: [
      { id: RULES_ID, entityKindName: "rules", state: { ...plan.defaultRules } },
      ...world.bodies.flatMap((body, bodyIndex) => (body.motionKind !== "fixed" ? [{ id: body.id, entityKindName: "body", state: declaredBodyFields(body, bodyIndex, body.bodyKindNumber, world) }] : [])),
      ...world.joints.map((joint) => ({ id: joint.id, entityKindName: "joint", state: { isEnabled: true } })),
      ...(hasTriangleGroups(world) ? [{ id: TRIANGLE_GROUPS_ID, entityKindName: "triangle_groups", state: { offMaskNumber: 0 } }] : []),
    ],
  };
}

/** A body as declared, as its fields. */
function declaredBodyFields(checked, bodyNumber, bodyKindNumber, world) {
  return {
    x: checked.positionM.x,
    y: checked.positionM.y,
    z: checked.positionM.z,
    rotation: checked.rotation,
    velocityX: 0,
    velocityY: 0,
    velocityZ: 0,
    spinX: 0,
    spinY: 0,
    spinZ: 0,
    bodyNumber,
    bodyKindNumber,
    layerNumber: world.collisionLayers.findIndex((layer) => layer.name === checked.collisionLayerName),
    motionNumber: MOTION_KINDS.indexOf(checked.motionKind),
    steerNumber: 0,
    massKg: checked.massKg ?? 0,
  };
}

/** Where the next character starts, as a character's fields: each takes the next of the world's start places, round again. */
function startStates(world) {
  let startCount = 0;
  return () => {
    const feetM = world.startPositionsM[startCount % world.startPositionsM.length];
    startCount += 1;
    return { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z, layerNumber: world.collisionLayers.findIndex((layer) => layer.name === "character") };
  };
}

/** A body added while playing, checked: one of the world's kinds of body, somewhere. */
function checkAddedBody(world, declaration) {
  if (declaration === null || typeof declaration !== "object" || declaration.bodyKindName === undefined) {
    refuse("bad_body", "A body added while playing names one of the world's bodyKinds.", "body.bodyKindName", `Declare what it's made of in the world's bodyKinds, and add it as { id, bodyKindName, positionM }${world.bodyKinds.length ? `: this world has ${world.bodyKinds.map((bodyKind) => bodyKind.name).join(", ")}` : ""}. Every player's game then knows how to make it.`);
  }
  // How it moves from the start: a building piece placed fixed on a plot, never moving first.
  const { motionKind, ...rest } = declaration;
  if (motionKind !== undefined && !MOTION_KINDS.includes(motionKind)) refuse("bad_body", `body.motionKind is ${JSON.stringify(motionKind)}.`, "body.motionKind", `Use: ${MOTION_KINDS.join(", ")}; or leave it out for a body that moves.`);
  return { ...checkBody(rest, "body", world.bodyKinds), startMotionKind: motionKind ?? "moving" };
}

const layerNumberOf = (world, layerName, what) => {
  const layerNumber = world.collisionLayers.findIndex((layer) => layer.name === layerName);
  if (layerNumber < 0 || layerName === "riding") refuse("bad_argument", `${what} is ${JSON.stringify(layerName)}.`, what, `Use one of the world's collisionLayers: ${world.collisionLayers.filter((layer) => layer.name !== "riding").map((layer) => layer.name).join(", ")}.`);
  return layerNumber;
};

/** What setBody was given, as the body's fields. */
function bodyChanges(world, changes) {
  for (const key of Object.keys(changes ?? {})) if (!SET_BODY_KEYS.includes(key)) refuse("unknown_argument", `setBody has no "${key}".`, key, `It takes: ${SET_BODY_KEYS.join(", ")}.`);
  const fields = {};
  const { positionM, rotationDeg, velocityMPerSec, spinRadPerSec, motionKind, collisionLayerName } = changes ?? {};
  if (positionM !== undefined) Object.assign(fields, { x: pointOrRefuse(positionM, "positionM", "Give three numbers: x, y and z.").x, y: positionM.y, z: positionM.z });
  if (rotationDeg !== undefined) fields.rotation = rotationFromDeg(pointOrRefuse(rotationDeg, "rotationDeg", "Give the turn about each axis in degrees."));
  if (velocityMPerSec !== undefined) Object.assign(fields, { velocityX: pointOrRefuse(velocityMPerSec, "velocityMPerSec", "Give three numbers: x, y and z.").x, velocityY: velocityMPerSec.y, velocityZ: velocityMPerSec.z });
  if (spinRadPerSec !== undefined) Object.assign(fields, { spinX: pointOrRefuse(spinRadPerSec, "spinRadPerSec", "Give three numbers: x, y and z.").x, spinY: spinRadPerSec.y, spinZ: spinRadPerSec.z });
  if (motionKind !== undefined) {
    if (!MOTION_KINDS.includes(motionKind)) refuse("bad_argument", `motionKind is ${JSON.stringify(motionKind)}.`, "motionKind", `Use: ${MOTION_KINDS.join(", ")}.`);
    fields.motionNumber = MOTION_KINDS.indexOf(motionKind);
  }
  if (collisionLayerName !== undefined) fields.layerNumber = layerNumberOf(world, collisionLayerName, "collisionLayerName");
  if (changes?.massKg !== undefined) {
    if (!Number.isFinite(changes.massKg) || changes.massKg < 0.01 || changes.massKg > 100_000) refuse("bad_argument", `massKg is ${JSON.stringify(changes.massKg)}.`, "massKg", "Give how heavy it is now in kilograms, from 0.01 to 100000.");
    // On the wire's grain, so every side weighs it the same.
    fields.massKg = Math.round(changes.massKg * 100) / 100;
  }
  return fields;
}

/** A body as a simulation has it now, or null. */
function bodyStateOf(simulation, bodyId) {
  const bodyIndex = simulation?.bodyIndexById.get(bodyId);
  if (bodyIndex === undefined) return null;
  const fields = simulation.readBody(bodyIndex);
  const body = simulation.bodies[bodyIndex];
  return {
    positionM: { x: fields.x, y: fields.y, z: fields.z },
    rotation: fields.rotation,
    velocityMPerSec: { x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ },
    spinRadPerSec: { x: fields.spinX, y: fields.spinY, z: fields.spinZ },
    motionKind: MOTION_KINDS[body.motionIndex],
    collisionLayerName: simulation.world.collisionLayers[body.layerIndex].name,
    massKg: body.massKg ?? null,
    isResting: simulation.isBodyResting(bodyIndex),
    riderCharacterIds: simulation.characters.filter((character) => character?.rideBodyIndex === bodyIndex).map((character) => character.id),
  };
}

const isFixedBody = (world, bodyId) => world.bodies.some((body) => body.id === bodyId && body.motionKind === "fixed");
const unknownBody = (bodyId) => refuse("unknown_body", `There's no body ${JSON.stringify(bodyId)} in this world.`, "bodyId", "Give the id of a body in bodyIds(): one the world declares, or one added with addBody.");
const unknownCharacter = (characterId) => refuse("unknown_character", `There's no character ${JSON.stringify(characterId)} here.`, "characterId", "Give the id of a character in characterIds(): a player's has the player's id.");

/** A character kind's own fields as a character starts with them: the ones on the wire, since each game sets its local ones (isShared: false) itself. */
function startFieldsOf(kind, tools) {
  const fields = { ...kind.readOwn({ own: kind.startOwn(tools) }, tools) };
  for (const field of kind.stateFields) if (field.isShared === false) delete fields[field.name];
  return fields;
}

/** A character's fields as a drawing reads them. */
function characterView(world, simulation, fields, characterId) {
  const rideIndex = (fields.rideBodyNumber ?? 0) - 1;
  return {
    characterId,
    positionM: { x: fields.x, y: fields.y - world.character.heightM / 2, z: fields.z },
    facingYawRad: fields.facingYawRad,
    velocityMPerSec: { x: fields.velocityX, y: fields.velocityY, z: fields.velocityZ },
    speedMPerSec: Math.hypot(fields.velocityX, fields.velocityZ),
    riseSpeedMPerSec: fields.velocityY,
    isOnGround: fields.isGrounded,
    rideBodyId: rideIndex >= 0 ? (simulation?.bodies[rideIndex]?.declaration.id ?? null) : null,
    seatIndex: rideIndex >= 0 ? fields.seatIndex : null,
    collisionLayerName: world.collisionLayers[fields.layerNumber]?.name ?? "character",
  };
}

/** Every field a character of a kind shares: the piece's own, then the kind's that go on the wire. */
export const characterFieldsOf = (kind) => [...CHARACTER_BASE_FIELDS, ...kind.stateFields.filter((field) => field.isShared !== false).map(({ isShared, ...field }) => field)];

/** A character's fields as a drawing reads them, with its kind's own: for characters over a level. */
export const characterViewOf = (world, kind, fields, characterId, simulation) => ({ ...characterView(world, simulation, fields, characterId), own: ownOf({ kind }, fields, simulation, characterId) });

/** The world's numbers from a piece's settings as they are, turned by a kind's own: for characters over a level, where every side declares the same settings. */
export const levelTuningOf = (kind, settings) => {
  const rules = Object.fromEntries(BASE_SYNCED_SETTING_NAMES.map((name) => [name, settings.get(name)]));
  return kind.tuning ? kind.tuning(baseTuningOf(rules), rules) : baseTuningOf(rules);
};

/** The queries a game asks of a simulation it reaches by simulationNow. */
export const queriesOver = (simulationNow) => queryCalls(simulationNow);

/** The kind's own fields from a character's fields. */
const ownOf = (plan, fields, simulation = null, characterId = null) => {
  const localOwn = simulation ? simulation.characters[simulation.characterIndexById.get(characterId)]?.own : null;
  return Object.fromEntries(plan.kind.stateFields.map((field) => [field.name, field.isShared === false ? (localOwn?.[field.name] ?? null) : fields[field.name]]));
};

/** A query's request, checked: the points and lengths a ray, a ball's sweep or an overlap takes. */
function checkQuery(given, keys, what) {
  if (given === null || typeof given !== "object") refuse("bad_argument", `${what} takes an object.`, what, `Give { ${keys.join(", ")} }.`);
  for (const key of Object.keys(given)) if (![...keys, "collisionLayerNames", "excludedId"].includes(key)) refuse("unknown_argument", `${what} has no "${key}".`, key, `It takes: ${keys.join(", ")}, collisionLayerNames, excludedId.`);
  for (const key of keys) {
    if (key.endsWith("M") && typeof given[key] === "object") pointOrRefuse(given[key], key, "Give three numbers: x, y and z, in metres.");
    else if (!Number.isFinite(given[key]) || given[key] < 0) refuse("bad_argument", `${key} is ${JSON.stringify(given[key])}.`, key, "Give a length in metres from 0.");
  }
  return given;
}

/** The queries a game asks of a world: the same alone, in a player's game and on a game server. */
/** A query's isStoppedAtPenetration and rotation, checked: what a shape's cast and overlap take beside their points. */
function shapeQueryOf(request, keys, what) {
  const { isStoppedAtPenetration, rotation, marginM, ...rest } = request ?? {};
  if (isStoppedAtPenetration !== undefined && typeof isStoppedAtPenetration !== "boolean") refuse("bad_argument", "isStoppedAtPenetration isn't true or false.", "isStoppedAtPenetration", "Give false to pass out of what the shape starts touching (a camera pressed to a wall), or leave it out.");
  if (rotation !== undefined && !(rotation && ["x", "y", "z", "w"].every((part) => Number.isFinite(rotation[part])))) refuse("bad_argument", "rotation isn't { x, y, z, w }.", "rotation", "Give the turn as the engine and three.js hold it (a quaternion), or leave it out for standing up.");
  if (marginM !== undefined && !(Number.isFinite(marginM) && marginM >= 0 && marginM <= 1)) refuse("bad_argument", `marginM is ${JSON.stringify(marginM)}.`, "marginM", "Give how near counts as touching, 0 to 1 m, or leave it out.");
  return { ...checkQuery(rest, keys, what), ...(isStoppedAtPenetration === undefined ? {} : { isStoppedAtPenetration }), ...(rotation === undefined ? {} : { rotation }), ...(marginM === undefined ? {} : { marginM }) };
}

function queryCalls(simulationNow) {
  const checkInto = (into) => {
    if (into !== undefined && into !== null && typeof into !== "object") refuse("bad_argument", "into isn't an object.", "into", "Give an object of your own to write the hit into (kept and reused), or leave it out for a new one.");
    return into ?? null;
  };
  return {
    /** The first thing a ray meets: { bodyId, characterId, pointM, normal, distanceM }, or null. With into, written there instead of a new object. */
    castRay: (request, into) => simulationNow()?.castRay(checkQuery(request, ["fromM", "directionM", "maximumDistanceM"], "castRay"), checkInto(into)) ?? null,
    /** The first thing a ball meets moving along a direction, or null. */
    castBall: (request, into) => simulationNow()?.castBall(shapeQueryOf(request, ["fromM", "radiusM", "directionM", "maximumDistanceM"], "castBall"), checkInto(into)) ?? null,
    /** The first thing a capsule (standing up, or turned by rotation) meets moving along a direction, or null. */
    castCapsule: (request, into) => simulationNow()?.castCapsule(shapeQueryOf(request, ["fromM", "radiusM", "heightM", "directionM", "maximumDistanceM"], "castCapsule"), checkInto(into)) ?? null,
    /** Where a capsule touches the world: [{ bodyId, characterId, pointM, normal, depthM }], to push out of walls by. */
    overlapCapsule: (request) => simulationNow()?.overlapCapsule(shapeQueryOf(request, ["centerM", "radiusM", "heightM"], "overlapCapsule")) ?? [],
    /** Everything a ball overlaps: [{ bodyId, characterId }]. */
    overlapBall: (request) => simulationNow()?.overlapBall(checkQuery(request, ["centerM", "radiusM"], "overlapBall")) ?? [],
  };
}

/**
 * What a game calls on a world in play, alone or online, over the few calls both have: things is the world as the
 * online core's World gives it (ids, has, entityKindName, state, drawn, add, remove, set, setInput, on, simulation),
 * and the rest says who this game is in it.
 */
function physicsCalls({ plan, settings, hooks, things, ownCharacterId, isInCharge, isReady, hasGameServer }) {
  const { world, kind } = plan;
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
  const shared = sharedCalls({ plan, things, simulationNow, inChargeOf: inCharge });

  const calls = {
    settings,
    hooks,
    world,
    /** The character kind's own settings (a piece built on physics, like @zaisma/physics-party's feel), or null. */
    characterSettings: kind.settings ?? null,
    /** The character kind's own hooks, or null. */
    characterHooks: kind.hooks ?? null,
    /** Whether this game runs the world: alone, or as the room's host on the relay. */
    get isInCharge() {
      return isInCharge();
    },
    /** Whether the world is here yet: at once alone or in charge, else once the room has said how it is. */
    get isReady() {
      return isReady();
    },
    ownCharacterId,
    ...shared,
    ...queryCalls(simulationNow),
    /** A body's declaration, checked: its shapes and sizes, to build what's drawn from. */
    bodyDeclaration(bodyId) {
      const simulation = simulationNow();
      if (simulation) return simulation.bodies[simulation.bodyIndexById.get(bodyId)]?.declaration ?? null;
      return world.bodies.find((body) => body.id === bodyId) ?? null;
    },
    /** Where to draw a body this frame: { positionM, rotation, steerNumber }. null for a body that isn't here. */
    drawnBody(bodyId) {
      const drawn = drawnOf(bodyId);
      return drawn ? { positionM: { x: drawn.x, y: drawn.y, z: drawn.z }, rotation: { ...drawn.rotation }, steerNumber: drawn.steerNumber ?? 0, wheels: simulationNow()?.wheelStates(bodyId) ?? [] } : null;
    },
    /** Puts a three.js object (anything with position.set and quaternion.set) where a body is drawn this frame. */
    applyTo(object3d, bodyId) {
      const drawn = drawnOf(bodyId);
      if (!drawn) return false;
      object3d.position.set(drawn.x, drawn.y, drawn.z);
      object3d.quaternion.set(drawn.rotation.x, drawn.rotation.y, drawn.rotation.z, drawn.rotation.w);
      return true;
    },
    /** This player's input from now on, or with { characterId } a bot's this game moves. Only the fields given change. */
    setInput(given, setOptions = {}) {
      if (setOptions === null || typeof setOptions !== "object" || Object.keys(setOptions).some((key) => key !== "characterId")) refuse("unknown_argument", "setInput's options are { characterId }.", "setOptions", "Leave them out for this player's own character.");
      const characterId = setOptions.characterId ?? ownCharacterId;
      return Boolean(characterId === ownCharacterId ? things.setInput(given) : things.setInput(given, characterId));
    },
    /** Where and how to draw a character this frame: its feet, facing, speed, footing, what it rides, and its kind's own fields. */
    drawnCharacter(characterId) {
      const drawn = isCharacter(characterId) ? things.drawn(characterId) : null;
      if (!drawn) return null;
      const view = { ...characterView(world, simulationNow(), drawn, characterId), own: ownOf(plan, drawn, simulationNow(), characterId) };
      return kind.drawnCharacter ? kind.drawnCharacter(view, drawn, { things, simulation: simulationNow(), world }) : view;
    },
    /** Lays the ground near a place, though nothing moves there: under a camera looking past, before a query far off. */
    keepGroundNear(pointM) {
      pointOrRefuse(pointM, "pointM", "Give a place in metres.");
      simulationNow()?.keepGroundNear(pointM);
    },
    /** Hears "bodyAdded", "bodyRemoved", "characterAdded" or "characterRemoved": listener(id). Answers a function that stops listening. */
    on(eventName, listener) {
      if (!LISTENED_EVENT_NAMES.includes(eventName)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", `Listen for: ${LISTENED_EVENT_NAMES.join(", ")}.`);
      if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (id) => { ... }.");
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
  };
  return kind.calls ? kind.calls(calls, { things, simulationNow, inCharge, world, ownCharacterId }) : calls;
}

/**
 * The calls that change the world, the same where it's run in a player's game (on the relay, or alone) and on a game
 * server: bodies, characters, joints and seats. inChargeOf(what) answers the world's calls where this place may
 * change it (refusing, or null, where it may not).
 */
function sharedCalls({ plan, things, simulationNow, inChargeOf }) {
  const { world, kind } = plan;
  const isBody = (bodyId) => things.entityKindName(bodyId) === "body";
  const isCharacter = (characterId) => things.entityKindName(characterId) === "character";
  const isJoint = (jointId) => things.entityKindName(jointId) === "joint";
  // Every thing in play, declared ones included: an id freed by a removal may be used again, even in the same step.
  const ids = () => new Set(things.ids());
  return {
    bodyIds: () => [...world.bodies.filter((body) => body.motionKind === "fixed").map((body) => body.id), ...things.ids("body")],
    hasBody: (bodyId) => isBody(bodyId) || isFixedBody(world, bodyId),
    /** A body as this world has it now. */
    bodyState: (bodyId) => bodyStateOf(simulationNow(), bodyId),
    /** Adds a body of one of the world's bodyKinds. */
    addBody(declaration) {
      const running = inChargeOf("bodies are added");
      const checked = checkAddedBody(world, declaration);
      if (!running || ids().has(checked.id)) return false;
      if (things.ids("body").length >= MAXIMUM_BODY_COUNT) refuse("too_many_bodies", `A world holds at most ${MAXIMUM_BODY_COUNT} bodies.`, "body", "Remove bodies nobody needs.");
      return Boolean(running.add(checked.id, { entityKindName: "body", state: { ...declaredBodyFields(checked, things.simulation.freeBodyNumber(), checked.bodyKindNumber, world), motionNumber: MOTION_KINDS.indexOf(checked.startMotionKind) } }));
    },
    removeBody: (bodyId) => Boolean(inChargeOf("bodies are removed") && isBody(bodyId) && things.remove(bodyId)),
    /** Sets a body's place, rotation, speed or spin at once (a teleport), how it moves (motionKind), or its collision layer. */
    setBody(bodyId, changes) {
      const running = inChargeOf("bodies are set");
      const fields = bodyChanges(world, changes);
      if (!isBody(bodyId)) return world.bodies.some((body) => body.id === bodyId) ? false : unknownBody(bodyId);
      const isMoved = ["x", "y", "z", "rotation"].some((name) => name in fields);
      return Boolean(running && running.set(bodyId, fields, { isTeleport: isMoved }));
    },
    pushBody(bodyId, pushMPerSec) {
      pointOrRefuse(pushMPerSec, "pushMPerSec", "Give the change of speed in metres a second along each axis.");
      const running = inChargeOf("bodies are pushed");
      const state = running && isBody(bodyId) ? things.state(bodyId) : null;
      return Boolean(state && running.set(bodyId, { velocityX: state.velocityX + pushMPerSec.x, velocityY: state.velocityY + pushMPerSec.y, velocityZ: state.velocityZ + pushMPerSec.z }, { isTeleport: false }));
    },
    characterIds: () => things.ids("character"),
    hasCharacter: isCharacter,
    /** A character as this world has it now: where, how fast, facing where, standing or not, riding what, and its kind's own fields. */
    characterState(characterId) {
      if (!isCharacter(characterId)) return null;
      const fields = things.state(characterId);
      return { ...characterView(world, simulationNow(), fields, characterId), own: ownOf(plan, fields, simulationNow(), characterId) };
    },
    addCharacter(characterId, addOptions = {}) {
      checkId(characterId, "bad_character_id", "characterId");
      const running = inChargeOf("characters are added");
      if (!running || things.has(characterId)) return false;
      if (things.ids("character").length >= MAXIMUM_CHARACTER_COUNT) refuse("too_many_characters", `A world holds at most ${MAXIMUM_CHARACTER_COUNT} characters.`, "characterId", "Remove characters nobody needs.");
      const feetM = addOptions?.positionM === undefined ? null : pointOrRefuse(addOptions.positionM, "positionM", "Give where its feet stand, in metres.");
      return Boolean(running.add(characterId, { entityKindName: "character", ...(feetM ? { state: { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z } } : {}) }));
    },
    removeCharacter: (characterId) => Boolean(inChargeOf("characters are removed") && isCharacter(characterId) && things.remove(characterId)),
    /** Sets a character at once: its feet's place (a teleport), its speed, facing, collision layer, or its kind's own fields. */
    setCharacter(characterId, changes) {
      const running = inChargeOf("characters are set");
      for (const key of Object.keys(changes ?? {})) if (!SET_CHARACTER_KEYS.includes(key)) refuse("unknown_argument", `setCharacter has no "${key}".`, key, `It takes: ${SET_CHARACTER_KEYS.join(", ")}.`);
      if (!isCharacter(characterId)) unknownCharacter(characterId);
      const fields = {};
      if (changes?.positionM !== undefined) {
        const feetM = pointOrRefuse(changes.positionM, "positionM", "Give where its feet stand, in metres.");
        Object.assign(fields, { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z, velocityX: 0, velocityY: 0, velocityZ: 0, isGrounded: false, airTickCount: 0, rideBodyNumber: 0, seatIndex: 0, ...startFieldsOf(kind, simulationNow()?.stepTools) });
      }
      if (changes?.velocityMPerSec !== undefined) Object.assign(fields, { velocityX: pointOrRefuse(changes.velocityMPerSec, "velocityMPerSec", "Give three numbers: x, y and z.").x, velocityY: changes.velocityMPerSec.y, velocityZ: changes.velocityMPerSec.z });
      if (changes?.facingYawRad !== undefined) fields.facingYawRad = changes.facingYawRad;
      if (changes?.collisionLayerName !== undefined) fields.layerNumber = layerNumberOf(world, changes.collisionLayerName, "collisionLayerName");
      if (changes?.own !== undefined) {
        if (changes.own === null || typeof changes.own !== "object") refuse("bad_argument", "own isn't an object of the character kind's fields.", "own", `Give some of: ${kind.stateFields.map((field) => field.name).join(", ") || "(this kind has none)"}.`);
        for (const [name, ownValue] of Object.entries(changes.own)) {
          if (!kind.stateFields.some((field) => field.name === name)) refuse("bad_argument", `The character kind has no field "${name}".`, `own.${name}`, `Its fields: ${kind.stateFields.map((field) => field.name).join(", ") || "none"}.`);
          fields[name] = ownValue;
        }
      }
      return Boolean(running && running.set(characterId, fields, { isTeleport: changes?.positionM !== undefined }));
    },
    /** Puts a character in a seat of a body (the first seat drives what has wheels), or with bodyId null lets it out where it is. */
    seatCharacter(characterId, bodyId, seatIndex = 0) {
      const running = inChargeOf("characters are seated");
      if (!isCharacter(characterId)) unknownCharacter(characterId);
      if (bodyId === null) return Boolean(running && running.set(characterId, { rideBodyNumber: 0, seatIndex: 0 }, { isTeleport: false }));
      if (!isBody(bodyId)) unknownBody(bodyId);
      const simulation = simulationNow();
      const bodyIndex = simulation?.bodyIndexById.get(bodyId);
      const seats = simulation?.bodies[bodyIndex]?.declaration.seats ?? [];
      if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= seats.length) refuse("bad_argument", `seatIndex is ${JSON.stringify(seatIndex)}.`, "seatIndex", seats.length ? `Give a seat from 0 to ${seats.length - 1}: the body's kind declares ${seats.length}.` : "Give the body's kind seats first.");
      if (simulation.characters.some((character) => character && character.id !== characterId && character.rideBodyIndex === bodyIndex && character.seatIndex === seatIndex)) return false;
      // Into the seat at once, as a teleport: its player's game doesn't ease it there across (and through) the vehicle.
      return Boolean(running && running.set(characterId, { rideBodyNumber: bodyIndex + 1, seatIndex }, { isTeleport: true }));
    },
    jointIds: () => [...things.ids("joint")],
    /** Adds a joint while playing: two bodies (or a body and a character, or a body and the world) held together. */
    addJoint(declaration) {
      const running = inChargeOf("joints are added");
      const checked = checkJoint(declaration, "joint", (id) => isBody(id) || isCharacter(id));
      if (!running || ids().has(checked.id)) return false;
      if (things.ids("joint").length >= MAXIMUM_JOINT_COUNT) refuse("too_many_joints", `A world holds at most ${MAXIMUM_JOINT_COUNT} joints.`, "joint", "Remove joints nobody needs.");
      const { id, ...entityData } = declaration;
      return Boolean(running.add(checked.id, { entityKindName: "joint", state: { isEnabled: true }, entityData }));
    },
    removeJoint: (jointId) => Boolean(inChargeOf("joints are removed") && isJoint(jointId) && things.remove(jointId)),
    /** Lets a joint go, or holds again (a cart's handles let go and taken). */
    setJoint(jointId, changes) {
      const running = inChargeOf("joints are set");
      for (const key of Object.keys(changes ?? {})) if (key !== "isEnabled") refuse("unknown_argument", `setJoint has no "${key}".`, key, "It takes: isEnabled.");
      if (typeof changes?.isEnabled !== "boolean") refuse("bad_argument", "setJoint takes { isEnabled }.", "isEnabled", "Give true to hold, false to let go.");
      if (!isJoint(jointId)) refuse("unknown_joint", `There's no joint ${JSON.stringify(jointId)} here.`, "jointId", "Give the id of a joint in jointIds().");
      return Boolean(running && running.set(jointId, { isEnabled: changes.isEnabled }, { isTeleport: false }));
    },
    isJointEnabled: (jointId) => (isJoint(jointId) ? Boolean(things.state(jointId)?.isEnabled) : false),
    /** Switches one of the world's triangle groups on or off for everyone (a door that opens, a bridge that falls), 1 to 31. */
    setTriangleGroup(groupNumber, isEnabled) {
      const running = inChargeOf("triangle groups are switched");
      if (!Number.isInteger(groupNumber) || groupNumber < 1 || groupNumber > MAXIMUM_TRIANGLE_GROUP_NUMBER) refuse("bad_argument", `groupNumber is ${JSON.stringify(groupNumber)}.`, "groupNumber", `Give a group from 1 to ${MAXIMUM_TRIANGLE_GROUP_NUMBER}, as the mesh's triangleGroupNumbers number it.`);
      if (typeof isEnabled !== "boolean") refuse("bad_argument", "setTriangleGroup takes the group and true or false.", "isEnabled", "Give true to have its triangles there, false to take them away.");
      if (!hasTriangleGroups(world)) refuse("no_triangle_groups", "This world's meshes have no triangleGroupNumbers.", "groupNumber", "Give a mesh triangleGroupNumbers in the world's declaration, in the game and on its game server.");
      const maskNumber = things.state(TRIANGLE_GROUPS_ID)?.offMaskNumber ?? 0;
      const bitNumber = 1 << (groupNumber - 1);
      return Boolean(running && running.set(TRIANGLE_GROUPS_ID, { offMaskNumber: isEnabled ? maskNumber & ~bitNumber : maskNumber | bitNumber }, { isTeleport: false }));
    },
    /** Whether a triangle group is there now. */
    isTriangleGroupEnabled: (groupNumber) => !((things.state(TRIANGLE_GROUPS_ID)?.offMaskNumber ?? 0) & (1 << (groupNumber - 1))),
  };
}

/** The character kind a world is given, checked: the piece's own walk unless the game gives its own. */
const kindOf = (characters) => (characters === undefined ? walkingCharacters() : defineCharacterKind(characters));

/**
 * Answers physicsKind for one side's online core (its worldKind, from index.js in a game and server.js on a game
 * server). physicsKind(world, { settings, hooks, characters }) is shared physics for a world: a kind of sync for
 * createNet(room).use and defineNetServer's kinds.
 */
export const physicsKindFrom = (worldKind) => (givenWorld, given = {}) => {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => !["settings", "hooks", "characters"].includes(key))) refuse("unknown_argument", "physicsKind takes a world, then { settings, hooks, characters }.", "given", "Give the world first, then an object with settings, hooks and characters (a character kind), each optional.");
  const world = worldOf(givenWorld);
  const kind = kindOf(given.characters);
  const plan = worldPlan(world, kind);
  const { settings, hooks, ask, tell } = openPiece(statement, { settings: given.settings, hooks: given.hooks });
  const nextStart = startStates(world);
  const physicsWorldKind = worldKind({
    name: "physics",
    ...worldFields(plan),
    ...(world.playerCharacterMode === "on_join" ? { playerEntityKindName: "character" } : {}),
    startState: (entityId, entityKindName) => (entityKindName === "character" ? nextStart() : {}),
    // Every field that may be a little off says how far itself; the rest are exact.
    toleranceStepCount: 0,
    // In a player's game the world steps by that game's own settings objects. On a game server every room has rules of
    // its own, starting as the kind's settings, so one room turning its gravity never turns another's.
    open: ({ tickDurationSec, isServer, room }) =>
      openWorld({
        plan,
        settings: isServer ? openSettings(statement, settings.values) : settings,
        kindSettings: kind.settingsStatement ? (isServer ? openSettings(kind.settingsStatement, kind.settings.values) : kind.settings) : null,
        ask,
        tell,
        tickDurationSec,
        isInChargeAtFirst: isServer,
        tracksTouches: !isServer,
        readDataFile: room && typeof room.readDataFile === "function" ? (path) => room.readDataFile(path) : null,
      }),
    // What net.use answers: physics' own calls over the core's world.
    calls(things, kindContext) {
      const isInCharge = () => kindContext.authorityKind === "host" && kindContext.isAuthority() && !kindContext.isSpectator;
      // The simulation is opened when the world first needs it, and again after a restart: each is told whose game it is.
      kindContext.onTick(() => {
        if (things.simulation) things.simulation.ownCharacterId = kindContext.myPlayerId;
      });
      return physicsCalls({
        plan,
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
    serverCalls: (things, kindContext) => physicsServerCalls({ plan, settings, things, roomState: kindContext.roomState }),
  });
  return Object.assign(physicsWorldKind, { settings, hooks, world, characterKind: kind });
};

/** Physics' calls on a game server, over the core's world there. */
function physicsServerCalls({ plan, settings, things, roomState }) {
  const opened = things.simulation;
  opened.roomState = () => roomState;
  const simulation = opened.simulation;
  const { kind } = plan;
  const calls = {
    /** This room's settings: they start as the kind's, are kept with the room's state, and changing them changes this room alone. */
    get settings() {
      const roomSettings = openSettings(statement, { ...settings.values, ...Object.fromEntries(BASE_SYNCED_SETTING_NAMES.map((name) => [name, opened.currentRules()[name]])) });
      roomSettings.onChange(({ name, newValue }) => {
        if (BASE_SYNCED_SETTING_NAMES.includes(name)) opened.setRules({ [name]: newValue });
      });
      return roomSettings;
    },
    /** This room's character kind's settings (a piece built on physics), as the room's settings are: this room's alone. Null for a kind with none. */
    get characterSettings() {
      if (!kind.settingsStatement) return null;
      const rules = opened.currentRules();
      const roomSettings = openSettings(kind.settingsStatement, { ...kind.settings.values, ...Object.fromEntries(plan.kindSyncedNames.map((name) => [name, rules[name]])) });
      roomSettings.onChange(({ name, newValue }) => {
        if (plan.kindSyncedNames.includes(name)) opened.setRules({ [name]: newValue });
      });
      return roomSettings;
    },
    ...sharedCalls({ plan, things, simulationNow: () => simulation, inChargeOf: () => things }),
    ...queryCalls(() => simulation),
    /** A bot's input from now on: only the fields given change. Answers false for a player's character. */
    setInput: (characterId, input) => things.entityKindName(characterId) === "character" && Boolean(things.setInput(characterId, input)),
    /** What steps said happened since this was last asked (emit), as the online core keeps them. */
    takeEmitted: () => things.takeEmitted(),
  };
  return kind.serverCalls ? kind.serverCalls(calls, { things, simulation, opened, roomState }) : calls;
}

/**
 * A world played alone: the same calls over the same simulation, stepped here with no room. update(nowMs) runs the
 * fixed steps that are due on the clock it's given.
 */
export function alonePhysics(givenWorld, { settings: givenSettings, hooks: givenHooks, ticksPerSec, playerId, characters, defineShape }) {
  const world = worldOf(givenWorld);
  const kind = kindOf(characters);
  const plan = worldPlan(world, kind);
  const { settings, hooks, ask, tell } = openPiece(statement, { settings: givenSettings, hooks: givenHooks });
  const tickDurationSec = 1 / ticksPerSec;
  const opened = openWorld({ plan, settings, kindSettings: kind.settings ?? null, ask, tell, tickDurationSec, isInChargeAtFirst: true });
  const fields = worldFields(plan);
  const shapes = Object.fromEntries(Object.entries(fields.entityKinds).map(([name, declared]) => [name, defineShape(declared.stateFields, { what: name, isPressAllowed: false })]));
  const inputShape = defineShape(kind.inputFields, { what: "inputFields", isPressAllowed: true });
  /** Every thing in the world: id to { entityKindName, earlier, later }, its fields after the last two steps. */
  const entities = new Map();
  const inputs = new Map();
  const listeners = { added: new Set(), removed: new Set(), emitted: new Set() };
  const nextStart = startStates(world);
  let lastTickIndex = null;
  let lastTickAtMs = 0;
  let nowMs = 0;
  /** Puts a thing's fields on their steps, as online: the same numbers alone as in a room. */
  const onSteps = (entityKindName, state) => shapes[entityKindName].onSteps(state);

  const things = {
    simulation: opened,
    stateShapeOf: (entityKindName) => shapes[entityKindName],
    ids: (entityKindName) => [...entities].filter(([, entity]) => entity.entityKindName !== "rules" && entity.entityKindName !== "triangle_groups" && (entityKindName === undefined || entity.entityKindName === entityKindName)).map(([id]) => id),
    has: (id) => entities.has(id),
    entityKindName: (id) => entities.get(id)?.entityKindName ?? null,
    state: (id) => entities.get(id)?.later ?? null,
    /** A thing's fields between its last two steps, by how far the frame is into the next. */
    drawn(id) {
      const entity = entities.get(id);
      if (!entity) return null;
      const fractionNumber = Math.min(Math.max((nowMs - lastTickAtMs) / (tickDurationSec * 1000), 0), 1);
      return shapes[entity.entityKindName].blend(entity.earlier, entity.later, fractionNumber);
    },
    add(id, { entityKindName = "character", state = {}, entityData = null } = {}) {
      if (entities.has(id)) return false;
      const shape = shapes[entityKindName];
      const whole = shape.merged(shape.merged(shape.defaults(), entityKindName === "character" ? nextStart() : {}), state);
      opened.add({ id, entityKindName, controllerPlayerId: id === playerId ? playerId : null, entityData }, whole);
      const read = onSteps(entityKindName, opened.read(id) ?? whole);
      entities.set(id, { entityKindName, earlier: read, later: read });
      if (entityKindName === "character") inputs.set(id, inputShape.defaults());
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
    set(id, changes, setOptions = {}) {
      const entity = entities.get(id);
      if (!entity) return false;
      const shape = shapes[entity.entityKindName];
      opened.write(id, shape.merged(entity.later, shape.held(changes, "changes")), { isResting: false, isTeleport: setOptions.isTeleport !== false });
      const read = onSteps(entity.entityKindName, opened.read(id));
      entity.earlier = read;
      entity.later = read;
      return true;
    },
    setInput(input, id = playerId) {
      const held = inputs.get(id);
      if (!held) return false;
      const given = inputShape.held(input, "input");
      for (const [name, givenValue] of Object.entries(given)) held[name] = inputShape.pressNames.includes(name) ? held[name] || givenValue : givenValue;
      return true;
    },
    takeEmitted: () => [],
    on(eventName, listener) {
      listeners[eventName].add(listener);
      return () => listeners[eventName].delete(listener);
    },
  };
  for (const entity of fields.entities) things.add(entity.id, { entityKindName: entity.entityKindName, state: entity.state });
  if (world.playerCharacterMode === "on_join") things.add(playerId, { entityKindName: "character" });

  const calls = physicsCalls({ plan, settings, hooks, things, ownCharacterId: playerId, isInCharge: () => true, isReady: () => true, hasGameServer: false });
  return Object.assign(calls, {
    /** Frees the engine's memory this world holds: a menu played alone, before the game joins a room. Nothing may be called on it after. */
    dispose() {
      opened.close();
      entities.clear();
    },
    /** Hears what a step said happened (emit), as it happens. Answers a function that stops it. */
    onEmitted(listener) {
      listeners.emitted.add(listener);
      return () => listeners.emitted.delete(listener);
    },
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
        const emit = (eventName, payload = null, emitOptions = {}) => {
          for (const listener of [...listeners.emitted]) listener({ kindName: "physics", entityId: emitOptions.entityId ?? null, eventName, payload, tickIndex, playerId: emitOptions.entityId === playerId ? playerId : null, viewTickNumber: null, isReplay: false });
        };
        opened.step({ tickIndex, tickDurationSec, isReplay: false, isInCharge: true, inputOf: (id) => inputs.get(id) ?? null, emit });
        for (const held of inputs.values()) for (const name of inputShape.pressNames) held[name] = false;
        for (const [id, entity] of entities) {
          if (entity.entityKindName === "rules") continue;
          const isResting = opened.isResting(id);
          // A thing at rest is as it was: read once where it stopped, then nothing to read and nothing to blend.
          if (isResting && entity.isSettled) continue;
          const read = opened.read(id);
          if (!read) continue;
          const onStepsRead = onSteps(entity.entityKindName, read);
          // As online, every place steps on the wire's numbers.
          opened.write(id, onStepsRead, { isResting, isTeleport: false });
          entity.earlier = entity.isSettled ? onStepsRead : entity.later;
          entity.later = onStepsRead;
          entity.isSettled = isResting;
          if (isResting) entity.earlier = entity.later;
        }
        // The step's own time, not the frame's: a frame just before a step is due and the one after it then blend evenly.
        lastTickAtMs = tickIndex * tickDurationSec * 1000;
      }
      lastTickIndex = Math.max(lastTickIndex, currentTickIndex);
    },
  });
}

export { turned };
