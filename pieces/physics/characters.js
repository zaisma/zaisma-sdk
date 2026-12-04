// Character kinds: how the characters in a physics world move. The world gives every character a capsule, a place
// on the wire (where it is, how fast it goes, where it faces, whether it stands, what it rides) and the world to
// move in; a character kind gives its rules, as a step run once a fixed step for each character, the same in every
// player's game and on the game server. The piece's own is walkingCharacters: walk, run, jump, ride. A game with
// movement of its own (thrusters, zip lines, speed by surface, stamina) gives its own with defineCharacterKind, and a
// piece built on physics (@zaisma/physics-party's hands that grab and carry) gives one with more of the hooks below.
import { refuse } from "./declare.js";

const BODY_KINDS = ["kinematic", "dynamic"];
/** The fields every character shares whatever its kind: a kind's own fields take other names. */
export const CHARACTER_BASE_FIELD_NAMES = ["x", "y", "z", "velocityX", "velocityY", "velocityZ", "facingYawRad", "isGrounded", "airTickCount", "rideBodyNumber", "seatIndex", "layerNumber"];
const KIND_KEYS = ["name", "bodyKind", "stateFields", "inputFields", "step", "stepRiding", "vehicleControls", "isSteppedBeforeWorld", "canPushBodies"];
/** What a piece built on physics may give too: hooks into the world's step, and calls of its own. */
const EXTENSION_KEYS = ["startKindState", "beforeWorldStep", "afterWorldStep", "onBodyRemoved", "onCharacterAdded", "onCharacterRemoved", "canRest", "isResting", "onTuning", "drawnWith", "settings", "settingsStatement", "syncedSettingNames", "tuning", "calls", "serverCalls", "drawnCharacter", "startOwn", "readOwn", "writeOwn"];
/** The extension keys that aren't functions. */
const EXTENSION_VALUE_KEYS = ["settings", "settingsStatement", "syncedSettingNames"];
const NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const isPlainObject = (given) => given !== null && typeof given === "object" && !Array.isArray(given);

/** A field's value when nothing's said: its default, or what its kind starts at. */
function startValueOf(field) {
  if (field.defaultValue !== undefined) return field.valueKind === "rotation" ? { ...field.defaultValue } : field.defaultValue;
  if (field.valueKind === "boolean" || field.valueKind === "press") return false;
  if (field.valueKind === "choice") return field.choices[0];
  if (field.valueKind === "rotation") return { x: 0, y: 0, z: 0, w: 1 };
  if (field.valueKind === "number" || field.valueKind === "integer") return Math.min(Math.max(0, field.minimumNumber), field.maximumNumber);
  return 0;
}

/** Drives a vehicle from its driver's stick: forward and back on moveY, steering on moveX, brakes on isBraking. */
export function stickVehicleControls(input) {
  return { engineNumber: Number(input.moveY) || 0, steerNumber: -(Number(input.moveX) || 0), brakeNumber: input.isBraking ? 1 : 0 };
}

/**
 * A kind of character, checked. Give:
 *
 * - name: lowercase words joined by underscores, the same in the game and on its game server.
 * - bodyKind: "kinematic" (the default: the kind moves it with stepContext.moveAndSlide, and what it walks into
 *   is pushed, never pushes it back) or "dynamic" (a body physics moves, which the kind pushes with forces).
 * - stateFields: what the kind keeps of each character beyond the piece's own (its fuel, its stamina, its
 *   cooldowns), as @zaisma/net's fields: shared on the wire, so every side steps from the same.
 * - inputFields: what moves it, as @zaisma/net's input fields.
 * - step(character, input, stepContext): one fixed step of one character. character has id, own (the kind's fields,
 *   change them in place), velocity { x, y, z } (a kinematic one's), facingYawRad, isGrounded, airTickCount, and
 *   rigidBody and collider (the engine's). stepContext has moveAndSlide(character, movedM), castRay, castBall,
 *   overlapBall, bodyState(bodyId), characterState(characterId), setJoint(jointId, { isEnabled }),
 *   setLayer(character, collisionLayerName), tickDurationSec, tuning (the world's numbers), isInCharge, isReplay and emit.
 *   A field with isShared: false is the kind's own memory in each game, never sent nor compared: set by each step
 *   afresh, read by drawnCharacter and characterState (sprinting, stopped at deep water). It isn't put back on a replay.
 * - stepRiding(character, input, stepContext): one fixed step of a character sitting in a seat, to keep its own fields
 *   going (stamina back on a drive); it goes where its seat goes. Left out, a rider isn't stepped.
 * - canPushBodies: false for characters that never shove what they walk into (a parked handcart); true by default.
 * - vehicleControls(input, vehicle, stepContext): how a driver's input drives (answers { engineNumber, steerNumber,
 *   brakeNumber }, each -1 to 1); the stick's by default. vehicle is the body as stepContext.bodyState reads it, with its bodyId.
 * - isSteppedBeforeWorld: step before the world's first engine step instead of just after it (a dynamic kind that
 *   pushes with forces this step). Its queries then see where things were at the last step's start.
 */
export function defineCharacterKind(given) {
  if (given?.isCharacterKind === true) return given;
  if (!isPlainObject(given)) refuse("bad_character_kind", "A character kind is an object.", "characters", "Give defineCharacterKind({ name, inputFields, step }), or leave characters out for the piece's walk.");
  for (const key of Object.keys(given)) if (!KIND_KEYS.includes(key) && !EXTENSION_KEYS.includes(key)) refuse("bad_character_kind", `A character kind has no "${key}".`, `characters.${key}`, `It takes: ${KIND_KEYS.join(", ")}; and for a piece built on physics, ${EXTENSION_KEYS.join(", ")}.`);
  const { name, bodyKind = "kinematic", stateFields = [], inputFields, step, vehicleControls = stickVehicleControls, isSteppedBeforeWorld = false } = given;
  if (typeof name !== "string" || !NAME_PATTERN.test(name)) refuse("bad_character_kind", `The character kind's name is ${JSON.stringify(name)}.`, "characters.name", 'Give lowercase words joined by underscores, like "soldier".');
  if (!BODY_KINDS.includes(bodyKind)) refuse("bad_character_kind", `characters.bodyKind is ${JSON.stringify(bodyKind)}.`, "characters.bodyKind", 'Use "kinematic" (the kind moves it, with moveAndSlide) or "dynamic" (physics moves it, the kind pushes it).');
  if (!Array.isArray(stateFields) || stateFields.some((field) => !isPlainObject(field) || typeof field.name !== "string")) refuse("bad_character_kind", "characters.stateFields isn't a list of fields.", "characters.stateFields", "Give fields as @zaisma/net takes them, or leave it out.");
  for (const field of stateFields) if (CHARACTER_BASE_FIELD_NAMES.includes(field.name)) refuse("bad_character_kind", `characters.stateFields names "${field.name}", which every character has already.`, "characters.stateFields", `Give your own fields other names than: ${CHARACTER_BASE_FIELD_NAMES.join(", ")}.`);
  if (!Array.isArray(inputFields) || !inputFields.length) refuse("bad_character_kind", "characters.inputFields isn't a list of fields.", "characters.inputFields", 'Give what moves a character, like [{ name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 }].');
  if (typeof step !== "function") refuse("bad_character_kind", "characters.step isn't a function.", "characters.step", "Give step(character, input, stepContext): one fixed step of one character.");
  if (given.canPushBodies !== undefined && typeof given.canPushBodies !== "boolean") refuse("bad_character_kind", "characters.canPushBodies isn't true or false.", "characters.canPushBodies", "Give false for characters that walk into a parked cart without shoving it, or leave it out: they push what they walk into.");
  for (const field of stateFields) if (field.isShared !== undefined && typeof field.isShared !== "boolean") refuse("bad_character_kind", `characters.stateFields' "${field.name}" has isShared ${JSON.stringify(field.isShared)}.`, "characters.stateFields", "Give isShared: false for a field each step works out afresh and only this game shows (never sent), or leave it out.");
  for (const key of [...EXTENSION_KEYS.filter((each) => !EXTENSION_VALUE_KEYS.includes(each)), "vehicleControls", "stepRiding"]) if (given[key] !== undefined && typeof given[key] !== "function") refuse("bad_character_kind", `characters.${key} isn't a function.`, `characters.${key}`, "Give a function, or leave it out.");
  const groupNames = stateFields.filter((field) => Array.isArray(field.fields)).map((field) => field.name);
  return {
    ...given,
    isCharacterKind: true,
    name,
    bodyKind,
    stateFields,
    inputFields,
    step,
    vehicleControls,
    isSteppedBeforeWorld: Boolean(isSteppedBeforeWorld),
    /** Each character's own fields as they start. */
    startOwn: given.startOwn ?? (() => {
      const own = {};
      for (const field of stateFields) own[field.name] = groupNames.includes(field.name) ? Array.from({ length: field.count }, () => Object.fromEntries(field.fields.map((inner) => [inner.name, startValueOf(inner)]))) : startValueOf(field);
      return own;
    }),
    readOwn: given.readOwn ?? ((character) => character.own),
    writeOwn:
      given.writeOwn ??
      ((character, fields) => {
        for (const field of stateFields) if (fields[field.name] !== undefined) character.own[field.name] = groupNames.includes(field.name) ? fields[field.name].map((copy) => ({ ...copy })) : fields[field.name];
      }),
    /** What a character does with no input. */
    idleInput: Object.freeze(Object.fromEntries(inputFields.filter((field) => !Array.isArray(field.fields)).map((field) => [field.name, startValueOf(field)]))),
  };
}

const WALK_INPUT_FIELDS = [
  { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
  { name: "viewYawRad", valueKind: "angle", idleMode: "hold" },
  { name: "isRunning", valueKind: "boolean" },
  { name: "isBraking", valueKind: "boolean" },
  { name: "jump", valueKind: "press" },
];
/** How quickly a walker reaches the speed asked of it, on the ground and in the air, and turns to face where it goes. */
const GROUND_ACCELERATION_M_PER_SEC_PER_SEC = 40;
const AIR_ACCELERATION_M_PER_SEC_PER_SEC = 8;
const TURN_SPEED_RAD_PER_SEC = 12;
/** Steps after walking off an edge in which a jump still counts. */
const COYOTE_TICK_COUNT = 4;
/** How much faster running is than walking. */
const RUN_SPEED_PCT = 180;

/**
 * Where the player pushes, in the world, from a stick and where they look: moveY forward along the view, moveX to
 * the view's right, never more than 1 long.
 */
export function wishOf(input) {
  const forwardX = Math.sin(input.viewYawRad ?? 0);
  const forwardZ = Math.cos(input.viewYawRad ?? 0);
  let wishX = -forwardZ * (input.moveX ?? 0) + forwardX * (input.moveY ?? 0);
  let wishZ = forwardX * (input.moveX ?? 0) + forwardZ * (input.moveY ?? 0);
  const wishNumber = Math.hypot(wishX, wishZ);
  if (wishNumber > 1) {
    wishX /= wishNumber;
    wishZ /= wishNumber;
  }
  return { x: wishX, z: wishZ, lengthNumber: Math.min(wishNumber, 1) };
}

/**
 * The piece's own character kind: it walks (and runs) where the stick points along the view, jumps, steps up stairs,
 * climbs slopes up to the world's steepest, slides along walls, pushes what's in its way, rides what it stands on,
 * and drives what it sits in the first seat of. How fast and how high are the world's settings (walkSpeedMPerSec,
 * jumpHeightM). A game that moves its own way gives defineCharacterKind instead, and can call this one's step from
 * its own for the walking part.
 */
export function walkingCharacters() {
  return defineCharacterKind({
    name: "walking",
    bodyKind: "kinematic",
    inputFields: WALK_INPUT_FIELDS,
    step: walkStep,
  });
}

/** One step of walking: the speed the stick asks, gravity, a jump, the move, and where it faces. */
export function walkStep(character, input, stepContext) {
  const { tickDurationSec, tuning } = stepContext;
  const wish = wishOf(input);
  const speedMPerSec = tuning.walkSpeedMPerSec * (input.isRunning ? RUN_SPEED_PCT / 100 : 1);
  const velocity = character.velocity;
  const accelerationMPerSecPerSec = character.isGrounded ? GROUND_ACCELERATION_M_PER_SEC_PER_SEC : AIR_ACCELERATION_M_PER_SEC_PER_SEC;
  // In the air with nothing asked, a walker keeps the speed it left the ground with.
  if (character.isGrounded || wish.lengthNumber > 0.01) {
    const missingX = wish.x * speedMPerSec - velocity.x;
    const missingZ = wish.z * speedMPerSec - velocity.z;
    const missingMPerSec = Math.hypot(missingX, missingZ);
    const reachedNumber = missingMPerSec > 0 ? Math.min(1, (accelerationMPerSecPerSec * tickDurationSec) / missingMPerSec) : 0;
    velocity.x += missingX * reachedNumber;
    velocity.z += missingZ * reachedNumber;
  }
  if (input.jump && character.airTickCount <= COYOTE_TICK_COUNT && velocity.y <= tuning.jumpSpeedMPerSec * 0.5) {
    velocity.y = tuning.jumpSpeedMPerSec;
    character.airTickCount = COYOTE_TICK_COUNT + 1;
  } else velocity.y -= tuning.gravityMPerSecPerSec * tickDurationSec;
  const moved = stepContext.moveAndSlide(character, { x: velocity.x * tickDurationSec, y: velocity.y * tickDurationSec, z: velocity.z * tickDurationSec });
  // What a wall or the ground took away is gone from the speed too.
  velocity.x = Math.abs(moved.movedM.x) < 1e-6 ? 0 : moved.movedM.x / tickDurationSec;
  velocity.z = Math.abs(moved.movedM.z) < 1e-6 ? 0 : moved.movedM.z / tickDurationSec;
  if (moved.isGrounded && velocity.y <= 0) velocity.y = 0;
  // Its head met something: rising stops. (A wall it slides along takes a little of the rise, which isn't that.)
  else if (velocity.y > 0 && moved.movedM.y < velocity.y * tickDurationSec * 0.5) velocity.y = 0;
  character.isGrounded = moved.isGrounded && velocity.y <= 0;
  character.airTickCount = character.isGrounded ? 0 : Math.min(character.airTickCount + 1, 250);
  // A speed too small to see is none, so a walker standing still comes to rest and costs nothing.
  for (const axis of ["x", "y", "z"]) if (Math.abs(velocity[axis]) < 1e-3) velocity[axis] = 0;
  if (wish.lengthNumber > 0.1) {
    const turnRad = Math.atan2(Math.sin(Math.atan2(wish.x, wish.z) - character.facingYawRad), Math.cos(Math.atan2(wish.x, wish.z) - character.facingYawRad));
    const mostTurnRad = TURN_SPEED_RAD_PER_SEC * tickDurationSec;
    character.facingYawRad += Math.min(Math.max(turnRad, -mostTurnRad), mostTurnRad);
    character.facingYawRad = Math.atan2(Math.sin(character.facingYawRad), Math.cos(character.facingYawRad));
  }
}
