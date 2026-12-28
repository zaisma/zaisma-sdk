// The character standard, for anything that makes or checks a part for the default body: no engine, no
// dependencies but the skeleton. The body's skin, its regions, shells, landmarks and body shapes are data
// (standard.json; here as STANDARD), and these calls answer where a part's points sit on that body, which
// bones move them, and where they go under any body shape. The body's own code uses the same calls.
import { BONES } from "../skeleton/index.js";
import STANDARD from "./standard-data.js";
import { makeStandard, nearestOnTriangle } from "./standard-maths.js";

export { STANDARD, nearestOnTriangle };

const standard = makeStandard(STANDARD, BONES);

export const { boneScales, shapeFrame, jointPositions, figureMover, pointsOnFigure, pointsOnShape, pointsInPose, bodyPoints, bodyPointsInPose, nearestOnBody, nearestOnBodyInto, bindPointsToBody, skinWeightsFor, spineWeightsFor, shellPoints, distanceFromBodyM, fitsShell, fitsOutline, landmark, regionOfTriangle } = standard;

/** The names a part, a tool or a game may use: the body's regions, shells, landmarks, body shapes, eyes sets and mouths. */
export const REGION_NAMES = STANDARD.regions.map((region) => region.name);
export const SHELL_NAMES = STANDARD.shells.map((shell) => shell.name);
export const LANDMARK_NAMES = STANDARD.landmarks.map((entry) => entry.name);
export const SHAPE_NAMES = STANDARD.shapes.map((shape) => shape.name);
export const EYES_NAMES = STANDARD.eyes.map((piece) => piece.name);
export const MOUTH_NAMES = STANDARD.mouths.map((piece) => piece.name);

/** The body's settings that put on an eyes set, whichever kind it is: { eyesKind, and that kind's own name setting }. null for a name there's no eyes set of. */
export function eyesSettings(eyesName) {
  const piece = STANDARD.eyes.find((entry) => entry.name === eyesName);
  if (!piece) return null;
  return { eyesKind: piece.eyes_kind, [piece.eyes_kind === "shared" ? "eyesName" : `${piece.eyes_kind}EyesName`]: eyesName };
}

/**
 * The kinds of part there are, and the three ways a part holds on: to one bone, moving with it whole; to the skin, bending
 * with the body; or carried along the spine (a backpack, a hood, a cape, a scarf, a pouch at the waist), bending down the
 * back and twisting as the spine does.
 */
export const PART_KINDS = ["hair", "hat", "face_wear", "top", "bottom", "shoes", "gloves", "armor", "accessory"];
export const ATTACH_KINDS = ["bone", "skin", "spine"];
export const COLOR_KINDS = ["hair", "own"];
/** The colours of a part a player may change: its main colour, and an accent. */
export const COLOR_ROLE_NAMES = ["main", "accent"];
const COLOR = /^#[0-9a-f]{6}$/;
const MAXIMUM_MADE_COLOR_COUNT = 8;

const PART_FIELDS = ["part_statement_version_number", "name", "part_kind", "standard", "summary", "model_path", "attach_kind", "attach_bone_name", "shell_name", "hidden_region_names", "color_kind"];
/** The cloth or hair of a part that hangs free of the body, as panels each swinging from a place of its own; a part with none leaves it out. */
const PANEL_FIELDS = ["pivot_m", "outward_deg", "slope_deg", "length_m"];
const MAXIMUM_PANEL_COUNT = 16;
/** What of a part hangs loose and blows in the air (a cape, a scarf's end): everything between two heights on one side of the body; a part with none leaves it out. */
const LOOSE_FIELDS = ["bone_name", "top_m", "bottom_m", "outward_deg", "spread_deg"];
const MAXIMUM_LOOSE_COUNT = 4;
/** The pieces of a part that move by themselves (a propeller, a tail, a wing, a floating orb); a part with none leaves it out. */
const MOVING_FIELDS = ["motion_kind", "bone_name", "pivot_m", "axis", "cycles_per_min", "start_pct", "turn_deg", "move_m"];
const MOTION_KINDS = ["spin", "sway"];
const [MAXIMUM_MOVING_COUNT, MAXIMUM_CYCLES_PER_MIN] = [8, 600];

function refuse(code, message, field, fix) {
  const error = new Error(message);
  Object.assign(error, { name: "PieceError", pieceName: STANDARD.piece_name, code, field, fix });
  throw error;
}

/**
 * Reads a part's statement (its part.json, already parsed): every field there every time, an unknown one
 * refused, each name one the standard has. Answers the statement. Throws an error with code "bad_part_statement"
 * (field names the field at fault) or "part_statement_newer".
 */
export function readPart(statement) {
  const bad = (field, message, fix) => refuse("bad_part_statement", message, field, fix);
  if (typeof statement !== "object" || statement === null || Array.isArray(statement)) bad(null, "A part's statement is an object.", "Give the part.json's contents, parsed.");
  if (Number.isInteger(statement.part_statement_version_number) && statement.part_statement_version_number > 1) refuse("part_statement_newer", `This part's statement is written in format ${statement.part_statement_version_number}; this body reads format 1.`, "part_statement_version_number", "Move the game to a newer @zaisma/body.");
  for (const field of Object.keys(statement)) if (!PART_FIELDS.includes(field) && field !== "swing_panels" && field !== "moving_parts" && field !== "color_roles" && field !== "is_snug" && field !== "loose_parts") bad(field, `A part's statement has no field "${field}".`, `Its fields are: ${PART_FIELDS.join(", ")}; swing_panels when it has cloth that hangs, loose_parts when some of it blows in the air, moving_parts when it has pieces that move by themselves, color_roles when its colours may change, and is_snug when it's drawn onto what's worn under it.`);
  for (const field of PART_FIELDS) if (!(field in statement)) bad(field, `The part's statement lacks "${field}".`, `Every field is there every time: ${PART_FIELDS.join(", ")}.`);
  const oneOf = (field, choices) => {
    if (!choices.includes(statement[field])) bad(field, `${field} is ${JSON.stringify(statement[field])}.`, `Use one of: ${choices.join(", ")}.`);
  };
  if (statement.part_statement_version_number !== 1) bad("part_statement_version_number", "part_statement_version_number is the format the statement is written in: 1.", "Give 1.");
  if (typeof statement.name !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(statement.name)) bad("name", "A part's name is lowercase words joined by underscores, up to 64 characters.", 'Like "fighter_hair".');
  oneOf("part_kind", PART_KINDS);
  if (typeof statement.standard !== "string" || !statement.standard) bad("standard", "standard is the standard the part is made for, by its name on npm.", `For this body: "${STANDARD.standard}".`);
  if (typeof statement.summary !== "string" || statement.summary.length > 400) bad("summary", "summary is a sentence or two on what the part is, up to 400 characters.", "Give a short text.");
  if (typeof statement.model_path !== "string" || !/^[^/.][^\\]*\.glb$/.test(statement.model_path) || statement.model_path.split("/").some((step) => step === ".." || step.startsWith("."))) bad("model_path", "model_path is the part's .glb, by its path beside the statement.", 'Like "hair.glb".');
  oneOf("attach_kind", ATTACH_KINDS);
  if (statement.attach_kind === "bone") oneOf("attach_bone_name", BONES.map((bone) => bone.name));
  else if (statement.attach_bone_name !== null) bad("attach_bone_name", `A part attached to the ${statement.attach_kind === "spine" ? "spine" : "skin"} names no bone.`, "Give null.");
  oneOf("shell_name", SHELL_NAMES);
  if (!Array.isArray(statement.hidden_region_names) || new Set(statement.hidden_region_names).size !== statement.hidden_region_names.length) bad("hidden_region_names", "hidden_region_names lists the body's regions the part covers whole, each once.", `Use any of: ${REGION_NAMES.join(", ")}; or an empty list.`);
  for (const regionName of statement.hidden_region_names) if (!REGION_NAMES.includes(regionName)) bad("hidden_region_names", `There's no region "${regionName}".`, `Use any of: ${REGION_NAMES.join(", ")}.`);
  oneOf("color_kind", COLOR_KINDS);
  if (statement.is_snug !== undefined) {
    if (typeof statement.is_snug !== "boolean") bad("is_snug", "is_snug says whether the part is drawn in or let out onto what's worn under it.", "Give true or false.");
    if (statement.is_snug && statement.attach_kind === "bone") bad("is_snug", "A part on one bone isn't drawn onto what's under it.", 'Use attach_kind "skin", or "spine" for what hangs from the shoulders or neck.');
  }
  if (statement.color_roles !== undefined) {
    const roles = statement.color_roles;
    const isRole = (role) => typeof role === "object" && role !== null && Object.keys(role).length === 2 && COLOR_ROLE_NAMES.includes(role.role_name) && Array.isArray(role.made_colors) && role.made_colors.length > 0 && role.made_colors.length <= MAXIMUM_MADE_COLOR_COUNT && role.made_colors.every((color) => typeof color === "string" && COLOR.test(color));
    if (!Array.isArray(roles) || roles.length === 0 || roles.length > COLOR_ROLE_NAMES.length || !roles.every(isRole) || new Set(roles.map((role) => role.role_name)).size !== roles.length) bad("color_roles", `color_roles lists each colour a player may change, once each: { role_name (${COLOR_ROLE_NAMES.join(" or ")}), made_colors (the "#rrggbb" colours the part is made in for it, its own first, up to ${MAXIMUM_MADE_COLOR_COUNT}) }.`, "Leave it out for a part whose colours stay as made.");
    if (statement.color_kind !== "own") bad("color_roles", "Only a part in its own colours has colours a player may change.", 'Use color_kind "own".');
  }
  if (statement.swing_panels !== undefined) {
    const panels = statement.swing_panels;
    const isNumber = (given) => typeof given === "number" && Number.isFinite(given);
    const isPanel = (panel) => typeof panel === "object" && panel !== null && Object.keys(panel).length === PANEL_FIELDS.length && PANEL_FIELDS.every((field) => field in panel) && Array.isArray(panel.pivot_m) && panel.pivot_m.length === 3 && panel.pivot_m.every(isNumber) && PANEL_FIELDS.slice(1).every((field) => isNumber(panel[field])) && panel.length_m > 0;
    if (!Array.isArray(panels) || panels.length > MAXIMUM_PANEL_COUNT || !panels.every(isPanel)) bad("swing_panels", `swing_panels lists up to ${MAXIMUM_PANEL_COUNT} panels, each with ${PANEL_FIELDS.join(", ")}.`, "Leave it out for a part with no cloth that hangs.");
    if (statement.attach_kind !== "skin" && statement.attach_bone_name !== "head") bad("swing_panels", "Only a part attached to the skin or the head has panels that swing.", 'Use attach_kind "skin", or attach_bone_name "head" for hair that hangs.');
  }
  if (statement.loose_parts !== undefined) {
    const isNumber = (given) => typeof given === "number" && Number.isFinite(given);
    const isLoose = (loose) => typeof loose === "object" && loose !== null && Object.keys(loose).length === LOOSE_FIELDS.length && LOOSE_FIELDS.every((field) => field in loose) && BONES.some((bone) => bone.name === loose.bone_name) && LOOSE_FIELDS.slice(1).every((field) => isNumber(loose[field])) && loose.top_m > loose.bottom_m && loose.spread_deg > 0 && loose.spread_deg <= 360;
    if (!Array.isArray(statement.loose_parts) || statement.loose_parts.length === 0 || statement.loose_parts.length > MAXIMUM_LOOSE_COUNT || !statement.loose_parts.every(isLoose)) bad("loose_parts", `loose_parts lists up to ${MAXIMUM_LOOSE_COUNT} places the part hangs loose, each with ${LOOSE_FIELDS.join(", ")}.`, "bone_name is what it hangs from (chest for a cape, head for a hat's ribbon), top_m and bottom_m the heights it hangs between, outward_deg the side of the body it hangs on (0 the front, 90 the left, 180 the back) and spread_deg how far round it reaches. Leave it out for a part with nothing loose.");
  }
  if (statement.moving_parts !== undefined) {
    const isNumber = (given) => typeof given === "number" && Number.isFinite(given), isList = (given, count, most) => Array.isArray(given) && given.length === count && given.every((each) => isNumber(each) && Math.abs(each) <= most);
    const isMoving = (moving) => typeof moving === "object" && moving !== null && Object.keys(moving).length === MOVING_FIELDS.length && MOVING_FIELDS.every((field) => field in moving)
      && MOTION_KINDS.includes(moving.motion_kind) && BONES.some((bone) => bone.name === moving.bone_name) && isList(moving.pivot_m, 3, 5) && isList(moving.axis, 3, 1) && Math.hypot(...moving.axis) > 0.01
      && Number.isInteger(moving.cycles_per_min) && Math.abs(moving.cycles_per_min) <= MAXIMUM_CYCLES_PER_MIN && isNumber(moving.start_pct) && Math.abs(moving.start_pct) <= 100 && isList(moving.turn_deg, 2, 360) && isList(moving.move_m, 2, 2);
    if (!Array.isArray(statement.moving_parts) || statement.moving_parts.length === 0 || statement.moving_parts.length > MAXIMUM_MOVING_COUNT || !statement.moving_parts.every(isMoving)) bad("moving_parts", `moving_parts lists up to ${MAXIMUM_MOVING_COUNT} pieces, each with ${MOVING_FIELDS.join(", ")}.`, `motion_kind is ${MOTION_KINDS.join(" or ")}, bone_name what carries it, cycles_per_min a whole number up to ${MAXIMUM_CYCLES_PER_MIN}, turn_deg and move_m how far from and to. Leave it out for a part that stays as it is.`);
    if (statement.attach_kind === "spine") bad("moving_parts", "A part carried along the spine has no pieces that move by themselves.", 'Use attach_kind "bone" with attach_bone_name "chest", or "skin".');
    if (statement.attach_kind === "bone" && statement.moving_parts.some((moving) => moving.bone_name !== statement.attach_bone_name)) bad("moving_parts", "A part on one bone has its moving pieces on that bone too.", `Give bone_name "${statement.attach_bone_name}".`);
  }
  return statement;
}
