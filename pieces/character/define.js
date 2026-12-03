// A character's whole movement, its abilities and what it shares, with no engine and no network: one fixed step
// from a state and an input, the same in every player's game and on the game server. index.js and server.js turn a
// definition into the online core's characters; MOVEMENT.md writes the step down for another engine to follow.
import statement from "./piece.json.js";
import { openPiece } from "../piece/index.js";
import { moveCapsule, newContacts, pushOut } from "./collide.js";
import { LEVEL_REACH_M, defineLevel, refuse, refuseUnknown } from "./level.js";

export { defineLevel };

/** The ability slots a character's input has: isAbilitySlot1Pressed to isAbilitySlot6Pressed. */
export const ABILITY_SLOT_COUNT = 6;
const MAXIMUM_ABILITY_COUNT = 32;
const MAXIMUM_TICK_COUNT = 65535;
const MAXIMUM_COLOR_NUMBER = 0xffffff;
/** The default look, as the default body wears it. */
export const DEFAULT_SKIN_COLOR = "#e7aa79";
export const DEFAULT_HAIR_COLOR = "#231c1a";
const DEFAULT_EYE_COLOR = "#2f86d6";
/** The body's own eyes set and mouth, by their places in EYES_NAMES and MOUTH_NAMES, from 1. */
const DEFAULT_EYES_NUMBER = 47;
const DEFAULT_MOUTH_NUMBER = 10;

const DEFINE_ARGUMENTS = ["settings", "hooks", "level", "abilities", "stateFields", "inputFields", "afterStep", "startState", "name"];
const ABILITY_FIELDS = ["name", "slotNumber", "windupDurationSec", "activeDurationSec", "recoveryDurationSec", "cooldownDurationSec", "movementSpeedPct", "isCastInAirAllowed", "lungeSpeedMPerSec", "isFacingView", "hit", "animationName", "touchLabel"];
const HIT_FIELDS = ["shapeKind", "forwardM", "upM", "radiusM", "sizeM", "damagePointCount", "knockbackMPerSec", "knockUpMPerSec", "stunDurationSec", "maximumTargetCount"];

/** Settings the step reads: the rest belong to the view and its camera. */
const MOVEMENT_SETTING_NAMES = new Set(statement.settings.map((setting) => setting.name).filter((name) => !name.startsWith("camera_") && name !== "first_person_enabled" && name !== "shoulder_lock_mode"));
/** Hooks a definition opens: the view opens the rest. */
const DEFINITION_HOOK_NAMES = new Set(["before_cast", "cast_started", "jumped", "landed", "fell_out", "before_hit", "hit", "knocked_out"]);

/** Part of the piece's statement, for the part of it a call opens: a definition the step's settings, a view the camera's. */
export function statementPart(settingNamePicked, hookNamePicked) {
  return { ...statement, settings: statement.settings.filter((setting) => settingNamePicked(setting.name)), hooks: statement.hooks.filter((hook) => hookNamePicked(hook.name)) };
}

const isFiniteNumber = (candidate) => typeof candidate === "number" && Number.isFinite(candidate);

function numberIn(givenNumber, field, lowestNumber, highestNumber, fallbackNumber) {
  if (givenNumber === undefined) return fallbackNumber;
  if (!isFiniteNumber(givenNumber) || givenNumber < lowestNumber || givenNumber > highestNumber) refuse("bad_ability", `${field} is ${JSON.stringify(givenNumber)}.`, field, `Give a number from ${lowestNumber} to ${highestNumber}.`);
  return givenNumber;
}

function checkAbility(ability, abilityIndex) {
  const field = `abilities[${abilityIndex}]`;
  refuseUnknown(ability, ABILITY_FIELDS, field);
  if (typeof ability?.name !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(ability.name)) refuse("bad_ability", `${field}.name is ${JSON.stringify(ability?.name)}.`, `${field}.name`, "Name it in lowercase words joined by underscores, up to 40 characters: \"punch\", \"ground_slam\".");
  const slotNumber = ability.slotNumber ?? abilityIndex + 1;
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > ABILITY_SLOT_COUNT) refuse("bad_ability", `${field}.slotNumber is ${JSON.stringify(ability.slotNumber)}.`, `${field}.slotNumber`, `Give a slot from 1 to ${ABILITY_SLOT_COUNT}: the input field isAbilitySlot<n>Pressed that casts it.`);
  let hit = null;
  if (ability.hit !== undefined && ability.hit !== null) {
    const hitField = `${field}.hit`;
    refuseUnknown(ability.hit, HIT_FIELDS, hitField);
    const shapeKind = ability.hit.shapeKind ?? "sphere";
    if (shapeKind !== "sphere" && shapeKind !== "box") refuse("bad_ability", `${hitField}.shapeKind is ${JSON.stringify(shapeKind)}.`, `${hitField}.shapeKind`, "Use \"sphere\" (radiusM) or \"box\" (sizeM: x across, y up, z ahead).");
    const sizeM = shapeKind === "box" ? ability.hit.sizeM : null;
    if (shapeKind === "box" && (!sizeM || !(sizeM.x > 0) || !(sizeM.y > 0) || !(sizeM.z > 0) || sizeM.x > 100 || sizeM.y > 100 || sizeM.z > 100)) refuse("bad_ability", `${hitField}.sizeM isn't a box's size.`, `${hitField}.sizeM`, "Give { x, y, z } in metres, each above 0 and up to 100.");
    hit = {
      shapeKind,
      forwardM: numberIn(ability.hit.forwardM, `${hitField}.forwardM`, -50, 50, 0.9),
      upM: numberIn(ability.hit.upM, `${hitField}.upM`, -50, 50, 0.9),
      radiusM: shapeKind === "sphere" ? numberIn(ability.hit.radiusM, `${hitField}.radiusM`, 0.01, 100, 0.7) : null,
      sizeM: sizeM ? { x: sizeM.x, y: sizeM.y, z: sizeM.z } : null,
      damagePointCount: Math.round(numberIn(ability.hit.damagePointCount, `${hitField}.damagePointCount`, 0, 100000, 10)),
      knockbackMPerSec: numberIn(ability.hit.knockbackMPerSec, `${hitField}.knockbackMPerSec`, 0, 100, 4),
      knockUpMPerSec: numberIn(ability.hit.knockUpMPerSec, `${hitField}.knockUpMPerSec`, 0, 100, 0),
      stunDurationSec: numberIn(ability.hit.stunDurationSec, `${hitField}.stunDurationSec`, 0, 30, 0.3),
      maximumTargetCount: Math.round(numberIn(ability.hit.maximumTargetCount, `${hitField}.maximumTargetCount`, 1, 1000, 100)),
    };
  }
  const animationName = ability.animationName ?? null;
  if (animationName !== null && (typeof animationName !== "string" || animationName.length > 64)) refuse("bad_ability", `${field}.animationName isn't a name.`, `${field}.animationName`, "Give the name of an animation the model plays (body.addAnimation), or null for the piece's own strike.");
  const touchLabel = ability.touchLabel ?? ability.name.replace(/_/g, " ").slice(0, 12);
  if (typeof touchLabel !== "string" || touchLabel.length > 12) refuse("bad_ability", `${field}.touchLabel is longer than 12 characters.`, `${field}.touchLabel`, "Give up to 12 characters for its touch button.");
  return Object.freeze({
    name: ability.name,
    slotNumber,
    windupDurationSec: numberIn(ability.windupDurationSec, `${field}.windupDurationSec`, 0, 30, 0.12),
    activeDurationSec: numberIn(ability.activeDurationSec, `${field}.activeDurationSec`, 0, 30, 0.12),
    recoveryDurationSec: numberIn(ability.recoveryDurationSec, `${field}.recoveryDurationSec`, 0, 30, 0.2),
    cooldownDurationSec: numberIn(ability.cooldownDurationSec, `${field}.cooldownDurationSec`, 0, 600, 0.45),
    movementSpeedPct: numberIn(ability.movementSpeedPct, `${field}.movementSpeedPct`, 0, 300, 35),
    isCastInAirAllowed: ability.isCastInAirAllowed ?? true,
    lungeSpeedMPerSec: numberIn(ability.lungeSpeedMPerSec, `${field}.lungeSpeedMPerSec`, 0, 100, 0),
    isFacingView: ability.isFacingView ?? true,
    hit,
    animationName,
    touchLabel,
  });
}

const position = (name, lowestM, highestM) => ({ name, valueKind: "number", minimumNumber: lowestM, maximumNumber: highestM, stepSizeNumber: 0.001, snapAboveNumber: 3 });
const speed = (name) => ({ name, valueKind: "number", minimumNumber: -100, maximumNumber: 100, stepSizeNumber: 0.001 });
const countField = (name, highestNumber, defaultNumber = 0) => ({ name, valueKind: "integer", minimumNumber: 0, maximumNumber: highestNumber, defaultValue: defaultNumber });

/** What every character shares, before a game's own fields. */
function stateFieldsOf(maximumHealthPointCount) {
  return [
    position("x", -LEVEL_REACH_M, LEVEL_REACH_M),
    position("y", -LEVEL_REACH_M, LEVEL_REACH_M),
    position("z", -LEVEL_REACH_M, LEVEL_REACH_M),
    speed("velocityXMPerSec"),
    speed("velocityYMPerSec"),
    speed("velocityZMPerSec"),
    { name: "facingYawRad", valueKind: "angle" },
    { name: "isOnGround", valueKind: "boolean", defaultValue: false },
    countField("airborneTickCount", MAXIMUM_TICK_COUNT),
    countField("jumpBufferTickCount", 255),
    countField("jumpCount", 10),
    countField("castAbilityNumber", MAXIMUM_ABILITY_COUNT),
    countField("castTickCount", MAXIMUM_TICK_COUNT),
    ...Array.from({ length: ABILITY_SLOT_COUNT }, (unused, slotIndex) => countField(`slot${slotIndex + 1}CooldownTickCount`, MAXIMUM_TICK_COUNT)),
    countField("stunTickCount", MAXIMUM_TICK_COUNT),
    countField("healthPointCount", 100000, maximumHealthPointCount),
    countField("hitTakenCount", MAXIMUM_TICK_COUNT),
    countField("walkSpeedPct", 1000, 100),
    countField("jumpHeightPct", 1000, 100),
    countField("skinColorNumber", MAXIMUM_COLOR_NUMBER, parseInt(DEFAULT_SKIN_COLOR.slice(1), 16)),
    countField("hairColorNumber", MAXIMUM_COLOR_NUMBER, parseInt(DEFAULT_HAIR_COLOR.slice(1), 16)),
    countField("eyeColorNumber", MAXIMUM_COLOR_NUMBER, parseInt(DEFAULT_EYE_COLOR.slice(1), 16)),
    countField("eyesNumber", 255, DEFAULT_EYES_NUMBER),
    countField("mouthNumber", 255, DEFAULT_MOUTH_NUMBER),
    countField("hairNumber", 255, 1),
    countField("outfitNumber", 65535),
    countField("bodyBaseNumber", 15),
  ];
}

function inputFieldsOf() {
  return [
    { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
    { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
    { name: "viewYawRad", valueKind: "angle" },
    { name: "isFacingView", valueKind: "boolean" },
    { name: "isSprinting", valueKind: "boolean" },
    { name: "jump", valueKind: "press" },
    ...Array.from({ length: ABILITY_SLOT_COUNT }, (unused, slotIndex) => ({ name: `isAbilitySlot${slotIndex + 1}Pressed`, valueKind: "press" })),
  ];
}

function checkOwnFields(fields, builtIn, what) {
  if (fields === undefined) return [];
  if (!Array.isArray(fields)) refuse("bad_argument", `${what} isn't a list of fields.`, what, "Give fields as the online core declares them: { name, valueKind, ... }.");
  const taken = new Set(builtIn.map((field) => field.name));
  for (const field of fields) {
    if (taken.has(field?.name)) refuse("bad_argument", `${what} has ${field.name}, which the piece shares already.`, what, `Name it something of the game's own; the piece's are ${[...taken].join(", ")}.`);
  }
  return fields;
}

/** A small, steady number from a character's id: which start it takes. */
function idNumber(characterId) {
  let number = 0;
  for (let i = 0; i < characterId.length; i += 1) number = (number * 31 + characterId.charCodeAt(i)) % 1000003;
  return number;
}

/** The turn from one angle to another, the short way round, in -PI to PI. */
function turnBetween(fromRad, toRad) {
  let turnRad = (toRad - fromRad) % (Math.PI * 2);
  if (turnRad > Math.PI) turnRad -= Math.PI * 2;
  if (turnRad < -Math.PI) turnRad += Math.PI * 2;
  return turnRad;
}

const ticksOf = (durationSec, tickDurationSec) => Math.min(MAXIMUM_TICK_COUNT, Math.round(durationSec / tickDurationSec));
const numberOfColor = (color) => parseInt(color.slice(1), 16);

/**
 * Defines a character: how it moves, its abilities and what it shares. The same definition is built in the game and
 * on its game server (from a file both import), and index.js's characterKind or server.js's turns it into the online
 * core's characters. Throws PieceError "bad_level", "bad_ability", "bad_argument", "unknown_argument", or the frame's.
 */
export function defineCharacter(given = {}) {
  refuseUnknown(given, DEFINE_ARGUMENTS, "defineCharacter");
  const opened = openPiece(statementPart((name) => MOVEMENT_SETTING_NAMES.has(name), (name) => DEFINITION_HOOK_NAMES.has(name)), { settings: given.settings, hooks: given.hooks });
  const { settings, hooks, tell, ask, hasHandlers } = opened;
  const level = given.level === undefined ? defineLevel({ shapes: [{ shapeKind: "box", positionM: { x: 0, y: -0.5, z: 0 }, sizeM: { x: 200, y: 1, z: 200 } }] }) : given.level;
  if (!level?.isCharacterLevel) refuse("bad_level", "level isn't one defineLevel made.", "level", "Give defineLevel({ shapes }), built the same way in the game and on its game server.");
  const abilitiesGiven = given.abilities ?? [];
  if (!Array.isArray(abilitiesGiven) || abilitiesGiven.length > MAXIMUM_ABILITY_COUNT) refuse("bad_ability", "abilities isn't a list of up to 32.", "abilities", "Give a list of abilities: { name, slotNumber, windupDurationSec, activeDurationSec, cooldownDurationSec, hit }.");
  const abilities = abilitiesGiven.map(checkAbility);
  const abilityNames = new Set();
  for (const ability of abilities) {
    if (abilityNames.has(ability.name)) refuse("bad_ability", `Two abilities are called ${ability.name}.`, "abilities", "Give each ability its own name.");
    abilityNames.add(ability.name);
  }
  const abilityBySlot = new Map();
  for (const ability of abilities) if (!abilityBySlot.has(ability.slotNumber)) abilityBySlot.set(ability.slotNumber, ability);
  if (given.afterStep !== undefined && typeof given.afterStep !== "function") refuse("bad_argument", "afterStep isn't a function.", "afterStep", "Give afterStep(state, input, stepContext): the game's own changes after each step, from the state and input alone.");
  if (given.startState !== undefined && typeof given.startState !== "function") refuse("bad_argument", "startState isn't a function.", "startState", "Give startState(characterId) answering the fields a character starts with, or leave it out.");
  const name = given.name ?? "characters";

  const builtInState = stateFieldsOf(settings.get("maximumHealthPointCount"));
  const builtInInput = inputFieldsOf();
  const stateFields = [...builtInState, ...checkOwnFields(given.stateFields, builtInState, "stateFields")];
  const inputFields = [...builtInInput, ...checkOwnFields(given.inputFields, builtInInput, "inputFields")];

  // The settings as plain numbers, read again whenever one changes: the step reads them every tick.
  let tuned = null;
  const tune = () => {
    const values = settings.values;
    const riseSec = values.jumpRiseDurationSec;
    tuned = {
      walkSpeedMPerSec: values.walkSpeedMPerSec,
      sprintShare: values.sprintSpeedPct / 100,
      speedUpDurationSec: values.speedUpDurationSec,
      slowDownDurationSec: values.slowDownDurationSec,
      airControlShare: values.airControlPct / 100,
      turnRadPerSec: (values.turnSpeedDegPerSec * Math.PI) / 180,
      jumpHeightM: values.jumpHeightM,
      gravityMPerSecPerSec: (2 * Math.max(values.jumpHeightM, 0.5)) / (riseSec * riseSec),
      riseSec,
      maximumFallSpeedMPerSec: values.maximumFallSpeedMPerSec,
      maximumJumpCount: values.maximumJumpCount,
      ledgeGraceSec: values.ledgeGraceDurationSec,
      jumpBufferSec: values.jumpBufferDurationSec,
      stepHeightM: values.stepHeightM,
      walkableNormalY: Math.cos((values.maximumSlopeDeg * Math.PI) / 180) - 1e-9,
      radiusM: values.characterRadiusM,
      heightM: Math.max(values.characterHeightM, values.characterRadiusM * 2),
      maximumHealthPointCount: values.maximumHealthPointCount,
      knockbackSlowDownSec: values.knockbackSlowDownDurationSec,
    };
  };
  tune();
  settings.onChange(tune);

  function startStateOf(characterId) {
    const start = level.startPositionsM[idNumber(characterId) % level.startPositionsM.length];
    const own = given.startState ? given.startState(characterId) ?? {} : {};
    return { x: start.x, y: start.y, z: start.z, healthPointCount: tuned.maximumHealthPointCount, ...own };
  }

  /** The step: one fixed tick of a character, from its state and input alone. */
  function step(state, input, stepContext) {
    const { characterId, tickDurationSec, isReplay } = stepContext;
    const tickSec = tickDurationSec;
    const next = { ...state };
    const settled = tuned;
    const isKnockedOut = next.healthPointCount <= 0;
    const isStunned = next.stunTickCount > 0 || isKnockedOut;
    if (next.stunTickCount > 0) next.stunTickCount -= 1;
    for (let slotNumber = 1; slotNumber <= ABILITY_SLOT_COUNT; slotNumber += 1) {
      const fieldName = `slot${slotNumber}CooldownTickCount`;
      if (next[fieldName] > 0) next[fieldName] -= 1;
    }

    // ---- Abilities: a cast runs its windup, its active window and its recovery, then ends ----
    let ability = next.castAbilityNumber > 0 ? abilities[next.castAbilityNumber - 1] ?? null : null;
    if (ability) {
      next.castTickCount += 1;
      const totalTickCount = ticksOf(ability.windupDurationSec + ability.activeDurationSec + ability.recoveryDurationSec, tickSec);
      if (next.castTickCount >= totalTickCount || isKnockedOut) {
        next.castAbilityNumber = 0;
        next.castTickCount = 0;
        ability = null;
      }
    }
    if (!ability && !isStunned) {
      for (let slotNumber = 1; slotNumber <= ABILITY_SLOT_COUNT; slotNumber += 1) {
        if (!input[`isAbilitySlot${slotNumber}Pressed`]) continue;
        const candidate = abilityBySlot.get(slotNumber);
        if (!candidate || next[`slot${slotNumber}CooldownTickCount`] > 0) continue;
        if (!candidate.isCastInAirAllowed && !next.isOnGround) continue;
        const isAllowed = hasHandlers("beforeCast") ? ask("beforeCast", true, { characterId, abilityName: candidate.name, state: next }) !== false : true;
        if (!isAllowed) continue;
        ability = candidate;
        next.castAbilityNumber = abilities.indexOf(candidate) + 1;
        next.castTickCount = 0;
        next[`slot${slotNumber}CooldownTickCount`] = ticksOf(candidate.cooldownDurationSec, tickSec);
        if (candidate.isFacingView) next.facingYawRad = input.viewYawRad;
        if (!isReplay) tell("castStarted", { characterId, abilityName: candidate.name });
        break;
      }
    }

    // ---- Where the player wants to go, from the view ----
    const forwardX = Math.sin(input.viewYawRad), forwardZ = Math.cos(input.viewYawRad);
    const rightX = -forwardZ, rightZ = forwardX;
    let wishX = forwardX * input.moveY + rightX * input.moveX;
    let wishZ = forwardZ * input.moveY + rightZ * input.moveX;
    const wishLengthNumber = Math.sqrt(wishX * wishX + wishZ * wishZ);
    if (wishLengthNumber > 1) {
      wishX /= wishLengthNumber;
      wishZ /= wishLengthNumber;
    }
    let topSpeedMPerSec = settled.walkSpeedMPerSec * (next.walkSpeedPct / 100) * (input.isSprinting ? settled.sprintShare : 1);
    if (ability) topSpeedMPerSec *= ability.movementSpeedPct / 100;
    if (isStunned) topSpeedMPerSec = 0;
    const wantX = wishX * topSpeedMPerSec, wantZ = wishZ * topSpeedMPerSec;

    // ---- Speeding up and slowing down: snappy on the ground, less so in the air, sliding when knocked ----
    const changeX = wantX - next.velocityXMPerSec, changeZ = wantZ - next.velocityZMPerSec;
    const changeLengthMPerSec = Math.sqrt(changeX * changeX + changeZ * changeZ);
    if (changeLengthMPerSec > 0) {
      const currentSpeedMPerSec = Math.sqrt(next.velocityXMPerSec * next.velocityXMPerSec + next.velocityZMPerSec * next.velocityZMPerSec);
      const isSpeedingUp = Math.sqrt(wantX * wantX + wantZ * wantZ) > currentSpeedMPerSec + 1e-6;
      const referenceMPerSec = Math.max(settled.walkSpeedMPerSec, 0.5);
      let rateMPerSec2;
      if (isStunned) rateMPerSec2 = Math.max(currentSpeedMPerSec, referenceMPerSec) / settled.knockbackSlowDownSec;
      else rateMPerSec2 = referenceMPerSec / Math.max(isSpeedingUp ? settled.speedUpDurationSec : settled.slowDownDurationSec, 1e-4);
      if (!next.isOnGround) rateMPerSec2 *= isStunned ? 0.1 : settled.airControlShare;
      const allowedChangeMPerSec = rateMPerSec2 * tickSec;
      const shareNumber = changeLengthMPerSec <= allowedChangeMPerSec ? 1 : allowedChangeMPerSec / changeLengthMPerSec;
      next.velocityXMPerSec += changeX * shareNumber;
      next.velocityZMPerSec += changeZ * shareNumber;
    }
    if (ability && ability.lungeSpeedMPerSec > 0) {
      const windupTickCount = ticksOf(ability.windupDurationSec, tickSec);
      const activeTickCount = ticksOf(ability.activeDurationSec, tickSec);
      if (next.castTickCount >= windupTickCount && next.castTickCount < windupTickCount + activeTickCount) {
        next.velocityXMPerSec = Math.sin(next.facingYawRad) * ability.lungeSpeedMPerSec;
        next.velocityZMPerSec = Math.cos(next.facingYawRad) * ability.lungeSpeedMPerSec;
      }
    }

    // ---- Facing: where it goes, or where the player looks with the shoulder locked ----
    let facingTargetRad = null;
    if (input.isFacingView && !isKnockedOut) facingTargetRad = input.viewYawRad;
    else if (!isStunned && !ability && wishLengthNumber > 0.05) facingTargetRad = Math.atan2(wishX, wishZ);
    if (facingTargetRad !== null) {
      const turnRad = turnBetween(next.facingYawRad, facingTargetRad);
      const largestTurnRad = settled.turnRadPerSec * tickSec;
      next.facingYawRad = turnBetween(0, next.facingYawRad + Math.max(-largestTurnRad, Math.min(largestTurnRad, turnRad)));
    }

    // ---- Jumping: a press is kept a moment, and a ledge forgives a moment ----
    if (input.jump) next.jumpBufferTickCount = Math.min(255, Math.max(1, ticksOf(settled.jumpBufferSec, tickSec)));
    else if (next.jumpBufferTickCount > 0) next.jumpBufferTickCount -= 1;
    const canGroundJump = next.jumpCount === 0 && (next.isOnGround || next.airborneTickCount <= ticksOf(settled.ledgeGraceSec, tickSec));
    const canAirJump = !next.isOnGround && next.jumpCount > 0 && next.jumpCount < settled.maximumJumpCount && input.jump;
    const canAirJumpFirst = !next.isOnGround && next.jumpCount === 0 && !canGroundJump && settled.maximumJumpCount > 1 && input.jump;
    let isJumping = false;
    if (!isStunned && next.jumpBufferTickCount > 0 && (canGroundJump || canAirJump || canAirJumpFirst)) {
      const heightM = settled.jumpHeightM * (next.jumpHeightPct / 100);
      next.velocityYMPerSec = Math.sqrt(2 * settled.gravityMPerSecPerSec * heightM);
      next.jumpCount = canAirJumpFirst ? 2 : next.jumpCount + 1;
      next.jumpBufferTickCount = 0;
      next.isOnGround = false;
      next.airborneTickCount = MAXIMUM_TICK_COUNT;
      isJumping = true;
      if (!isReplay) tell("jumped", { characterId, jumpNumber: next.jumpCount });
    }

    // ---- Falling ----
    const wasOnGround = next.isOnGround;
    const riseBeforeMPerSec = next.velocityYMPerSec;
    next.velocityYMPerSec = Math.max(-settled.maximumFallSpeedMPerSec, next.velocityYMPerSec - settled.gravityMPerSecPerSec * tickSec);
    const fallSpeedMPerSec = -next.velocityYMPerSec;

    // ---- Moving through the level (up and down by the step's average speed, so a jump reaches its height exactly) ----
    const place = { x: next.x, y: next.y, z: next.z };
    const travelX = next.velocityXMPerSec * tickSec, travelY = ((riseBeforeMPerSec + next.velocityYMPerSec) / 2) * tickSec, travelZ = next.velocityZMPerSec * tickSec;
    let contacts = moveCapsule(level, place, travelX, travelY, travelZ, settled.radiusM, settled.heightM, settled.walkableNormalY);
    if (contacts.isAgainstWall && wasOnGround && !isJumping && settled.stepHeightM > 0) {
      // A step: up, along, and down onto it, kept when it went further.
      const stepped = { x: next.x, y: next.y, z: next.z };
      const stepContacts = newContacts();
      const up = moveCapsule(level, stepped, 0, settled.stepHeightM, 0, settled.radiusM, settled.heightM, settled.walkableNormalY);
      if (!up.isAgainstCeiling) {
        const along = moveCapsule(level, stepped, travelX, 0, travelZ, settled.radiusM, settled.heightM, settled.walkableNormalY);
        const down = moveCapsule(level, stepped, 0, -settled.stepHeightM - 0.02, 0, settled.radiusM, settled.heightM, settled.walkableNormalY);
        const steppedTravelNumber = (stepped.x - next.x) ** 2 + (stepped.z - next.z) ** 2;
        const plainTravelNumber = (place.x - next.x) ** 2 + (place.z - next.z) ** 2;
        if (down.isOnGround && steppedTravelNumber > plainTravelNumber + 1e-6) {
          place.x = stepped.x;
          place.y = stepped.y;
          place.z = stepped.z;
          stepContacts.isOnGround = true;
          stepContacts.groundNormalY = down.groundNormalY;
          stepContacts.isAgainstWall = along.isAgainstWall;
          stepContacts.wallNormals = along.wallNormals;
          contacts = stepContacts;
        }
      }
    }
    if (!contacts.isOnGround && wasOnGround && !isJumping && next.velocityYMPerSec <= 0) {
      // Down a slope or a step: keep to the ground rather than skipping off it.
      const snapped = { x: place.x, y: place.y, z: place.z };
      const probe = newContacts();
      snapped.y -= settled.stepHeightM + 0.05;
      pushOut(level, snapped, settled.radiusM, settled.heightM, settled.walkableNormalY, probe);
      if (probe.isOnGround && snapped.y < place.y) {
        place.y = snapped.y;
        contacts.isOnGround = true;
      }
    }
    for (const wall of contacts.wallNormals) {
      const intoMPerSec = next.velocityXMPerSec * wall.x + next.velocityYMPerSec * wall.y + next.velocityZMPerSec * wall.z;
      if (intoMPerSec < 0) {
        next.velocityXMPerSec -= wall.x * intoMPerSec;
        next.velocityYMPerSec -= wall.y * intoMPerSec;
        next.velocityZMPerSec -= wall.z * intoMPerSec;
      }
    }
    if (contacts.isAgainstCeiling && next.velocityYMPerSec > 0) next.velocityYMPerSec = 0;
    next.x = place.x;
    next.y = place.y;
    next.z = place.z;
    if (contacts.isOnGround) {
      if (next.velocityYMPerSec < 0) next.velocityYMPerSec = 0;
      if (!wasOnGround && !isReplay) tell("landed", { characterId, fallSpeedMPerSec: Math.max(0, fallSpeedMPerSec) });
      next.isOnGround = true;
      next.airborneTickCount = 0;
      next.jumpCount = 0;
    } else {
      next.isOnGround = false;
      if (next.airborneTickCount < MAXIMUM_TICK_COUNT) next.airborneTickCount += 1;
    }

    // ---- Out of the level: back to a start ----
    if (next.y < level.fallOutHeightM) {
      const start = startStateOf(characterId);
      Object.assign(next, { x: start.x, y: start.y, z: start.z, velocityXMPerSec: 0, velocityYMPerSec: 0, velocityZMPerSec: 0, isOnGround: false, airborneTickCount: 0, jumpCount: 0 });
      if (!isReplay) tell("fellOut", { characterId });
    }

    if (given.afterStep) {
      const changed = given.afterStep(next, input, stepContext);
      if (changed && typeof changed === "object") return changed;
    }
    return next;
  }

  return Object.freeze({
    isCharacterDefinition: true,
    name,
    settings,
    hooks,
    level,
    abilities,
    stateFields,
    inputFields,
    step,
    startState: startStateOf,
    /** The piece's own calls on a definition: what index.js and server.js build on. */
    internals: { tell, ask, hasHandlers, abilityBySlot, tuned: () => tuned },
  });
}

// ---- Hits: where an ability's swing reaches, and whom it touches ----

/** The ability a state is casting, and whether its hit window is open at its tick. */
export function castOf(definition, state, tickDurationSec) {
  if (!(state?.castAbilityNumber > 0)) return null;
  const ability = definition.abilities[state.castAbilityNumber - 1];
  if (!ability) return null;
  const windupTickCount = ticksOf(ability.windupDurationSec, tickDurationSec);
  const activeTickCount = Math.max(1, ticksOf(ability.activeDurationSec, tickDurationSec));
  const castTickIndex = Math.floor(state.castTickCount);
  return { ability, isHitWindowOpen: Boolean(ability.hit) && castTickIndex >= windupTickCount && castTickIndex < windupTickCount + activeTickCount };
}

/** Whether an attacker's open hit window, as its state has it, touches a target's capsule. */
export function hitTouches(definition, ability, attackerState, targetState) {
  const hit = ability.hit;
  if (!hit) return false;
  const { radiusM, heightM } = definition.internals.tuned();
  const forwardX = Math.sin(attackerState.facingYawRad), forwardZ = Math.cos(attackerState.facingYawRad);
  const centreX = attackerState.x + forwardX * hit.forwardM;
  const centreY = attackerState.y + hit.upM;
  const centreZ = attackerState.z + forwardZ * hit.forwardM;
  const bottomY = targetState.y + radiusM, topY = targetState.y + Math.max(radiusM, heightM - radiusM);
  if (hit.shapeKind === "sphere") {
    const nearestY = Math.min(topY, Math.max(bottomY, centreY));
    const gapX = targetState.x - centreX, gapY = nearestY - centreY, gapZ = targetState.z - centreZ;
    return gapX * gapX + gapY * gapY + gapZ * gapZ <= (hit.radiusM + radiusM) ** 2;
  }
  // A box turned with the attacker: the target's line in the box's own space, nearest at a few points along it.
  const relativeX = targetState.x - centreX, relativeZ = targetState.z - centreZ;
  const acrossM = relativeX * forwardZ - relativeZ * forwardX;
  const aheadM = relativeX * forwardX + relativeZ * forwardZ;
  const halfX = hit.sizeM.x / 2, halfY = hit.sizeM.y / 2, halfZ = hit.sizeM.z / 2;
  for (let sampleIndex = 0; sampleIndex <= 4; sampleIndex += 1) {
    const sampleY = bottomY + ((topY - bottomY) * sampleIndex) / 4 - centreY;
    const outX = Math.max(0, Math.abs(acrossM) - halfX), outY = Math.max(0, Math.abs(sampleY) - halfY), outZ = Math.max(0, Math.abs(aheadM) - halfZ);
    if (outX * outX + outY * outY + outZ * outZ <= radiusM * radiusM) return true;
  }
  return false;
}

/**
 * What a hit does to its target's state: health down, pushed away from the attacker and up, stunned a moment. Asks
 * before_hit first. Answers the changes for the target, or null when the game let the hit pass.
 */
export function hitChanges(definition, ability, attackerId, targetId, attackerState, targetState, tickDurationSec, roomState) {
  const { tell, ask, hasHandlers } = definition.internals;
  let hit = { damagePointCount: ability.hit.damagePointCount, knockbackMPerSec: ability.hit.knockbackMPerSec, knockUpMPerSec: ability.hit.knockUpMPerSec, stunDurationSec: ability.hit.stunDurationSec };
  if (hasHandlers("beforeHit")) {
    const answer = ask("beforeHit", hit, { attackerId, targetId, abilityName: ability.name, roomState: roomState ?? null });
    if (answer === null) return null;
    if (answer && typeof answer === "object") hit = { ...hit, ...answer };
  }
  let awayX = targetState.x - attackerState.x, awayZ = targetState.z - attackerState.z;
  const awayLengthM = Math.sqrt(awayX * awayX + awayZ * awayZ);
  if (awayLengthM < 1e-4) {
    awayX = Math.sin(attackerState.facingYawRad);
    awayZ = Math.cos(attackerState.facingYawRad);
  } else {
    awayX /= awayLengthM;
    awayZ /= awayLengthM;
  }
  const remainingHealthPointCount = Math.max(0, targetState.healthPointCount - Math.max(0, Math.round(hit.damagePointCount)));
  const changes = {
    healthPointCount: remainingHealthPointCount,
    hitTakenCount: (targetState.hitTakenCount + 1) % (MAXIMUM_TICK_COUNT + 1),
    stunTickCount: Math.max(targetState.stunTickCount, ticksOf(Math.max(0, hit.stunDurationSec), tickDurationSec)),
    velocityXMPerSec: awayX * hit.knockbackMPerSec,
    velocityZMPerSec: awayZ * hit.knockbackMPerSec,
    velocityYMPerSec: hit.knockUpMPerSec > 0 ? hit.knockUpMPerSec : targetState.velocityYMPerSec,
    isOnGround: hit.knockUpMPerSec > 0 ? false : targetState.isOnGround,
  };
  tell("hit", { attackerId, targetId, abilityName: ability.name, damagePointCount: targetState.healthPointCount - remainingHealthPointCount, remainingHealthPointCount });
  if (remainingHealthPointCount === 0 && targetState.healthPointCount > 0) tell("knockedOut", { attackerId, targetId, abilityName: ability.name });
  return changes;
}

/** A look as a character's state holds it, from colours and numbers: what set() takes to dress one. */
export function lookFields(look = {}) {
  refuseUnknown(look, ["skinColor", "hairColor", "eyeColor", "eyesNumber", "mouthNumber", "hairNumber", "outfitNumber", "bodyBaseNumber"], "look");
  const fields = {};
  for (const [colorName, fieldName] of [["skinColor", "skinColorNumber"], ["hairColor", "hairColorNumber"], ["eyeColor", "eyeColorNumber"]]) {
    if (look[colorName] === undefined) continue;
    if (typeof look[colorName] !== "string" || !/^#[0-9a-f]{6}$/.test(look[colorName])) refuse("bad_argument", `look.${colorName} is ${JSON.stringify(look[colorName])}.`, `look.${colorName}`, "Give a colour as \"#rrggbb\" in lowercase.");
    fields[fieldName] = numberOfColor(look[colorName]);
  }
  for (const [numberName, highest] of [["eyesNumber", 255], ["mouthNumber", 255], ["hairNumber", 255], ["outfitNumber", 65535], ["bodyBaseNumber", 15]]) {
    if (look[numberName] === undefined) continue;
    if (!Number.isInteger(look[numberName]) || look[numberName] < 0 || look[numberName] > highest) refuse("bad_argument", `look.${numberName} is ${JSON.stringify(look[numberName])}.`, `look.${numberName}`, `Give a whole number from 0 to ${highest}.`);
    fields[numberName] = look[numberName];
  }
  return fields;
}

/** A colour as "#rrggbb" from a state's whole number. */
export function colorOf(colorNumber) {
  return `#${Math.max(0, Math.min(MAXIMUM_COLOR_NUMBER, Math.round(colorNumber))).toString(16).padStart(6, "0")}`;
}
