// Emotes and poses as files: a wave, a dance or a way of sitting, written down as the skeleton's bones over time, so any
// body on the skeleton shows it and any engine reads it. No engine, no dependencies. emotes.d.ts says every field.
import { BONE_NAMES, SkeletonError } from "./index.js";
import { STANDARD_MEASURES } from "./gait.js";
import { mixRotations } from "./layers.js";
import { HAND_SHAPE_NAMES } from "./hands.js";

export const EMOTE_STATEMENT_VERSION_NUMBER = 1;
export const EMOTE_KINDS = Object.freeze(["emote", "pose"]);
export const MAXIMUM_EMOTE_FRAME_COUNT = 900;
export const MAXIMUM_EMOTE_DURATION_SEC = 60;
const FIELDS = { emote_statement_version_number: true, name: true, emote_kind: true, standard: true, summary: false, is_looping: true, loop_from_sec: false, duration_sec: true, expression_name: false, left_hand_shape_name: false, right_hand_shape_name: false, frames: true };
const FRAME_FIELDS = ["at_sec", "hips_position_m", "rotations"];
const NAME_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

const refuse = (message, field, fix) => { throw new SkeletonError("bad_emote", message, field, fix); };
const isNumbers = (value, count) => Array.isArray(value) && value.length === count && value.every(Number.isFinite);

/** An emote from its file (emote.json, as an object): checked whole, ready to play. Throws SkeletonError "bad_emote". */
export function readEmote(given) {
  if (!given || typeof given !== "object" || Array.isArray(given)) refuse("An emote is an object.", null, "Give what's in its emote.json.");
  for (const field of Object.keys(given)) if (!Object.hasOwn(FIELDS, field)) refuse(`An emote has no field "${field}".`, field, `Its fields are: ${Object.keys(FIELDS).join(", ")}.`);
  for (const [field, isNeeded] of Object.entries(FIELDS)) if (isNeeded && given[field] === undefined) refuse(`The emote has no ${field}.`, field, `Give ${field}.`);
  if (given.emote_statement_version_number !== EMOTE_STATEMENT_VERSION_NUMBER) refuse(`This reads emotes of version ${EMOTE_STATEMENT_VERSION_NUMBER}.`, "emote_statement_version_number", "Update @zaisma/skeleton, or make the emote again.");
  if (given.standard !== "@zaisma/skeleton") refuse(`The emote is for "${given.standard}".`, "standard", 'It says "@zaisma/skeleton".');
  if (typeof given.name !== "string" || given.name.length > 40 || !NAME_PATTERN.test(given.name)) refuse(`"${given.name}" isn't a name an emote can have.`, "name", "Use lowercase words joined by _, 40 characters at most: victory_dance.");
  if (!EMOTE_KINDS.includes(given.emote_kind)) refuse(`emote_kind is "${given.emote_kind}".`, "emote_kind", `Give one of: ${EMOTE_KINDS.join(", ")}.`);
  if (given.summary !== undefined && (typeof given.summary !== "string" || given.summary.length > 200)) refuse("summary is a sentence of up to 200 characters.", "summary", "Shorten it.");
  if (typeof given.is_looping !== "boolean") refuse("is_looping is true or false.", "is_looping", "Say whether it goes round and round.");
  if (!Number.isFinite(given.duration_sec) || given.duration_sec < 0 || given.duration_sec > MAXIMUM_EMOTE_DURATION_SEC) refuse(`duration_sec is ${given.duration_sec}.`, "duration_sec", `Give 0 to ${MAXIMUM_EMOTE_DURATION_SEC} seconds.`);
  const loopFromSec = given.loop_from_sec ?? 0;
  if (!Number.isFinite(loopFromSec) || loopFromSec < 0 || loopFromSec > given.duration_sec) refuse(`loop_from_sec is ${loopFromSec}.`, "loop_from_sec", "Give a time inside the emote: what comes before it plays once.");
  const expressionName = given.expression_name ?? null;
  if (expressionName !== null && (typeof expressionName !== "string" || !NAME_PATTERN.test(expressionName))) refuse(`expression_name is "${expressionName}".`, "expression_name", 'Give one of the body\'s expressions, like "happy", or null.');
  const [leftHandShapeName, rightHandShapeName] = ["left_hand_shape_name", "right_hand_shape_name"].map((field) => {
    const shapeName = given[field] ?? null;
    if (shapeName !== null && !HAND_SHAPE_NAMES.includes(shapeName)) refuse(`${field} is "${shapeName}".`, field, `Give one of: ${HAND_SHAPE_NAMES.join(", ")}; or null.`);
    return shapeName;
  });
  if (!Array.isArray(given.frames) || given.frames.length === 0 || given.frames.length > MAXIMUM_EMOTE_FRAME_COUNT) refuse(`frames has 1 to ${MAXIMUM_EMOTE_FRAME_COUNT} frames.`, "frames", "30 a second is plenty; between them the body moves smoothly.");
  let beforeSec = -1;
  const frames = given.frames.map((frame, frameIndex) => {
    const field = `frames[${frameIndex}]`;
    if (!frame || typeof frame !== "object") refuse(`${field} isn't a frame.`, field, `A frame has: ${FRAME_FIELDS.join(", ")}.`);
    for (const key of Object.keys(frame)) if (!FRAME_FIELDS.includes(key)) refuse(`A frame has no "${key}".`, `${field}.${key}`, `A frame has: ${FRAME_FIELDS.join(", ")}.`);
    if (!Number.isFinite(frame.at_sec) || frame.at_sec <= beforeSec || frame.at_sec > given.duration_sec + 1e-6 || (frameIndex === 0 && frame.at_sec !== 0)) refuse(`${field}.at_sec is ${frame.at_sec}.`, `${field}.at_sec`, "The first frame is at 0 and each comes after the one before it, inside duration_sec.");
    beforeSec = frame.at_sec;
    if (!isNumbers(frame.hips_position_m, 3) || frame.hips_position_m.some((value) => Math.abs(value) > 5)) refuse(`${field}.hips_position_m is a place [x, y, z] in metres.`, `${field}.hips_position_m`, "Standing, the hips are about 0.42 m up.");
    const rotations = {};
    for (const boneName of Object.keys(frame.rotations ?? {})) if (!BONE_NAMES.includes(boneName)) refuse(`The skeleton has no bone "${boneName}".`, `${field}.rotations.${boneName}`, `Its bones are: ${BONE_NAMES.join(", ")}.`);
    for (const boneName of BONE_NAMES) {
      const rotation = frame.rotations?.[boneName] ?? [0, 0, 0, 1];
      const lengthNumber = isNumbers(rotation, 4) ? Math.hypot(...rotation) : 0;
      if (Math.abs(lengthNumber - 1) > 0.05) refuse(`${field}.rotations.${boneName} isn't a rotation.`, `${field}.rotations.${boneName}`, "A rotation is [x, y, z, w], one unit long.");
      rotations[boneName] = rotation.map((value) => value / lengthNumber);
    }
    return Object.freeze({ atSec: frame.at_sec, hipsPositionM: [...frame.hips_position_m], rotations });
  });
  return Object.freeze({ name: given.name, emoteKind: given.emote_kind, summary: given.summary ?? "", isLooping: given.is_looping, loopFromSec, durationSec: given.duration_sec, expressionName, leftHandShapeName, rightHandShapeName, frames: Object.freeze(frames) });
}

/** Whether an emote that doesn't loop is over at a time. A pose never is. */
export const isEmoteOver = (emote, elapsedSec) => emote.emoteKind === "emote" && !emote.isLooping && elapsedSec >= emote.durationSec;

/** The pose of an emote elapsedSec after it began, on a body's own legs: a pose as the gait's are. */
export function emotePose(emote, elapsedSec, measures = STANDARD_MEASURES) {
  const loopDurationSec = emote.durationSec - emote.loopFromSec;
  let atSec = Math.max(0, elapsedSec);
  if (atSec >= emote.durationSec) atSec = emote.isLooping && loopDurationSec > 0 ? emote.loopFromSec + ((atSec - emote.loopFromSec) % loopDurationSec) : emote.durationSec;
  const { frames } = emote;
  let [lowIndex, highIndex] = [0, frames.length - 1];
  while (lowIndex < highIndex) {
    const middleIndex = Math.ceil((lowIndex + highIndex) / 2);
    if (frames[middleIndex].atSec <= atSec) lowIndex = middleIndex;
    else highIndex = middleIndex - 1;
  }
  const [frame, next] = [frames[lowIndex], frames[Math.min(lowIndex + 1, frames.length - 1)]];
  const shareNumber = next === frame ? 0 : Math.min(1, (atSec - frame.atSec) / (next.atSec - frame.atSec));
  const legNumber = measures.legSizePct / 100;
  const hipsPositionM = frame.hipsPositionM.map((value, axisIndex) => (value + (next.hipsPositionM[axisIndex] - value) * shareNumber) * legNumber);
  const rotations = {};
  for (const boneName of BONE_NAMES) rotations[boneName] = shareNumber === 0 ? frame.rotations[boneName] : mixRotations(frame.rotations[boneName], next.rotations[boneName], shareNumber);
  return { hipsPositionM, rotations };
}

/** An emote's file from its poses: what readEmote reads. poses: [{ atSec, pose }], a pose as solvePose answers it. */
export function writeEmote({ name, emoteKind = "emote", summary = "", isLooping = false, loopFromSec = 0, durationSec, expressionName = null, leftHandShapeName = null, rightHandShapeName = null, poses }) {
  const rounded = (value) => Math.round(value * 1e4) / 1e4 + 0;
  const statement = {
    emote_statement_version_number: EMOTE_STATEMENT_VERSION_NUMBER, name, emote_kind: emoteKind, standard: "@zaisma/skeleton", summary, is_looping: isLooping, loop_from_sec: rounded(loopFromSec), duration_sec: rounded(durationSec), expression_name: expressionName, left_hand_shape_name: leftHandShapeName, right_hand_shape_name: rightHandShapeName,
    frames: poses.map(({ atSec, pose }) => ({
      at_sec: rounded(atSec), hips_position_m: pose.hipsPositionM.map(rounded),
      rotations: Object.fromEntries(BONE_NAMES.filter((boneName) => Math.abs(pose.rotations[boneName][3]) < 0.999999).map((boneName) => [boneName, pose.rotations[boneName].map(rounded)])),
    })),
  };
  readEmote(statement);
  return statement;
}
