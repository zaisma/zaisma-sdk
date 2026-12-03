// A shape: what a kind of sync shares, declared field by field (a character's place and facing, a body's rotation,
// a player's input), never how. From the declaration the core knows how to check a value that came from someone
// else, put it on whole steps so every side holds exactly the same, pack it in a few bits (whole, or only what
// changed since a value the other side already has), blend two of them, and measure and fade a correction. The
// same in a player's game and on a game server. The reference is index.d.ts ("Shapes").
import { bitCountFor } from "./bits.js";
import { hashNumberOf, isPlainObject, refuse } from "./wire.js";

const VALUE_KINDS = ["number", "integer", "angle", "boolean", "choice", "rotation", "press"];
const FIELD_NAME_PATTERN = /^[a-z][A-Za-z0-9]{0,39}$/;
const FIELD_KEYS = ["name", "valueKind", "minimumNumber", "maximumNumber", "stepSizeNumber", "othersStepSizeNumber", "choices", "defaultValue", "snapAboveNumber", "toleranceNumber", "componentBitCount", "audience", "idleMode"];
const GROUP_KEYS = ["name", "fields", "copyCount"];
/** Fields one shape holds at most, a group's counted once for each of its copies. */
export const MAXIMUM_FIELD_COUNT = 256;
/** Copies one group holds at most. */
const MAXIMUM_GROUP_COUNT = 64;
/** Who a state's field is sent to: everyone, or only the player whose inputs move the thing. */
const AUDIENCES = ["all", "own"];
/** What an input's field is while a player's inputs have stopped coming: its default, or the last it was. */
const IDLE_MODES = ["default", "hold"];
const RADIAN_COUNT_PER_TURN = Math.PI * 2;
const ANGLE_BIT_COUNT = 16;
const ANGLE_STEP_COUNT = 2 ** ANGLE_BIT_COUNT;
/** A number with a step size is sent as a whole count of steps: at most this many, so it fits in 31 bits. */
const MAXIMUM_STEP_COUNT = 2 ** 31 - 1;
/** The three smaller parts of a rotation each lie within this of 0. */
const ROTATION_PART_LIMIT_NUMBER = Math.SQRT1_2;
const DEFAULT_ROTATION_BIT_COUNT = 10;
const IDENTITY_ROTATION = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const ROTATION_PART_NAMES = ["x", "y", "z", "w"];

const isFiniteNumber = (given) => typeof given === "number" && Number.isFinite(given);
const isRotation = (given) => isPlainObject(given) && ROTATION_PART_NAMES.every((name) => isFiniteNumber(given[name]));

// One number's bits as a 32-bit float, for numbers sent whole.
const floatView = new Float32Array(1);
const floatBitsView = new Int32Array(floatView.buffer);
const floatToBitsNumber = (givenNumber) => {
  floatView[0] = givenNumber;
  return floatBitsView[0];
};
const bitsToFloatNumber = (bitsNumber) => {
  floatBitsView[0] = bitsNumber;
  return floatView[0];
};

/** An angle in radians, wrapped into -PI up to PI. */
export function wrapAngle(angleRad) {
  const wrappedRad = (((angleRad + Math.PI) % RADIAN_COUNT_PER_TURN) + RADIAN_COUNT_PER_TURN) % RADIAN_COUNT_PER_TURN;
  return wrappedRad - Math.PI;
}

// ---- Rotations (quaternions as { x, y, z, w }) ----

function normalizedRotation(given) {
  const lengthNumber = Math.hypot(given.x, given.y, given.z, given.w);
  if (!(lengthNumber > 1e-9)) return { ...IDENTITY_ROTATION };
  return { x: given.x / lengthNumber, y: given.y / lengthNumber, z: given.z / lengthNumber, w: given.w / lengthNumber };
}

/** Two rotations, the second then the first: what turns by second, then by first. */
export function multiplyRotations(first, second) {
  return {
    x: first.w * second.x + first.x * second.w + first.y * second.z - first.z * second.y,
    y: first.w * second.y - first.x * second.z + first.y * second.w + first.z * second.x,
    z: first.w * second.z + first.x * second.y - first.y * second.x + first.z * second.w,
    w: first.w * second.w - first.x * second.x - first.y * second.y - first.z * second.z,
  };
}

const invertedRotation = (given) => ({ x: -given.x, y: -given.y, z: -given.z, w: given.w });

/** Two rotations blended the short way round: fractionNumber 0 is from, 1 is to, above 1 runs on past it. */
export function blendRotations(from, to, fractionNumber) {
  const dotNumber = from.x * to.x + from.y * to.y + from.z * to.z + from.w * to.w;
  const signNumber = dotNumber < 0 ? -1 : 1;
  return normalizedRotation({
    x: from.x + (to.x * signNumber - from.x) * fractionNumber,
    y: from.y + (to.y * signNumber - from.y) * fractionNumber,
    z: from.z + (to.z * signNumber - from.z) * fractionNumber,
    w: from.w + (to.w * signNumber - from.w) * fractionNumber,
  });
}

/** How far a rotation turns, in radians, from 0 to PI. */
const rotationAngleRad = (given) => 2 * Math.acos(Math.min(1, Math.abs(given.w)));

/** What a field takes, in words. */
function describe(field) {
  if (field.valueKind === "number") return `a number from ${field.minimumNumber} to ${field.maximumNumber}`;
  if (field.valueKind === "integer") return `a whole number from ${field.minimumNumber} to ${field.maximumNumber}`;
  if (field.valueKind === "angle") return "an angle in radians";
  if (field.valueKind === "choice") return `one of ${field.choices.map((choice) => `"${choice}"`).join(", ")}`;
  if (field.valueKind === "rotation") return "a rotation as { x, y, z, w }";
  return "true or false";
}

/** Whether a field takes a value as it is. */
function fits(field, given) {
  if (field.valueKind === "number") return isFiniteNumber(given) && given >= field.minimumNumber && given <= field.maximumNumber;
  if (field.valueKind === "integer") return Number.isInteger(given) && given >= field.minimumNumber && given <= field.maximumNumber;
  if (field.valueKind === "angle") return isFiniteNumber(given);
  if (field.valueKind === "choice") return field.choices.includes(given);
  if (field.valueKind === "rotation") return isRotation(given);
  return typeof given === "boolean";
}

/** One field's value made one it can be: a number held in its range, anything else that doesn't fit its default. */
function settle(field, given) {
  if (field.valueKind === "number" || field.valueKind === "integer") {
    if (!isFiniteNumber(given)) return field.defaultValue;
    const heldNumber = Math.min(Math.max(given, field.minimumNumber), field.maximumNumber);
    return field.valueKind === "integer" ? Math.round(heldNumber) : heldNumber;
  }
  if (field.valueKind === "angle") return isFiniteNumber(given) ? wrapAngle(given) : field.defaultValue;
  if (field.valueKind === "rotation") return isRotation(given) ? normalizedRotation(given) : { ...field.defaultValue };
  return fits(field, given) ? given : field.defaultValue;
}

function checkField(field, index, what, isPressAllowed, names, fieldPath = `${what}[${index}]`) {
  const bad = (message, fix) => refuse("bad_fields", message, fieldPath, fix);
  if (!isPlainObject(field)) bad(`${fieldPath} isn't a field.`, "Give { name, valueKind, ... } for each field.");
  for (const key of Object.keys(field)) if (!FIELD_KEYS.includes(key)) bad(`${fieldPath} has no "${key}".`, `A field takes: ${FIELD_KEYS.join(", ")}.`);
  const { name, valueKind } = field;
  if (typeof name !== "string" || !FIELD_NAME_PATTERN.test(name)) bad(`${fieldPath}'s name "${name}" isn't a field's name.`, 'Give a name in JavaScript\'s style, up to 40 characters, like "x" or "isGrounded".');
  if (names.has(name)) bad(`${what} names "${name}" twice.`, "Give each field once.");
  names.add(name);
  if (!VALUE_KINDS.includes(valueKind) || (valueKind === "press" && !isPressAllowed)) bad(`${fieldPath}'s valueKind is "${valueKind}".`, `Use: ${VALUE_KINDS.filter((kind) => kind !== "press" || isPressAllowed).join(", ")}.`);
  const shaped = { name, key: name, groupName: null, groupIndex: 0, fieldIndex: 0, audience: "all", idleMode: "default", valueKind, minimumNumber: null, maximumNumber: null, stepSizeNumber: null, choices: null, defaultValue: null, snapAboveNumber: null, toleranceNumber: null, toleranceStepCount: null, firstSlotIndex: 0, slotCount: 1, bitCount: 1, smallBitCount: 0, maximumStepCount: 1, isWrapping: false };
  const hasRange = valueKind === "number" || valueKind === "integer";
  if (hasRange) {
    const { minimumNumber, maximumNumber } = field;
    if (!isFiniteNumber(minimumNumber) || !isFiniteNumber(maximumNumber) || !(minimumNumber < maximumNumber)) bad(`${fieldPath} ("${name}") needs minimumNumber below maximumNumber: every number has a range.`, "Give the smallest and largest it can be, like minimumNumber: -500, maximumNumber: 500.");
    if (valueKind === "integer" && !(Number.isInteger(minimumNumber) && Number.isInteger(maximumNumber))) bad(`${fieldPath} ("${name}") is an integer with a range that isn't whole numbers.`, "Give whole numbers for minimumNumber and maximumNumber.");
    shaped.minimumNumber = minimumNumber;
    shaped.maximumNumber = maximumNumber;
  } else if (field.minimumNumber !== undefined || field.maximumNumber !== undefined) bad(`${fieldPath} ("${name}") is a ${valueKind}, which has no range.`, "Leave minimumNumber and maximumNumber out.");
  if (valueKind === "number" && field.stepSizeNumber !== undefined) {
    if (!isFiniteNumber(field.stepSizeNumber) || field.stepSizeNumber <= 0) bad(`${fieldPath} ("${name}")'s stepSizeNumber isn't a number above 0.`, "Give how fine it's sent, like 0.01 for a place to the centimetre, or leave it out to send it whole.");
    const stepCount = Math.ceil((shaped.maximumNumber - shaped.minimumNumber) / field.stepSizeNumber - 1e-9);
    if (stepCount > MAXIMUM_STEP_COUNT) bad(`${fieldPath} ("${name}") has more than 2,147,483,647 steps in its range.`, "Give a larger stepSizeNumber or a smaller range.");
    shaped.stepSizeNumber = field.stepSizeNumber;
    shaped.maximumStepCount = stepCount;
    shaped.bitCount = bitCountFor(stepCount);
  } else if (field.stepSizeNumber !== undefined) bad(`${fieldPath} ("${name}") is a ${valueKind}, which has no stepSizeNumber.`, "Leave stepSizeNumber out.");
  else if (valueKind === "number") shaped.bitCount = 32;
  if (valueKind === "integer") {
    shaped.maximumStepCount = shaped.maximumNumber - shaped.minimumNumber;
    if (shaped.maximumStepCount > MAXIMUM_STEP_COUNT) bad(`${fieldPath} ("${name}") has a range wider than 2,147,483,647.`, "Give a smaller range.");
    shaped.bitCount = bitCountFor(shaped.maximumStepCount);
  }
  if (valueKind === "angle") {
    shaped.bitCount = ANGLE_BIT_COUNT;
    shaped.maximumStepCount = ANGLE_STEP_COUNT - 1;
    shaped.isWrapping = true;
  }
  if (valueKind === "choice") {
    const { choices } = field;
    if (!Array.isArray(choices) || choices.length < 2 || choices.length > 255 || choices.some((choice) => typeof choice !== "string" || !choice.length || choice.length > 40) || new Set(choices).size !== choices.length) {
      bad(`${fieldPath} ("${name}") needs choices: 2 to 255 different words.`, 'Give the words it can be, like choices: ["idle", "run", "jump"].');
    }
    shaped.choices = [...choices];
    shaped.maximumStepCount = choices.length - 1;
    shaped.bitCount = bitCountFor(choices.length - 1);
  } else if (field.choices !== undefined) bad(`${fieldPath} ("${name}") is a ${valueKind}, which has no choices.`, "Leave choices out.");
  if (valueKind === "rotation") {
    const componentBitCount = field.componentBitCount ?? DEFAULT_ROTATION_BIT_COUNT;
    if (!Number.isInteger(componentBitCount) || componentBitCount < 6 || componentBitCount > 16) bad(`${fieldPath} ("${name}")'s componentBitCount isn't a whole number from 6 to 16.`, "Leave it out for 10 bits a part (about a fifth of a degree), or give more for finer turns.");
    shaped.slotCount = 4;
    shaped.bitCount = componentBitCount;
    shaped.maximumStepCount = 2 ** componentBitCount - 1;
  } else if (field.componentBitCount !== undefined) bad(`${fieldPath} ("${name}") is a ${valueKind}, which has no componentBitCount.`, "Leave componentBitCount out.");
  // A change small enough goes in half the bits; whole-float numbers and tiny fields always go whole.
  shaped.smallBitCount = shaped.bitCount >= 8 && shaped.bitCount < 32 ? Math.ceil(shaped.bitCount / 2) : 0;
  if (field.snapAboveNumber !== undefined) {
    if (!(valueKind === "number" || valueKind === "angle" || valueKind === "rotation") || !isFiniteNumber(field.snapAboveNumber) || field.snapAboveNumber <= 0) bad(`${fieldPath} ("${name}")'s snapAboveNumber isn't a number above 0 on a number, an angle or a rotation.`, "Give how big a correction jumps instead of easing, like snapAboveNumber: 2 for two metres (radians for an angle or a rotation).");
    shaped.snapAboveNumber = field.snapAboveNumber;
  }
  if (field.toleranceNumber !== undefined) {
    if (!(valueKind === "number" || valueKind === "angle" || valueKind === "rotation") || !isFiniteNumber(field.toleranceNumber) || field.toleranceNumber < 0) bad(`${fieldPath} ("${name}")'s toleranceNumber isn't a number from 0 on a number, an angle or a rotation.`, "Give how far a player's game may be off the word in this field before it goes back, like toleranceNumber: 0.03 for three centimetres (radians for an angle or a rotation).");
    shaped.toleranceNumber = field.toleranceNumber;
    if (valueKind === "number" && shaped.stepSizeNumber !== null) shaped.toleranceStepCount = Math.ceil(field.toleranceNumber / shaped.stepSizeNumber - 1e-9);
    if (valueKind === "angle") shaped.toleranceStepCount = Math.ceil((field.toleranceNumber / RADIAN_COUNT_PER_TURN) * ANGLE_STEP_COUNT - 1e-9);
  }
  if (field.audience !== undefined) {
    if (isPressAllowed || !AUDIENCES.includes(field.audience)) bad(`${fieldPath} ("${name}")'s audience is ${JSON.stringify(field.audience)}.`, isPressAllowed ? "An input goes only to whoever is in charge: leave audience out." : `Use: ${AUDIENCES.join(", ")}. "own" sends a field only to the player whose inputs move the thing (ammo, cooldowns); everyone else gets what they draw.`);
    shaped.audience = field.audience;
  }
  if (field.idleMode !== undefined) {
    if (!isPressAllowed || !IDLE_MODES.includes(field.idleMode) || (valueKind === "press" && field.idleMode !== "default")) bad(`${fieldPath} ("${name}")'s idleMode is ${JSON.stringify(field.idleMode)}.`, !isPressAllowed ? "idleMode is for an input's fields: leave it out of a state." : `Use: ${IDLE_MODES.join(", ")}. "hold" keeps the last value while a player's inputs have stopped coming (where they aim, a chosen weapon); a press never holds.`);
    shaped.idleMode = field.idleMode;
  }
  shaped.others = null;
  if (field.othersStepSizeNumber !== undefined) {
    // Exact for the thing's own player (its replay needs every bit), on a coarser grain for everyone else (they only draw it).
    const othersStepSizeNumber = field.othersStepSizeNumber;
    if (valueKind !== "number" || isPressAllowed) bad(`${fieldPath} ("${name}") is a ${isPressAllowed ? "an input's field" : valueKind}, which has no othersStepSizeNumber.`, "othersStepSizeNumber is for a state's number: leave it out.");
    if (!isFiniteNumber(othersStepSizeNumber) || othersStepSizeNumber <= 0 || (shaped.stepSizeNumber !== null && (othersStepSizeNumber <= shaped.stepSizeNumber || Math.abs(othersStepSizeNumber / shaped.stepSizeNumber - Math.round(othersStepSizeNumber / shaped.stepSizeNumber)) > 1e-6))) {
      bad(`${fieldPath} ("${name}")'s othersStepSizeNumber is ${JSON.stringify(othersStepSizeNumber)}.`, shaped.stepSizeNumber === null ? "Give how fine everyone but its own player gets it, above 0, like 0.015625 for a 1/64 m grid." : `Give a whole number of times its stepSizeNumber (${shaped.stepSizeNumber}), above it: how fine everyone but its own player gets it.`);
    }
    if (field.audience === "own") bad(`${fieldPath} ("${name}") has audience "own" and an othersStepSizeNumber.`, "Leave one out: audience \"own\" sends it to its player alone, othersStepSizeNumber sends everyone else a coarser copy.");
    const othersMaximumStepCount = Math.ceil((shaped.maximumNumber - shaped.minimumNumber) / othersStepSizeNumber - 1e-9);
    if (othersMaximumStepCount > MAXIMUM_STEP_COUNT) bad(`${fieldPath} ("${name}")'s othersStepSizeNumber makes more than 2,147,483,647 steps in its range.`, "Give a larger othersStepSizeNumber or a smaller range.");
    const othersBitCount = bitCountFor(othersMaximumStepCount);
    shaped.others = { valueKind: "number", stepSizeNumber: othersStepSizeNumber, minimumNumber: shaped.minimumNumber, maximumNumber: shaped.maximumNumber, maximumStepCount: othersMaximumStepCount, bitCount: othersBitCount, smallBitCount: othersBitCount >= 8 && othersBitCount < 32 ? Math.ceil(othersBitCount / 2) : 0, slotCount: 1, isWrapping: false };
  }
  const rangeDefaultNumber = hasRange ? Math.min(Math.max(0, shaped.minimumNumber), shaped.maximumNumber) : 0;
  const fallback = { number: rangeDefaultNumber, integer: rangeDefaultNumber, angle: 0, boolean: false, press: false, choice: shaped.choices?.[0], rotation: IDENTITY_ROTATION }[valueKind];
  if (field.defaultValue === undefined) shaped.defaultValue = fallback;
  else if (!fits(shaped, field.defaultValue)) bad(`${fieldPath} ("${name}")'s defaultValue ${JSON.stringify(field.defaultValue)} isn't one it can be.`, `Give ${describe(shaped)}.`);
  else shaped.defaultValue = valueKind === "rotation" ? Object.freeze(normalizedRotation(field.defaultValue)) : field.defaultValue;
  return shaped;
}

/**
 * Checks a declared list of fields and answers the shape the rest of the core works from. what names the
 * declaration in errors ("stateFields"); isPressAllowed says whether "press" fields may be in it (inputs only).
 * A field may be a group, { name, fields, copyCount }: copyCount copies of its fields, held as a list of objects on the
 * value (two weapon slots, four abilities). A shape's value lives as whole numbers (slots), one for most fields and
 * four for a rotation: toSlots puts a value there and fromSlots reads it back, so every side holds the very same
 * value after its trip.
 */
export function defineShape(fields, { what, isPressAllowed }) {
  if (!Array.isArray(fields) || !fields.length) refuse("bad_fields", `${what} is a list of 1 to ${MAXIMUM_FIELD_COUNT} fields.`, what, 'Give fields like [{ name: "x", valueKind: "number", minimumNumber: -500, maximumNumber: 500, stepSizeNumber: 0.01 }].');
  const names = new Set();
  const shapeFields = [];
  /** The groups, each with its copies' count and its fields as declared (one copy's). */
  const groups = [];
  fields.forEach((declared, index) => {
    const fieldPath = `${what}[${index}]`;
    if (isPlainObject(declared) && declared.fields !== undefined) {
      for (const key of Object.keys(declared)) if (!GROUP_KEYS.includes(key)) refuse("bad_fields", `${fieldPath} is a group, which has no "${key}".`, fieldPath, `A group takes: ${GROUP_KEYS.join(", ")}.`);
      const { name, copyCount } = declared;
      if (typeof name !== "string" || !FIELD_NAME_PATTERN.test(name)) refuse("bad_fields", `${fieldPath}'s name "${name}" isn't a field's name.`, fieldPath, 'Give a name in JavaScript\'s style, up to 40 characters, like "weapons".');
      if (names.has(name)) refuse("bad_fields", `${what} names "${name}" twice.`, fieldPath, "Give each field once.");
      names.add(name);
      if (!Number.isInteger(copyCount) || copyCount < 1 || copyCount > MAXIMUM_GROUP_COUNT) refuse("bad_fields", `${fieldPath} ("${name}")'s copyCount is ${JSON.stringify(copyCount)}.`, `${fieldPath}.copyCount`, `Give how many copies of its fields it holds, from 1 to ${MAXIMUM_GROUP_COUNT}.`);
      if (!Array.isArray(declared.fields) || !declared.fields.length) refuse("bad_fields", `${fieldPath} ("${name}") has no fields.`, `${fieldPath}.fields`, "Give the fields one copy holds, like [{ name: \"ammoCount\", valueKind: \"integer\", minimumNumber: 0, maximumNumber: 200 }].");
      const groupNames = new Set();
      const copyFields = declared.fields.map((inner, innerIndex) => {
        if (isPlainObject(inner) && inner.fields !== undefined) refuse("bad_fields", `${fieldPath}.fields[${innerIndex}] is a group inside a group.`, `${fieldPath}.fields[${innerIndex}]`, "Groups hold fields only: give the inner group's fields here, or make it a group of its own beside this one.");
        const checked = checkField(inner, innerIndex, what, isPressAllowed, groupNames, `${fieldPath}.fields[${innerIndex}]`);
        if (checked.valueKind === "press") refuse("bad_fields", `${fieldPath}.fields[${innerIndex}] ("${checked.name}") is a press inside a group.`, `${fieldPath}.fields[${innerIndex}]`, "Put presses at the top of the input, beside the group.");
        return inner;
      });
      groups.push({ name, copyCount, fieldCount: copyFields.length });
      for (let groupIndex = 0; groupIndex < copyCount; groupIndex += 1) {
        copyFields.forEach((inner, innerIndex) => {
          const shaped = checkField(inner, innerIndex, what, isPressAllowed, new Set(), `${fieldPath}.fields[${innerIndex}]`);
          shaped.key = `${name}[${groupIndex}].${shaped.name}`;
          shaped.groupName = name;
          shaped.groupIndex = groupIndex;
          shapeFields.push(shaped);
        });
      }
      return;
    }
    shapeFields.push(checkField(declared, index, what, isPressAllowed, names, fieldPath));
  });
  if (shapeFields.length > MAXIMUM_FIELD_COUNT) refuse("bad_fields", `${what} holds ${shapeFields.length} fields, a group's counted once for each copy: at most ${MAXIMUM_FIELD_COUNT}.`, what, "Leave out what nobody needs to share, or pack small values into one integer field.");
  let slotCount = 0;
  let wholeBitCount = 0;
  shapeFields.forEach((field, fieldIndex) => {
    field.fieldIndex = fieldIndex;
    field.firstSlotIndex = slotCount;
    slotCount += field.slotCount;
    wholeBitCount += field.valueKind === "rotation" ? 2 + 3 * field.bitCount : field.bitCount;
  });
  const byName = new Map(shapeFields.filter((field) => field.groupName === null).map((field) => [field.name, field]));
  const groupByName = new Map(groups.map((group) => [group.name, group]));
  const topNames = [...names];
  const pressNames = shapeFields.filter((field) => field.valueKind === "press").map((field) => field.name);
  const warnedKeys = new Set();
  const steppedWarnedKeys = new Set();
  const easedFields = shapeFields.filter((field) => field.valueKind === "number" || field.valueKind === "angle" || field.valueKind === "rotation");
  /** The fields only the thing's own player gets: never sent to anyone else. */
  const ownFields = shapeFields.filter((field) => field.audience === "own");
  /** Fields everyone but the thing's own player gets on a coarser grain (othersStepSizeNumber). */
  const coarseFields = shapeFields.filter((field) => field.others !== null);
  // Whether a record says if it's for the thing's own player: it is when some field goes to them alone, or differently.
  const hasOwnFields = ownFields.length > 0 || coarseFields.length > 0;
  const holdFields = shapeFields.filter((field) => field.idleMode === "hold");
  const isSentTo = (field, isOwnerView) => isOwnerView || field.audience === "all";
  const publicFieldCount = shapeFields.length - ownFields.length;

  /** A field's value on a value as the game holds it (a group's copy is an object in a list). */
  const valueOf = (field, shapedValue) => (field.groupName === null ? shapedValue?.[field.name] : shapedValue?.[field.groupName]?.[field.groupIndex]?.[field.name]);
  /** Puts a field's value on a value, making its group's list and copy when they aren't there. */
  const putValue = (field, shapedValue, fieldValue) => {
    if (field.groupName === null) shapedValue[field.name] = fieldValue;
    else {
      let copies = shapedValue[field.groupName];
      if (!Array.isArray(copies)) copies = shapedValue[field.groupName] = [];
      let copy = copies[field.groupIndex];
      if (!isPlainObject(copy)) copy = copies[field.groupIndex] = {};
      copy[field.name] = fieldValue;
    }
  };
  /** A value with every group's list and copies in place, ready to fill. */
  const blankValue = () => {
    const shapedValue = {};
    for (const group of groups) shapedValue[group.name] = Array.from({ length: group.copyCount }, () => ({}));
    return shapedValue;
  };
  /** A field's offset (a difference, a correction) is kept by its key: its name, or its group's place and its name. */
  const offsetOf = (field, offset) => offset[field.key];

  /** The slots every field holds at its default: what a viewer has of a field it's never sent. */
  const defaultSlots = new Int32Array(slotCount);

  /** One field's value as its whole numbers. */
  function fieldToSlots(field, fieldValue, slots, firstIndex) {
    const slotIndex = firstIndex + field.firstSlotIndex;
    if (field.valueKind === "number") slots[slotIndex] = field.stepSizeNumber === null ? floatToBitsNumber(fieldValue) : Math.min(Math.round((fieldValue - field.minimumNumber) / field.stepSizeNumber), field.maximumStepCount);
    else if (field.valueKind === "integer") slots[slotIndex] = fieldValue - field.minimumNumber;
    else if (field.valueKind === "angle") slots[slotIndex] = Math.round(((fieldValue + Math.PI) / RADIAN_COUNT_PER_TURN) * ANGLE_STEP_COUNT) % ANGLE_STEP_COUNT;
    else if (field.valueKind === "choice") slots[slotIndex] = field.choices.indexOf(fieldValue);
    else if (field.valueKind === "rotation") {
      // The largest part is left out (it follows from the other three); the rotation is turned so it's above 0.
      const parts = [fieldValue.x, fieldValue.y, fieldValue.z, fieldValue.w];
      let largestIndex = 0;
      for (let index = 1; index < 4; index += 1) if (Math.abs(parts[index]) > Math.abs(parts[largestIndex])) largestIndex = index;
      const signNumber = parts[largestIndex] < 0 ? -1 : 1;
      slots[slotIndex] = largestIndex;
      let placedCount = 0;
      for (let index = 0; index < 4; index += 1) {
        if (index === largestIndex) continue;
        const sharedNumber = Math.min(Math.max((parts[index] * signNumber) / ROTATION_PART_LIMIT_NUMBER, -1), 1) * 0.5 + 0.5;
        placedCount += 1;
        slots[slotIndex + placedCount] = Math.round(sharedNumber * field.maximumStepCount);
      }
      // On its steps, the part left out must still be the largest when it's worked out again from the other three:
      // otherwise the same rotation would be put another way the next time, and never settle. A part that would
      // outgrow it moves a step toward 0 until it doesn't.
      const partOf = (offsetIndex) => (slots[slotIndex + offsetIndex] / field.maximumStepCount - 0.5) * 2 * ROTATION_PART_LIMIT_NUMBER;
      for (let tryCount = 0; tryCount < 64; tryCount += 1) {
        const leftOutNumber = Math.sqrt(Math.max(0, 1 - partOf(1) ** 2 - partOf(2) ** 2 - partOf(3) ** 2));
        let outgrownOffsetIndex = 0;
        for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) if (Math.abs(partOf(offsetIndex)) >= leftOutNumber - 1e-9) outgrownOffsetIndex = offsetIndex;
        if (!outgrownOffsetIndex) break;
        slots[slotIndex + outgrownOffsetIndex] += slots[slotIndex + outgrownOffsetIndex] > field.maximumStepCount / 2 ? -1 : 1;
      }
    } else slots[slotIndex] = fieldValue ? 1 : 0;
  }
  for (const field of shapeFields) fieldToSlots(field, field.defaultValue, defaultSlots, 0);

  /** One field's value read back from its whole numbers. */
  function fieldFromSlots(field, slots, firstIndex) {
    const slotIndex = firstIndex + field.firstSlotIndex;
    const stored = slots[slotIndex];
    if (field.valueKind === "number") return field.stepSizeNumber === null ? bitsToFloatNumber(stored) : Math.min(field.minimumNumber + stored * field.stepSizeNumber, field.maximumNumber);
    if (field.valueKind === "integer") return field.minimumNumber + stored;
    if (field.valueKind === "angle") return (stored / ANGLE_STEP_COUNT) * RADIAN_COUNT_PER_TURN - Math.PI;
    if (field.valueKind === "choice") return field.choices[stored] ?? field.defaultValue;
    if (field.valueKind === "rotation") {
      const parts = [0, 0, 0, 0];
      let squaredSumNumber = 0;
      let placedCount = 0;
      for (let index = 0; index < 4; index += 1) {
        if (index === stored) continue;
        placedCount += 1;
        parts[index] = (slots[slotIndex + placedCount] / field.maximumStepCount - 0.5) * 2 * ROTATION_PART_LIMIT_NUMBER;
        squaredSumNumber += parts[index] * parts[index];
      }
      parts[stored & 3] = Math.sqrt(Math.max(0, 1 - squaredSumNumber));
      return normalizedRotation({ x: parts[0], y: parts[1], z: parts[2], w: parts[3] });
    }
    return stored === 1;
  }

  /** A number field's slot as the coarser grain everyone but its own player gets, and back. */
  const numberOfSlot = (field, stored) => (field.stepSizeNumber === null ? bitsToFloatNumber(stored) : Math.min(field.minimumNumber + stored * field.stepSizeNumber, field.maximumNumber));
  const slotOfNumber = (field, numberValue) => (field.stepSizeNumber === null ? floatToBitsNumber(numberValue) : Math.min(Math.max(Math.round((numberValue - field.minimumNumber) / field.stepSizeNumber), 0), field.maximumStepCount));
  const coarseOf = (field, stored) => Math.min(Math.max(Math.round((numberOfSlot(field, stored) - field.minimumNumber) / field.others.stepSizeNumber), 0), field.others.maximumStepCount);
  const slotOfCoarse = (field, coarse) => slotOfNumber(field, Math.min(field.minimumNumber + coarse * field.others.stepSizeNumber, field.maximumNumber));
  /** What goes on the wire of a field for one view: the field itself, or its coarser grain for everyone but its own player. */
  const wireOf = (field, isOwnerView) => (isOwnerView || field.others === null ? null : field.others);

  /** Whether a field's slots differ from base's. */
  const isFieldChanged = (field, slots, slotIndex, baseSlots, baseIndex) => {
    for (let offsetIndex = 0; offsetIndex < field.slotCount; offsetIndex += 1) if (slots[slotIndex + offsetIndex] !== baseSlots[baseIndex + offsetIndex]) return true;
    return false;
  };

  /** A slot's new value, known to differ from base: half the bits when the change is small, else whole. */
  function writeChangedSlot(writer, field, stored, base) {
    if (!field.smallBitCount) return writer.bits(stored, field.bitCount);
    let changeNumber = stored - base;
    if (field.isWrapping) changeNumber = ((((changeNumber + ANGLE_STEP_COUNT / 2) % ANGLE_STEP_COUNT) + ANGLE_STEP_COUNT) % ANGLE_STEP_COUNT) - ANGLE_STEP_COUNT / 2;
    const smallLimitNumber = 2 ** (field.smallBitCount - 1);
    const isSmall = changeNumber >= -smallLimitNumber && changeNumber < smallLimitNumber;
    writer.flag(isSmall);
    if (isSmall) writer.signed(changeNumber, field.smallBitCount);
    else writer.bits(stored, field.bitCount);
  }

  function readChangedSlot(reader, field, base) {
    if (!field.smallBitCount) return reader.bits(field.bitCount) | 0;
    if (!reader.flag()) return reader.bits(field.bitCount);
    const changed = base + reader.signed(field.smallBitCount);
    return field.isWrapping ? ((changed % ANGLE_STEP_COUNT) + ANGLE_STEP_COUNT) % ANGLE_STEP_COUNT : changed;
  }

  /** A slot's change from a value the reader has: nothing when it's the same, half the bits when it's small, else whole. */
  function writeSlotChange(writer, field, stored, base) {
    if (field.bitCount === 1) return writer.bits(stored, 1);
    if (stored === base) return writer.flag(false);
    writer.flag(true);
    writeChangedSlot(writer, field, stored, base);
  }

  function readSlotChange(reader, field, base) {
    if (field.bitCount === 1) return reader.bits(1);
    if (!reader.flag()) return base;
    return readChangedSlot(reader, field, base);
  }

  /** Holds a slot read from someone else within what its field can be. */
  const heldSlot = (field, slotOffsetIndex, stored) => {
    if (field.bitCount === 32) return stored | 0;
    if (field.valueKind === "rotation" && slotOffsetIndex === 0) return stored & 3;
    return Math.min(Math.max(stored, 0), field.maximumStepCount);
  };

  /** Where a field is, in words for an error: its name, and its place in the declaration. */
  const placeOf = (field) => `${field.key} (field ${field.fieldIndex + 1} of ${shapeFields.length})`;

  /** A value's fields, settled one by one into a value with every group in place: what the game's own code and the steps read. */
  function settledValue(given, into) {
    const source = isPlainObject(given) ? given : {};
    const shapedValue = into ?? blankValue();
    for (const field of shapeFields) putValue(field, shapedValue, settle(field, valueOf(field, source)));
    return shapedValue;
  }

  /** Checks the names in the game's own changes: a top field, or a group as a list of objects of its fields. */
  function checkNames(changes, changesName) {
    if (!isPlainObject(changes)) refuse("bad_value", `${changesName} isn't an object of fields.`, changesName, `Give fields of ${what}, like { ${shapeFields[0].key}: ${JSON.stringify(shapeFields[0].defaultValue)} }.`);
    for (const [name, given] of Object.entries(changes)) {
      const group = groupByName.get(name);
      if (group) {
        if (!Array.isArray(given) || given.length > group.copyCount || given.some((copy) => copy !== undefined && copy !== null && !isPlainObject(copy))) refuse("bad_value", `${changesName}.${name} isn't a list of up to ${group.copyCount} objects.`, `${changesName}.${name}`, `Give ${name} as a list of ${group.copyCount} objects of its fields.`);
        given.forEach((copy, groupIndex) => {
          for (const innerName of Object.keys(copy ?? {})) if (!shapeFields.some((field) => field.groupName === name && field.groupIndex === groupIndex && field.name === innerName)) refuse("bad_value", `${what}'s group "${name}" has no field "${innerName}".`, `${changesName}.${name}[${groupIndex}].${innerName}`, `Its fields: ${shapeFields.filter((field) => field.groupName === name && field.groupIndex === 0).map((field) => field.name).join(", ")}.`);
        });
        continue;
      }
      if (!byName.has(name)) refuse("bad_value", `${what} has no field "${name}".`, `${changesName}.${name}`, `Its fields: ${topNames.join(", ")}. A state the game's own simulation holds more of: pass it through pick(state) first, which keeps only these.`);
    }
  }

  /** The fields given in changes, each with its value: a group's only where a copy gives it. */
  function* givenFields(changes) {
    for (const field of shapeFields) {
      if (field.groupName === null) {
        if (Object.hasOwn(changes, field.name)) yield [field, changes[field.name]];
      } else {
        const copy = changes[field.groupName]?.[field.groupIndex];
        if (isPlainObject(copy) && Object.hasOwn(copy, field.name)) yield [field, copy[field.name]];
      }
    }
  }

  const shape = {
    what,
    fields: shapeFields,
    groups,
    byName,
    pressNames,
    /** The fields only a thing's own player gets (audience "own"). */
    ownFields,
    coarseFields,
    hasOwnFields,
    /** How many whole numbers one value takes. */
    slotCount,
    /** How many bits one value takes sent whole. */
    wholeBitCount,
    /** Each field at its default, as whole numbers. */
    defaultSlots,
    /** How a value's whole numbers are laid out, as plain JSON: kept beside values that outlive this version of the game, for slotsFromLayout. */
    layout: shapeFields.map((field) => ({ key: field.key, value_kind: field.valueKind, minimum_number: field.minimumNumber, maximum_number: field.maximumNumber, step_size_number: field.stepSizeNumber, choices: field.choices, maximum_step_count: field.maximumStepCount, slot_count: field.slotCount })),
    /**
     * A value kept under another layout (the game's earlier version's), as this shape's whole numbers: a field both have
     * keeps what it held, held to what it can be now; one only this shape has starts at its default. Null when the kept
     * numbers aren't that layout's.
     */
    slotsFromLayout(layout, keptSlots) {
      if (!Array.isArray(layout) || !Array.isArray(keptSlots)) return null;
      const keptValues = new Map();
      let firstSlotIndex = 0;
      for (const kept of layout) {
        if (!kept || !Number.isInteger(kept.slot_count)) return null;
        const field = { valueKind: kept.value_kind, minimumNumber: kept.minimum_number, maximumNumber: kept.maximum_number, stepSizeNumber: kept.step_size_number, choices: kept.choices, maximumStepCount: kept.maximum_step_count, firstSlotIndex, defaultValue: undefined };
        keptValues.set(kept.key, fieldFromSlots(field, keptSlots, 0));
        firstSlotIndex += kept.slot_count;
      }
      if (firstSlotIndex !== keptSlots.length) return null;
      const slots = Int32Array.from(defaultSlots);
      for (const field of shapeFields) if (keptValues.has(field.key)) fieldToSlots(field, settle(field, keptValues.get(field.key)), slots, 0);
      return slots;
    },
    /** What two sides must agree on to read each other: every field's name, kind, range, steps and audience. */
    hashNumber: hashNumberOf(JSON.stringify(shapeFields.map((field) => [field.key, field.valueKind, field.minimumNumber, field.maximumNumber, field.stepSizeNumber, field.choices, field.valueKind === "rotation" ? field.bitCount : 0, field.audience === "own" ? 1 : 0, ...(field.others ? [field.others.stepSizeNumber] : [])]))),

    /** Every field at its default. */
    defaults() {
      const shapedValue = blankValue();
      for (const field of shapeFields) putValue(field, shapedValue, field.valueKind === "rotation" ? { ...field.defaultValue } : field.defaultValue);
      return shapedValue;
    },
    /** Only the fields this shape has, from a value that may hold more (a simulation's own): nothing is checked or changed. */
    pick(given) {
      const picked = {};
      if (!isPlainObject(given)) return picked;
      for (const name of topNames) if (Object.hasOwn(given, name)) picked[name] = given[name];
      return picked;
    },
    /**
     * A value from someone else (another player, or the game's own step answering), made one the shape can hold:
     * every field there, numbers held in range, anything unknown left out, anything that doesn't fit its default.
     * It never throws: what's sent by others is never trusted.
     */
    settle: (given) => settledValue(given),
    /** Checks the game's own changes to a value, so a mistake is said at once: throws on a field it doesn't have or a value it can't hold. */
    check(changes, changesName) {
      checkNames(changes, changesName);
      for (const [field, given] of givenFields(changes)) {
        if (!fits(field, given)) refuse("bad_value", `${changesName}.${field.key} is ${JSON.stringify(given)}.`, `${changesName}.${field.key}`, `Give ${describe(field)}.`);
      }
      return changes;
    },
    /**
     * The game's own changes to a value: a field it doesn't have is a mistake, said at once; a value a field can't
     * hold (a stick a hair past its range, a shield past its most) is held to what the field can be, with a word in
     * the console the first time for each field, never thrown. ownerText says whose it is in that word ("the
     * character bot:1 of the kind soldiers"). Answers the changes as they'll be held, groups as lists.
     */
    held(changes, changesName, ownerText = null) {
      checkNames(changes, changesName);
      const heldChanges = {};
      for (const [field, given] of givenFields(changes)) {
        if (!fits(field, given) && !warnedKeys.has(field.key)) {
          warnedKeys.add(field.key);
          console.warn(`@zaisma/net: ${changesName}.${field.key} was ${JSON.stringify(given)}${ownerText ? ` for ${ownerText}` : ""}, which isn't ${describe(field)}: ${placeOf(field)} of ${what}. It's held to what the field can be. (Said once.)`);
        }
        putValue(field, heldChanges, settle(field, given));
      }
      return heldChanges;
    },
    /**
     * Says once, naming the field, when a step left a value its field can't hold (a fraction in a whole number, a
     * number past its range): it's held on the wire, so every side quietly differs from what the step meant.
     */
    warnUnfit(given, ownerText) {
      if (!isPlainObject(given)) return;
      for (const field of shapeFields) {
        if (steppedWarnedKeys.has(field.key)) continue;
        const steppedValue = valueOf(field, given);
        if (steppedValue === undefined || fits(field, steppedValue)) continue;
        steppedWarnedKeys.add(field.key);
        console.warn(`@zaisma/net: a step left ${field.key} at ${JSON.stringify(steppedValue)}${ownerText ? ` on ${ownerText}` : ""}, which isn't ${describe(field)}: ${placeOf(field)} of ${what}. Every side holds it to ${JSON.stringify(settle(field, steppedValue))}, so the step's own number never travels: keep it within the field, or declare the field to hold it. (Said once.)`);
      }
    },
    /** A value's changes laid over a whole value: groups copy by copy, field by field. */
    merged(whole, changes) {
      const next = settledValue(whole);
      for (const [field, given] of givenFields(changes)) putValue(field, next, given);
      return next;
    },
    /** A value (settled first) as whole numbers, written into slots from firstIndex on. */
    toSlots(given, slots, firstIndex = 0) {
      const source = isPlainObject(given) ? given : {};
      for (const field of shapeFields) fieldToSlots(field, settle(field, valueOf(field, source)), slots, firstIndex);
      return slots;
    },
    /** The value its whole numbers stand for. With into, that value is filled again instead of a new one made: whoever reads it mustn't keep it. */
    fromSlots(slots, firstIndex = 0, into = null) {
      const shapedValue = into ?? blankValue();
      for (const field of shapeFields) {
        const fieldValue = fieldFromSlots(field, slots, firstIndex);
        if (field.groupName === null) shapedValue[field.name] = fieldValue;
        else putValue(field, shapedValue, fieldValue);
      }
      return shapedValue;
    },
    /** A value as it is after its trip: settled and on the shape's steps. */
    onSteps(given) {
      return shape.fromSlots(shape.toSlots(given, new Int32Array(slotCount)));
    },
    /** Whether two values' fields everyone gets (audience "all") have the same whole numbers. */
    isPublicSame(firstSlots, firstIndex, secondSlots, secondIndex) {
      for (const field of shapeFields) {
        if (field.audience !== "all") continue;
        if (field.others !== null) {
          if (coarseOf(field, firstSlots[firstIndex + field.firstSlotIndex]) !== coarseOf(field, secondSlots[secondIndex + field.firstSlotIndex])) return false;
        } else if (isFieldChanged(field, firstSlots, firstIndex + field.firstSlotIndex, secondSlots, secondIndex + field.firstSlotIndex)) return false;
      }
      return true;
    },
    /** Writes a value's whole numbers whole. A view that isn't the thing's own player's (isOwnerView false) is sent only the fields everyone gets. */
    writeWhole(writer, slots, firstIndex = 0, isOwnerView = true) {
      for (const field of shapeFields) {
        if (!isSentTo(field, isOwnerView)) continue;
        const slotIndex = firstIndex + field.firstSlotIndex;
        const wire = wireOf(field, isOwnerView);
        if (wire) writer.bits(coarseOf(field, slots[slotIndex]), wire.bitCount);
        else if (field.valueKind === "rotation") {
          writer.bits(slots[slotIndex], 2);
          for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) writer.bits(slots[slotIndex + offsetIndex], field.bitCount);
        } else writer.bits(slots[slotIndex], field.bitCount);
      }
    },
    /** Reads what writeWhole wrote, held within what each field can be; a field not sent to this view is its default. */
    readWhole(reader, slots, firstIndex = 0, isOwnerView = true) {
      for (const field of shapeFields) {
        const slotIndex = firstIndex + field.firstSlotIndex;
        if (!isSentTo(field, isOwnerView)) {
          for (let offsetIndex = 0; offsetIndex < field.slotCount; offsetIndex += 1) slots[slotIndex + offsetIndex] = defaultSlots[field.firstSlotIndex + offsetIndex];
          continue;
        }
        const wire = wireOf(field, isOwnerView);
        if (wire) slots[slotIndex] = slotOfCoarse(field, heldSlot(wire, 0, reader.bits(wire.bitCount)));
        else if (field.valueKind === "rotation") {
          slots[slotIndex] = reader.bits(2);
          for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = heldSlot(field, offsetIndex, reader.bits(field.bitCount));
        } else slots[slotIndex] = heldSlot(field, 0, reader.bits(field.bitCount));
      }
    },
    /**
     * Writes only what changed since base: a value the reader is known to have. Field by field (a bit for each that
     * didn't change), or, when few of many changed, as a list of the ones that did: whichever is shorter.
     */
    writeChanges(writer, slots, firstIndex, baseSlots, baseFirstIndex, isOwnerView = true) {
      let changedCount = 0;
      const sentFieldCount = isOwnerView ? shapeFields.length : publicFieldCount;
      // For a view that gets a field coarser, it changed only when its coarser grain did: what the view has is that.
      const isChangedFor = (field, slotIndex, baseIndex) => (wireOf(field, isOwnerView) ? coarseOf(field, slots[slotIndex]) !== coarseOf(field, baseSlots[baseIndex]) : isFieldChanged(field, slots, slotIndex, baseSlots, baseIndex));
      for (const field of shapeFields) if (isSentTo(field, isOwnerView) && isChangedFor(field, firstIndex + field.firstSlotIndex, baseFirstIndex + field.firstSlotIndex)) changedCount += 1;
      // A list costs about ten bits a changed field, a field by field pass a bit for each field that didn't.
      const isListed = 5 + changedCount * 10 < sentFieldCount;
      writer.flag(isListed);
      if (isListed) {
        writer.smallCount(changedCount);
        let previousFieldIndex = -1;
        for (const field of shapeFields) {
          if (!isSentTo(field, isOwnerView)) continue;
          const slotIndex = firstIndex + field.firstSlotIndex;
          const baseIndex = baseFirstIndex + field.firstSlotIndex;
          if (!isChangedFor(field, slotIndex, baseIndex)) continue;
          writer.smallCount(field.fieldIndex - previousFieldIndex - 1);
          previousFieldIndex = field.fieldIndex;
          const wire = wireOf(field, isOwnerView);
          if (wire) writeChangedSlot(writer, wire, coarseOf(field, slots[slotIndex]), coarseOf(field, baseSlots[baseIndex]));
          else if (field.bitCount === 1) writer.bits(slots[slotIndex], 1);
          else if (field.slotCount === 1) writeChangedSlot(writer, field, slots[slotIndex], baseSlots[baseIndex]);
          else {
            writer.bits(slots[slotIndex], 2);
            for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) writeSlotChange(writer, field, slots[slotIndex + offsetIndex], baseSlots[baseIndex + offsetIndex]);
          }
        }
        return;
      }
      for (const field of shapeFields) {
        if (!isSentTo(field, isOwnerView)) continue;
        const slotIndex = firstIndex + field.firstSlotIndex;
        const baseIndex = baseFirstIndex + field.firstSlotIndex;
        const wire = wireOf(field, isOwnerView);
        if (wire) {
          writeSlotChange(writer, wire, coarseOf(field, slots[slotIndex]), coarseOf(field, baseSlots[baseIndex]));
          continue;
        }
        if (field.slotCount === 1) {
          writeSlotChange(writer, field, slots[slotIndex], baseSlots[baseIndex]);
          continue;
        }
        const isChanged = isFieldChanged(field, slots, slotIndex, baseSlots, baseIndex);
        writer.flag(isChanged);
        if (!isChanged) continue;
        writer.bits(slots[slotIndex], 2);
        for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) writeSlotChange(writer, field, slots[slotIndex + offsetIndex], baseSlots[baseIndex + offsetIndex]);
      }
    },
    /**
     * Reads what writeChanges wrote on top of base. Without base (baseSlots null: this side never got it) it
     * still reads past the changes, so what follows them can be read, and answers false. A field not sent to this
     * view keeps base's value (its default, since it's never been sent).
     */
    readChanges(reader, slots, firstIndex, baseSlots, baseFirstIndex, isOwnerView = true) {
      const baseAt = (field, offsetIndex) => (baseSlots ? baseSlots[baseFirstIndex + field.firstSlotIndex + offsetIndex] : defaultSlots[field.firstSlotIndex + offsetIndex]);
      // Everything starts as base; what's read changes it.
      for (const field of shapeFields) for (let offsetIndex = 0; offsetIndex < field.slotCount; offsetIndex += 1) slots[firstIndex + field.firstSlotIndex + offsetIndex] = baseAt(field, offsetIndex);
      if (reader.flag()) {
        const changedCount = reader.smallCount();
        if (changedCount > shapeFields.length) {
          reader.fail();
          return false;
        }
        let fieldIndex = -1;
        for (let changedIndex = 0; changedIndex < changedCount; changedIndex += 1) {
          fieldIndex += reader.smallCount() + 1;
          const field = shapeFields[fieldIndex];
          if (!field || !isSentTo(field, isOwnerView)) {
            reader.fail();
            return false;
          }
          const slotIndex = firstIndex + field.firstSlotIndex;
          const wire = wireOf(field, isOwnerView);
          if (wire) slots[slotIndex] = slotOfCoarse(field, heldSlot(wire, 0, readChangedSlot(reader, wire, coarseOf(field, baseAt(field, 0)))));
          else if (field.bitCount === 1) slots[slotIndex] = reader.bits(1);
          else if (field.slotCount === 1) slots[slotIndex] = heldSlot(field, 0, readChangedSlot(reader, field, baseAt(field, 0)));
          else {
            slots[slotIndex] = reader.bits(2);
            for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = heldSlot(field, offsetIndex, readSlotChange(reader, field, baseAt(field, offsetIndex)));
          }
        }
        return baseSlots !== null;
      }
      for (const field of shapeFields) {
        if (!isSentTo(field, isOwnerView)) continue;
        const slotIndex = firstIndex + field.firstSlotIndex;
        const wire = wireOf(field, isOwnerView);
        if (wire) {
          slots[slotIndex] = slotOfCoarse(field, heldSlot(wire, 0, readSlotChange(reader, wire, coarseOf(field, baseAt(field, 0)))));
          continue;
        }
        if (field.slotCount === 1) {
          slots[slotIndex] = heldSlot(field, 0, readSlotChange(reader, field, baseAt(field, 0)));
          continue;
        }
        if (!reader.flag()) continue;
        slots[slotIndex] = reader.bits(2);
        for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = heldSlot(field, offsetIndex, readSlotChange(reader, field, baseAt(field, offsetIndex)));
      }
      return baseSlots !== null;
    },
    /**
     * Whether two values' whole numbers are the same, or near enough: within a field's own toleranceNumber where it
     * has one, else within toleranceStepCount of its steps, in every field that eases. Anything else must be the same.
     */
    isSame(firstSlots, firstIndex, secondSlots, secondIndex, toleranceStepCount = 0) {
      for (const field of shapeFields) {
        const firstSlotIndex = firstIndex + field.firstSlotIndex;
        const secondSlotIndex = secondIndex + field.firstSlotIndex;
        if (field.slotCount === 1) {
          const first = firstSlots[firstSlotIndex];
          const second = secondSlots[secondSlotIndex];
          if (first === second) continue;
          // Only what eases may be near enough: a whole number or a choice changes at once and must be the same.
          if (field.valueKind !== "number" && field.valueKind !== "angle") return false;
          if (field.bitCount === 32) {
            const firstNumber = bitsToFloatNumber(first);
            const secondNumber = bitsToFloatNumber(second);
            const allowedNumber = field.toleranceNumber ?? toleranceStepCount * 1e-4 * Math.max(1, Math.abs(firstNumber));
            if (Math.abs(firstNumber - secondNumber) > allowedNumber) return false;
            continue;
          }
          let apartCount = Math.abs(first - second);
          if (field.isWrapping) apartCount = Math.min(apartCount, ANGLE_STEP_COUNT - apartCount);
          if (apartCount > (field.toleranceStepCount ?? toleranceStepCount)) return false;
          continue;
        }
        let isIdentical = true;
        for (let offsetIndex = 0; offsetIndex < 4; offsetIndex += 1) if (firstSlots[firstSlotIndex + offsetIndex] !== secondSlots[secondSlotIndex + offsetIndex]) isIdentical = false;
        if (isIdentical) continue;
        if (!toleranceStepCount && field.toleranceNumber === null) return false;
        const first = fieldFromSlots(field, firstSlots, firstIndex);
        const second = fieldFromSlots(field, secondSlots, secondIndex);
        // One minus how alike two rotations are: 0 when they're the same turn.
        const apartNumber = 1 - Math.abs(first.x * second.x + first.y * second.y + first.z * second.z + first.w * second.w);
        const stepsNumber = (toleranceStepCount * 2 * ROTATION_PART_LIMIT_NUMBER) / field.maximumStepCount;
        const allowedNumber = field.toleranceNumber !== null ? 1 - Math.cos(field.toleranceNumber / 2) : stepsNumber * stepsNumber;
        if (apartNumber > allowedNumber + 1e-12) return false;
      }
      return true;
    },
    /**
     * Two values blended: fractionNumber 0 is earlier, 1 is later, and above 1 runs on past later (a short guess
     * while the next one is late). Numbers, angles and rotations move smoothly (the short way round); whole
     * numbers, choices and yes-or-no fields stay at earlier until later is reached.
     */
    blend(earlier, later, fractionNumber) {
      const blendedValue = blankValue();
      for (const field of shapeFields) {
        const from = valueOf(field, earlier);
        const to = valueOf(field, later);
        let blended;
        if (field.valueKind === "number") blended = Math.min(Math.max(from + (to - from) * fractionNumber, field.minimumNumber), field.maximumNumber);
        else if (field.valueKind === "angle") blended = wrapAngle(from + wrapAngle(to - from) * fractionNumber);
        else if (field.valueKind === "rotation") blended = blendRotations(from, to, fractionNumber);
        else blended = fractionNumber >= 1 ? to : from;
        putValue(field, blendedValue, blended);
      }
      return blendedValue;
    },
    /** How far apart two values are in the fields that ease: from minus to (for a rotation, what turns to into from), by each field's key. */
    difference(from, to) {
      const offset = {};
      for (const field of easedFields) {
        const fromValue = valueOf(field, from);
        const toValue = valueOf(field, to);
        if (field.valueKind === "number") offset[field.key] = fromValue - toValue;
        else if (field.valueKind === "angle") offset[field.key] = wrapAngle(fromValue - toValue);
        else offset[field.key] = multiplyRotations(fromValue, invertedRotation(toValue));
      }
      return offset;
    },
    /** A value moved by an offset (a difference, or a fading correction), kept in range. */
    moved(shapedValue, offset) {
      const moved = shape.merged(shapedValue, {});
      for (const field of easedFields) {
        const by = offsetOf(field, offset);
        if (!by) continue;
        const atValue = valueOf(field, shapedValue);
        if (field.valueKind === "number") putValue(field, moved, Math.min(Math.max(atValue + by, field.minimumNumber), field.maximumNumber));
        else if (field.valueKind === "angle") putValue(field, moved, wrapAngle(atValue + by));
        else putValue(field, moved, normalizedRotation(multiplyRotations(by, atValue)));
      }
      return moved;
    },
    /** Adds two offsets, and drops any field past its snapAboveNumber: a correction that big jumps instead of easing. */
    addOffsets(first, second) {
      const sum = {};
      for (const field of easedFields) {
        if (field.valueKind === "rotation") {
          const total = normalizedRotation(multiplyRotations(first[field.key] ?? IDENTITY_ROTATION, second[field.key] ?? IDENTITY_ROTATION));
          sum[field.key] = field.snapAboveNumber !== null && rotationAngleRad(total) > field.snapAboveNumber ? { ...IDENTITY_ROTATION } : total;
        } else {
          const totalNumber = (first[field.key] ?? 0) + (second[field.key] ?? 0);
          sum[field.key] = field.snapAboveNumber !== null && Math.abs(totalNumber) > field.snapAboveNumber ? 0 : totalNumber;
        }
      }
      return sum;
    },
    /** An offset shrunk to keptFractionNumber of itself (a fading correction): what's tiny becomes nothing. */
    scaleOffset(offset, keptFractionNumber) {
      const scaled = {};
      for (const field of easedFields) {
        const by = offset[field.key];
        if (by === undefined) continue;
        if (field.valueKind === "rotation") scaled[field.key] = rotationAngleRad(by) * Math.abs(keptFractionNumber) < 1e-4 ? { ...IDENTITY_ROTATION } : blendRotations(IDENTITY_ROTATION, by, keptFractionNumber);
        else scaled[field.key] = Math.abs(by * keptFractionNumber) < (field.valueKind === "angle" ? RADIAN_COUNT_PER_TURN / ANGLE_STEP_COUNT : (field.stepSizeNumber ?? 2e-6)) / 2 ? 0 : by * keptFractionNumber;
      }
      return scaled;
    },
    /** Whether an offset moves anything. */
    isOffsetZero(offset) {
      for (const field of easedFields) {
        const by = offset[field.key];
        if (by === undefined) continue;
        if (field.valueKind === "rotation" ? rotationAngleRad(by) > 1e-5 : by !== 0) return false;
      }
      return true;
    },
    /** The largest any eased field of an offset is: metres, radians, whatever the fields are in. */
    offsetSizeNumber(offset) {
      let largestNumber = 0;
      for (const field of easedFields) {
        const by = offset[field.key];
        if (by === undefined) continue;
        largestNumber = Math.max(largestNumber, field.valueKind === "rotation" ? rotationAngleRad(by) : Math.abs(by));
      }
      return largestNumber;
    },
    /**
     * An input while a player's inputs have stopped coming: every field at its default, but those whose idleMode is
     * "hold", which keep what heldSlots last said.
     */
    idleFrom(heldSlots, firstIndex = 0) {
      const idle = shape.defaults();
      for (const field of holdFields) putValue(field, idle, fieldFromSlots(field, heldSlots, firstIndex));
      return idle;
    },
    /** Whether any input field holds while inputs stop. */
    hasHoldFields: holdFields.length > 0,
  };
  return shape;
}
