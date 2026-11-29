// A shape: what a kind of sync shares, declared field by field (a character's place and facing, a body's rotation,
// a player's input), never how. From the declaration the core knows how to check a value that came from someone
// else, put it on whole steps so every side holds exactly the same, pack it in a few bits (whole, or only what
// changed since a value the other side already has), blend two of them, and measure and fade a correction. The
// same in a player's game and on a game server. The reference is index.d.ts ("Shapes").
import { bitCountFor } from "./bits.js";
import { hashNumberOf, isPlainObject, refuse } from "./wire.js";

const VALUE_KINDS = ["number", "integer", "angle", "boolean", "choice", "rotation", "press"];
const FIELD_NAME_PATTERN = /^[a-z][A-Za-z0-9]{0,39}$/;
const FIELD_KEYS = ["name", "valueKind", "minimumNumber", "maximumNumber", "stepSizeNumber", "choices", "defaultValue", "snapAboveNumber", "toleranceNumber", "componentBitCount"];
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

function checkField(field, index, what, isPressAllowed, names) {
  const fieldPath = `${what}[${index}]`;
  const bad = (message, fix) => refuse("bad_fields", message, fieldPath, fix);
  if (!isPlainObject(field)) bad(`${fieldPath} isn't a field.`, "Give { name, valueKind, ... } for each field.");
  for (const key of Object.keys(field)) if (!FIELD_KEYS.includes(key)) bad(`${fieldPath} has no "${key}".`, `A field takes: ${FIELD_KEYS.join(", ")}.`);
  const { name, valueKind } = field;
  if (typeof name !== "string" || !FIELD_NAME_PATTERN.test(name)) bad(`${fieldPath}'s name "${name}" isn't a field's name.`, 'Give a name in JavaScript\'s style, up to 40 characters, like "x" or "isGrounded".');
  if (names.has(name)) bad(`${what} names "${name}" twice.`, "Give each field once.");
  names.add(name);
  if (!VALUE_KINDS.includes(valueKind) || (valueKind === "press" && !isPressAllowed)) bad(`${fieldPath}'s valueKind is "${valueKind}".`, `Use: ${VALUE_KINDS.filter((kind) => kind !== "press" || isPressAllowed).join(", ")}.`);
  const shaped = { name, valueKind, minimumNumber: null, maximumNumber: null, stepSizeNumber: null, choices: null, defaultValue: null, snapAboveNumber: null, toleranceNumber: null, toleranceStepCount: null, firstSlotIndex: 0, slotCount: 1, bitCount: 1, smallBitCount: 0, maximumStepCount: 1, isWrapping: false };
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
 * A shape's value lives as whole numbers (slots), one for most fields and four for a rotation: toSlots puts a
 * value there and fromSlots reads it back, so every side holds the very same value after its trip.
 */
export function defineShape(fields, { what, isPressAllowed }) {
  if (!Array.isArray(fields) || !fields.length || fields.length > 64) refuse("bad_fields", `${what} is a list of 1 to 64 fields.`, what, 'Give fields like [{ name: "x", valueKind: "number", minimumNumber: -500, maximumNumber: 500, stepSizeNumber: 0.01 }].');
  const names = new Set();
  const shapeFields = fields.map((field, index) => checkField(field, index, what, isPressAllowed, names));
  let slotCount = 0;
  let wholeBitCount = 0;
  for (const field of shapeFields) {
    field.firstSlotIndex = slotCount;
    slotCount += field.slotCount;
    wholeBitCount += field.valueKind === "rotation" ? 2 + 3 * field.bitCount : field.bitCount;
  }
  const byName = new Map(shapeFields.map((field) => [field.name, field]));
  const pressNames = shapeFields.filter((field) => field.valueKind === "press").map((field) => field.name);
  const warnedNames = new Set();
  const easedFields = shapeFields.filter((field) => field.valueKind === "number" || field.valueKind === "angle" || field.valueKind === "rotation");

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

  /** A slot's change from a value the reader has: nothing when it's the same, half the bits when it's small, else whole. */
  function writeSlotChange(writer, field, stored, base) {
    if (field.bitCount === 1) return writer.bits(stored, 1);
    if (stored === base) return writer.flag(false);
    writer.flag(true);
    if (!field.smallBitCount) return writer.bits(stored, field.bitCount);
    let changeNumber = stored - base;
    if (field.isWrapping) changeNumber = ((((changeNumber + ANGLE_STEP_COUNT / 2) % ANGLE_STEP_COUNT) + ANGLE_STEP_COUNT) % ANGLE_STEP_COUNT) - ANGLE_STEP_COUNT / 2;
    const smallLimitNumber = 2 ** (field.smallBitCount - 1);
    const isSmall = changeNumber >= -smallLimitNumber && changeNumber < smallLimitNumber;
    writer.flag(isSmall);
    if (isSmall) writer.signed(changeNumber, field.smallBitCount);
    else writer.bits(stored, field.bitCount);
  }

  function readSlotChange(reader, field, base) {
    if (field.bitCount === 1) return reader.bits(1);
    if (!reader.flag()) return base;
    if (!field.smallBitCount) return reader.bits(field.bitCount) | 0;
    if (!reader.flag()) return reader.bits(field.bitCount);
    const changed = base + reader.signed(field.smallBitCount);
    return field.isWrapping ? ((changed % ANGLE_STEP_COUNT) + ANGLE_STEP_COUNT) % ANGLE_STEP_COUNT : changed;
  }

  /** Holds a slot read from someone else within what its field can be. */
  const heldSlot = (field, slotOffsetIndex, stored) => {
    if (field.bitCount === 32) return stored | 0;
    if (field.valueKind === "rotation" && slotOffsetIndex === 0) return stored & 3;
    return Math.min(Math.max(stored, 0), field.maximumStepCount);
  };

  const shape = {
    what,
    fields: shapeFields,
    byName,
    pressNames,
    /** How many whole numbers one value takes. */
    slotCount,
    /** How many bits one value takes sent whole. */
    wholeBitCount,
    /** What two sides must agree on to read each other: every field's name, kind, range and steps. */
    hashNumber: hashNumberOf(JSON.stringify(shapeFields.map((field) => [field.name, field.valueKind, field.minimumNumber, field.maximumNumber, field.stepSizeNumber, field.choices, field.valueKind === "rotation" ? field.bitCount : 0]))),

    /** Every field at its default. */
    defaults() {
      const shapedValue = {};
      for (const field of shapeFields) shapedValue[field.name] = field.valueKind === "rotation" ? { ...field.defaultValue } : field.defaultValue;
      return shapedValue;
    },
    /**
     * A value from someone else (another player, or the game's own step answering), made one the shape can hold:
     * every field there, numbers held in range, anything unknown left out, anything that doesn't fit its default.
     * It never throws: what's sent by others is never trusted.
     */
    settle(given) {
      const source = isPlainObject(given) ? given : {};
      const shapedValue = {};
      for (const field of shapeFields) shapedValue[field.name] = settle(field, source[field.name]);
      return shapedValue;
    },
    /** Checks the game's own changes to a value, so a mistake is said at once: throws on a field it doesn't have or a value it can't hold. */
    check(changes, changesName) {
      if (!isPlainObject(changes)) refuse("bad_value", `${changesName} isn't an object of fields.`, changesName, `Give fields of ${what}, like { ${shapeFields[0].name}: ${JSON.stringify(shapeFields[0].defaultValue)} }.`);
      for (const [name, given] of Object.entries(changes)) {
        const field = byName.get(name);
        if (!field) refuse("bad_value", `${what} has no field "${name}".`, `${changesName}.${name}`, `Its fields: ${shapeFields.map((each) => each.name).join(", ")}.`);
        if (!fits(field, given)) refuse("bad_value", `${changesName}.${name} is ${JSON.stringify(given)}.`, `${changesName}.${name}`, `Give ${describe(field)}.`);
      }
      return changes;
    },
    /**
     * The game's own changes to a value that's set every frame (an input): a field it doesn't have is a mistake, said
     * at once; a value a field can't hold (a stick a hair past its range, a number that isn't one) is held to what
     * the field can be, with a word in the console the first time, never thrown: an input set sixty times a second
     * mustn't stop a game.
     */
    held(changes, changesName) {
      if (!isPlainObject(changes)) refuse("bad_value", `${changesName} isn't an object of fields.`, changesName, `Give fields of ${what}, like { ${shapeFields[0].name}: ${JSON.stringify(shapeFields[0].defaultValue)} }.`);
      const heldChanges = {};
      for (const [name, given] of Object.entries(changes)) {
        const field = byName.get(name);
        if (!field) refuse("bad_value", `${what} has no field "${name}".`, `${changesName}.${name}`, `Its fields: ${shapeFields.map((each) => each.name).join(", ")}.`);
        if (!fits(field, given) && !warnedNames.has(name)) {
          warnedNames.add(name);
          console.warn(`@zaisma/net: ${changesName}.${name} was ${JSON.stringify(given)}, which isn't ${describe(field)}; it's held to what the field can be. (Said once.)`);
        }
        heldChanges[name] = settle(field, given);
      }
      return heldChanges;
    },
    /** A value (settled first) as whole numbers, written into slots from firstIndex on. */
    toSlots(given, slots, firstIndex = 0) {
      const source = isPlainObject(given) ? given : {};
      for (const field of shapeFields) fieldToSlots(field, settle(field, source[field.name]), slots, firstIndex);
      return slots;
    },
    /** The value its whole numbers stand for. */
    fromSlots(slots, firstIndex = 0) {
      const shapedValue = {};
      for (const field of shapeFields) shapedValue[field.name] = fieldFromSlots(field, slots, firstIndex);
      return shapedValue;
    },
    /** A value as it is after its trip: settled and on the shape's steps. */
    onSteps(given) {
      return shape.fromSlots(shape.toSlots(given, new Int32Array(slotCount)));
    },
    /** Writes a value's whole numbers whole. */
    writeWhole(writer, slots, firstIndex = 0) {
      for (const field of shapeFields) {
        const slotIndex = firstIndex + field.firstSlotIndex;
        if (field.valueKind === "rotation") {
          writer.bits(slots[slotIndex], 2);
          for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) writer.bits(slots[slotIndex + offsetIndex], field.bitCount);
        } else writer.bits(slots[slotIndex], field.bitCount);
      }
    },
    /** Reads what writeWhole wrote, held within what each field can be. */
    readWhole(reader, slots, firstIndex = 0) {
      for (const field of shapeFields) {
        const slotIndex = firstIndex + field.firstSlotIndex;
        if (field.valueKind === "rotation") {
          slots[slotIndex] = reader.bits(2);
          for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = heldSlot(field, offsetIndex, reader.bits(field.bitCount));
        } else slots[slotIndex] = heldSlot(field, 0, reader.bits(field.bitCount));
      }
    },
    /** Writes only what changed since base: a value the reader is known to have. */
    writeChanges(writer, slots, firstIndex, baseSlots, baseFirstIndex) {
      for (const field of shapeFields) {
        const slotIndex = firstIndex + field.firstSlotIndex;
        const baseIndex = baseFirstIndex + field.firstSlotIndex;
        if (field.slotCount === 1) {
          writeSlotChange(writer, field, slots[slotIndex], baseSlots[baseIndex]);
          continue;
        }
        let isChanged = false;
        for (let offsetIndex = 0; offsetIndex < 4; offsetIndex += 1) if (slots[slotIndex + offsetIndex] !== baseSlots[baseIndex + offsetIndex]) isChanged = true;
        writer.flag(isChanged);
        if (!isChanged) continue;
        writer.bits(slots[slotIndex], 2);
        for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) writeSlotChange(writer, field, slots[slotIndex + offsetIndex], baseSlots[baseIndex + offsetIndex]);
      }
    },
    /**
     * Reads what writeChanges wrote on top of base. Without base (baseSlots null: this side never got it) it
     * still reads past the changes, so what follows them can be read, and answers false.
     */
    readChanges(reader, slots, firstIndex, baseSlots, baseFirstIndex) {
      for (const field of shapeFields) {
        const slotIndex = firstIndex + field.firstSlotIndex;
        const baseIndex = baseFirstIndex + field.firstSlotIndex;
        const baseAt = (offsetIndex) => (baseSlots ? baseSlots[baseIndex + offsetIndex] : 0);
        if (field.slotCount === 1) {
          slots[slotIndex] = heldSlot(field, 0, readSlotChange(reader, field, baseAt(0)));
          continue;
        }
        if (!reader.flag()) {
          for (let offsetIndex = 0; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = baseAt(offsetIndex);
          continue;
        }
        slots[slotIndex] = reader.bits(2);
        for (let offsetIndex = 1; offsetIndex < 4; offsetIndex += 1) slots[slotIndex + offsetIndex] = heldSlot(field, offsetIndex, readSlotChange(reader, field, baseAt(offsetIndex)));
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
      const blendedValue = {};
      for (const field of shapeFields) {
        const from = earlier[field.name];
        const to = later[field.name];
        if (field.valueKind === "number") blendedValue[field.name] = Math.min(Math.max(from + (to - from) * fractionNumber, field.minimumNumber), field.maximumNumber);
        else if (field.valueKind === "angle") blendedValue[field.name] = wrapAngle(from + wrapAngle(to - from) * fractionNumber);
        else if (field.valueKind === "rotation") blendedValue[field.name] = blendRotations(from, to, fractionNumber);
        else blendedValue[field.name] = fractionNumber >= 1 ? to : from;
      }
      return blendedValue;
    },
    /** How far apart two values are in the fields that ease: from minus to (for a rotation, what turns to into from). */
    difference(from, to) {
      const offset = {};
      for (const field of easedFields) {
        if (field.valueKind === "number") offset[field.name] = from[field.name] - to[field.name];
        else if (field.valueKind === "angle") offset[field.name] = wrapAngle(from[field.name] - to[field.name]);
        else offset[field.name] = multiplyRotations(from[field.name], invertedRotation(to[field.name]));
      }
      return offset;
    },
    /** A value moved by an offset (a difference, or a fading correction), kept in range. */
    moved(shapedValue, offset) {
      const moved = { ...shapedValue };
      for (const field of easedFields) {
        const by = offset[field.name];
        if (!by) continue;
        if (field.valueKind === "number") moved[field.name] = Math.min(Math.max(shapedValue[field.name] + by, field.minimumNumber), field.maximumNumber);
        else if (field.valueKind === "angle") moved[field.name] = wrapAngle(shapedValue[field.name] + by);
        else moved[field.name] = normalizedRotation(multiplyRotations(by, shapedValue[field.name]));
      }
      return moved;
    },
    /** Adds two offsets, and drops any field past its snapAboveNumber: a correction that big jumps instead of easing. */
    addOffsets(first, second) {
      const sum = {};
      for (const field of easedFields) {
        if (field.valueKind === "rotation") {
          const total = normalizedRotation(multiplyRotations(first[field.name] ?? IDENTITY_ROTATION, second[field.name] ?? IDENTITY_ROTATION));
          sum[field.name] = field.snapAboveNumber !== null && rotationAngleRad(total) > field.snapAboveNumber ? { ...IDENTITY_ROTATION } : total;
        } else {
          const totalNumber = (first[field.name] ?? 0) + (second[field.name] ?? 0);
          sum[field.name] = field.snapAboveNumber !== null && Math.abs(totalNumber) > field.snapAboveNumber ? 0 : totalNumber;
        }
      }
      return sum;
    },
    /** An offset shrunk to keptFractionNumber of itself (a fading correction): what's tiny becomes nothing. */
    scaleOffset(offset, keptFractionNumber) {
      const scaled = {};
      for (const field of easedFields) {
        const by = offset[field.name];
        if (by === undefined) continue;
        if (field.valueKind === "rotation") scaled[field.name] = rotationAngleRad(by) * Math.abs(keptFractionNumber) < 1e-4 ? { ...IDENTITY_ROTATION } : blendRotations(IDENTITY_ROTATION, by, keptFractionNumber);
        else scaled[field.name] = Math.abs(by * keptFractionNumber) < (field.valueKind === "angle" ? RADIAN_COUNT_PER_TURN / ANGLE_STEP_COUNT : (field.stepSizeNumber ?? 2e-6)) / 2 ? 0 : by * keptFractionNumber;
      }
      return scaled;
    },
    /** Whether an offset moves anything. */
    isOffsetZero(offset) {
      for (const field of easedFields) {
        const by = offset[field.name];
        if (by === undefined) continue;
        if (field.valueKind === "rotation" ? rotationAngleRad(by) > 1e-5 : by !== 0) return false;
      }
      return true;
    },
    /** The largest any eased field of an offset is: metres, radians, whatever the fields are in. */
    offsetSizeNumber(offset) {
      let largestNumber = 0;
      for (const field of easedFields) {
        const by = offset[field.name];
        if (by === undefined) continue;
        largestNumber = Math.max(largestNumber, field.valueKind === "rotation" ? rotationAngleRad(by) : Math.abs(by));
      }
      return largestNumber;
    },
  };
  return shape;
}
