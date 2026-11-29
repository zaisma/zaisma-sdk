// A physics world as a game declares it: its bodies (the floor, the walls, the furniture), its characters' size,
// and where they start. Plain data, checked once, with no engine in it: a game writes it in one file that its page
// and its game server both import, so every side builds exactly the same world. The reference is index.d.ts.
import { PieceError } from "../piece/index.js";

export const PIECE_NAME = "@zaisma/physics";

/** Throws this piece's error: code stable, field the argument at fault (or null), fix what to do. */
export function refuse(code, message, field, fix) {
  throw new PieceError(PIECE_NAME, code, { message, field: field ?? null, fix });
}

export const MOTION_KINDS = ["moving", "fixed"];
export const SHAPE_KINDS = ["box", "ball", "capsule", "cylinder", "hull", "mesh"];
export const PLAYER_CHARACTER_MODES = ["on_join", "by_game"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

/** Bodies one world holds at most, declared and added while playing together. */
export const MAXIMUM_BODY_COUNT = 1000;
/** Characters one world holds at most: players' and bots'. */
export const MAXIMUM_CHARACTER_COUNT = 64;
const MAXIMUM_SHAPE_COUNT = 16;
const MAXIMUM_HULL_POINT_COUNT = 255;
const MAXIMUM_MESH_TRIANGLE_COUNT = 50_000;
/** How far from the middle of the world anything may be, in metres. */
export const WORLD_REACH_M = 10_000;
/** How heavy a cubic metre of a body is when it doesn't say its mass: furniture is mostly air. */
export const DEFAULT_DENSITY_KG_PER_M3_NUMBER = 250;

const WORLD_KEYS = ["bodies", "bodyKinds", "character", "playerCharacterMode", "startPositionsM", "fallOutHeightM"];
const BODY_KEYS = ["id", "bodyKindName", "motionKind", "positionM", "rotationDeg", "massKg", "bouncePct", "gripPct", "canBeGrabbed", "shapes"];
const BODY_KIND_KEYS = ["massKg", "bouncePct", "gripPct", "canBeGrabbed", "shapes"];
const BODY_KIND_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** Kinds of body one world declares at most. */
export const MAXIMUM_BODY_KIND_COUNT = 250;
const SHAPE_KEYS = ["shapeKind", "sizeM", "radiusM", "heightM", "pointsM", "triangleIndices", "positionM", "rotationDeg"];
const CHARACTER_KEYS = ["heightM", "radiusM"];

const isPlainObject = (given) => given !== null && typeof given === "object" && !Array.isArray(given);
const isFiniteNumber = (given) => typeof given === "number" && Number.isFinite(given);

function refuseUnknownKeys(given, known, code, what) {
  if (!isPlainObject(given)) refuse(code, `${what} isn't an object.`, what, `Give { ${known.join(", ")} }.`);
  for (const key of Object.keys(given)) if (!known.includes(key)) refuse(code, `${what} has no "${key}".`, `${what}.${key}`, `It takes: ${known.join(", ")}.`);
}

/** A point given as { x, y, z } in metres, checked; fallback when left out. */
function pointOf(given, fallback, code, what) {
  if (given === undefined) return { ...fallback };
  if (!isPlainObject(given) || !["x", "y", "z"].every((axis) => isFiniteNumber(given[axis]) && Math.abs(given[axis]) <= WORLD_REACH_M)) {
    refuse(code, `${what} isn't a point in the world.`, what, `Give { x, y, z } in metres, each within ${WORLD_REACH_M} of the middle.`);
  }
  return { x: given.x, y: given.y, z: given.z };
}

/**
 * A turn given the way a level is written, { x, y, z } in degrees about each axis (x first, then y, then z, as
 * three.js turns an object), as the rotation the engine and three.js hold: { x, y, z, w }.
 */
export function rotationFromDeg(turnDeg) {
  const halfXRad = (turnDeg.x * Math.PI) / 360;
  const halfYRad = (turnDeg.y * Math.PI) / 360;
  const halfZRad = (turnDeg.z * Math.PI) / 360;
  const cosX = Math.cos(halfXRad);
  const sinX = Math.sin(halfXRad);
  const cosY = Math.cos(halfYRad);
  const sinY = Math.sin(halfYRad);
  const cosZ = Math.cos(halfZRad);
  const sinZ = Math.sin(halfZRad);
  return {
    x: sinX * cosY * cosZ + cosX * sinY * sinZ,
    y: cosX * sinY * cosZ - sinX * cosY * sinZ,
    z: cosX * cosY * sinZ + sinX * sinY * cosZ,
    w: cosX * cosY * cosZ - sinX * sinY * sinZ,
  };
}

function rotationOf(given, code, what) {
  if (given === undefined) return { x: 0, y: 0, z: 0, w: 1 };
  if (!isPlainObject(given) || !["x", "y", "z"].every((axis) => isFiniteNumber(given[axis]))) refuse(code, `${what} isn't a turn.`, what, "Give { x, y, z } in degrees about each axis, like { x: 0, y: 90, z: 0 }.");
  return rotationFromDeg(given);
}

function lengthOf(given, code, what, { minimumM = 0.01, maximumM = WORLD_REACH_M } = {}) {
  if (!isFiniteNumber(given) || given < minimumM || given > maximumM) refuse(code, `${what} is ${JSON.stringify(given)}.`, what, `Give a length in metres from ${minimumM} to ${maximumM}.`);
  return given;
}

/** One shape of a body, checked. Answers it with how much room it takes, for a body's mass when it gives none. */
function shapeOf(given, isFixed, what) {
  refuseUnknownKeys(given, SHAPE_KEYS, "bad_body", what);
  const { shapeKind } = given;
  if (!SHAPE_KINDS.includes(shapeKind)) refuse("bad_body", `${what}.shapeKind is ${JSON.stringify(shapeKind)}.`, `${what}.shapeKind`, `Use: ${SHAPE_KINDS.join(", ")}.`);
  const takes = { box: ["sizeM"], ball: ["radiusM"], capsule: ["radiusM", "heightM"], cylinder: ["radiusM", "heightM"], hull: ["pointsM"], mesh: ["pointsM", "triangleIndices"] }[shapeKind];
  for (const key of ["sizeM", "radiusM", "heightM", "pointsM", "triangleIndices"]) {
    if (takes.includes(key) !== (given[key] !== undefined)) {
      refuse("bad_body", takes.includes(key) ? `${what} is a ${shapeKind} with no ${key}.` : `${what} is a ${shapeKind}, which has no ${key}.`, `${what}.${key}`, `A ${shapeKind} takes: ${takes.join(", ")}.`);
    }
  }
  const shape = { shapeKind, sizeM: null, radiusM: null, heightM: null, pointsM: null, triangleIndices: null, positionM: pointOf(given.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${what}.positionM`), rotation: rotationOf(given.rotationDeg, "bad_body", `${what}.rotationDeg`) };
  let volumeNumber = 0;
  if (shapeKind === "box") {
    if (!isPlainObject(given.sizeM)) refuse("bad_body", `${what}.sizeM isn't a size.`, `${what}.sizeM`, "Give { x, y, z }: how wide, tall and deep the box is, in metres.");
    shape.sizeM = { x: lengthOf(given.sizeM.x, "bad_body", `${what}.sizeM.x`), y: lengthOf(given.sizeM.y, "bad_body", `${what}.sizeM.y`), z: lengthOf(given.sizeM.z, "bad_body", `${what}.sizeM.z`) };
    volumeNumber = shape.sizeM.x * shape.sizeM.y * shape.sizeM.z;
  } else if (shapeKind === "ball") {
    shape.radiusM = lengthOf(given.radiusM, "bad_body", `${what}.radiusM`);
    volumeNumber = (4 / 3) * Math.PI * shape.radiusM ** 3;
  } else if (shapeKind === "capsule" || shapeKind === "cylinder") {
    shape.radiusM = lengthOf(given.radiusM, "bad_body", `${what}.radiusM`);
    shape.heightM = lengthOf(given.heightM, "bad_body", `${what}.heightM`);
    if (shapeKind === "capsule" && shape.heightM < shape.radiusM * 2) refuse("bad_body", `${what} is a capsule shorter than it is wide.`, `${what}.heightM`, "A capsule's heightM is its whole height, round ends included: at least twice its radiusM. Use a ball for a round thing.");
    volumeNumber = Math.PI * shape.radiusM ** 2 * shape.heightM;
  } else {
    const points = given.pointsM;
    if (!Array.isArray(points) || points.length < 12 || points.length % 3 !== 0 || points.some((part) => !isFiniteNumber(part) || Math.abs(part) > WORLD_REACH_M)) {
      refuse("bad_body", `${what}.pointsM isn't a list of points.`, `${what}.pointsM`, "Give the points as numbers in a row, x, y, z of each in metres: at least four points.");
    }
    shape.pointsM = points.slice();
    let low = { x: Infinity, y: Infinity, z: Infinity };
    let high = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let index = 0; index < points.length; index += 3) {
      low = { x: Math.min(low.x, points[index]), y: Math.min(low.y, points[index + 1]), z: Math.min(low.z, points[index + 2]) };
      high = { x: Math.max(high.x, points[index]), y: Math.max(high.y, points[index + 1]), z: Math.max(high.z, points[index + 2]) };
    }
    // Half the box round it: near enough for a made-up mass, and a body that minds says its own.
    volumeNumber = ((high.x - low.x) * (high.y - low.y) * (high.z - low.z)) / 2;
    if (shapeKind === "hull") {
      if (points.length / 3 > MAXIMUM_HULL_POINT_COUNT) refuse("bad_body", `${what} is a hull of ${points.length / 3} points.`, `${what}.pointsM`, `Give at most ${MAXIMUM_HULL_POINT_COUNT} points: a hull is the simple shape round a thing, never its every corner.`);
    } else {
      if (!isFixed) refuse("bad_body", `${what} is a mesh on a body that moves.`, `${what}.shapeKind`, 'A mesh is for the fixed world (a level\'s ground and walls). Give a moving body boxes, balls, capsules, cylinders or hulls: they collide well and cheaply.');
      const indices = given.triangleIndices;
      const pointCount = points.length / 3;
      if (!Array.isArray(indices) || !indices.length || indices.length % 3 !== 0 || indices.length / 3 > MAXIMUM_MESH_TRIANGLE_COUNT || indices.some((pointIndex) => !Number.isInteger(pointIndex) || pointIndex < 0 || pointIndex >= pointCount)) {
        refuse("bad_body", `${what}.triangleIndices isn't a list of triangles.`, `${what}.triangleIndices`, `Give three point indexes for each triangle, each from 0 to ${pointCount - 1}, for at most ${MAXIMUM_MESH_TRIANGLE_COUNT} triangles.`);
      }
      shape.triangleIndices = indices.slice();
    }
  }
  return { shape, volumeNumber };
}

function percentOf(given, maximumPct, what) {
  if (given === undefined || given === null) return null;
  if (!isFiniteNumber(given) || given < 0 || given > maximumPct) refuse("bad_body", `${what} is ${JSON.stringify(given)}.`, what, `Give a number from 0 to ${maximumPct}, or leave it out for the feel's own.`);
  return given;
}

/**
 * One body's declaration, checked: a thing in the world with shapes of its own, or one of the world's kinds of body
 * (bodyKinds: checkBodyKinds's answer) by its bodyKindName. Answers it whole, every field there, as the simulation
 * takes it. Throws PieceError "bad_body" naming the field at fault.
 */
export function checkBody(declared, what = "body", bodyKinds = []) {
  refuseUnknownKeys(declared, BODY_KEYS, "bad_body", what);
  let given = declared;
  let bodyKindNumber = 0;
  if (declared.bodyKindName !== undefined) {
    bodyKindNumber = bodyKinds.findIndex((bodyKind) => bodyKind.name === declared.bodyKindName) + 1;
    if (bodyKindNumber === 0) refuse("bad_body", `${what}.bodyKindName is ${JSON.stringify(declared.bodyKindName)}.`, `${what}.bodyKindName`, bodyKinds.length ? `Use one of the world's bodyKinds: ${bodyKinds.map((bodyKind) => bodyKind.name).join(", ")}.` : "Declare the kind in the world's bodyKinds first, or give the body shapes of its own.");
    for (const key of [...BODY_KIND_KEYS, "motionKind"]) if (declared[key] !== undefined) refuse("bad_body", `${what} has a bodyKindName and its own ${key}.`, `${what}.${key}`, `Leave ${key} out: a body of a kind is what the kind says. Give it shapes of its own instead of a bodyKindName to make it different.`);
    given = { ...bodyKinds[bodyKindNumber - 1].declared, id: declared.id, positionM: declared.positionM, rotationDeg: declared.rotationDeg };
    for (const key of Object.keys(given)) if (given[key] === undefined) delete given[key];
  }
  const { id, motionKind = "moving" } = given;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) refuse("bad_body", `${what}.id is ${JSON.stringify(id)}.`, `${what}.id`, 'Give 1 to 64 letters, digits, "_", ".", ":" or "-", like "sofa" or "crate:3".');
  if (!MOTION_KINDS.includes(motionKind)) refuse("bad_body", `${what}.motionKind is ${JSON.stringify(motionKind)}.`, `${what}.motionKind`, 'Use "moving" for a thing physics moves (the default), "fixed" for the world that never moves.');
  const isFixed = motionKind === "fixed";
  if (!Array.isArray(given.shapes) || !given.shapes.length || given.shapes.length > MAXIMUM_SHAPE_COUNT) refuse("bad_body", `${what}.shapes isn't a list of 1 to ${MAXIMUM_SHAPE_COUNT} shapes.`, `${what}.shapes`, 'Give its shapes, like [{ shapeKind: "box", sizeM: { x: 2, y: 0.8, z: 0.9 } }].');
  const shaped = given.shapes.map((shape, shapeIndex) => shapeOf(shape, isFixed, `${what}.shapes[${shapeIndex}]`));
  let massKg = null;
  if (!isFixed) {
    if (given.massKg === undefined || given.massKg === null) massKg = Math.min(Math.max(shaped.reduce((totalNumber, each) => totalNumber + each.volumeNumber, 0) * DEFAULT_DENSITY_KG_PER_M3_NUMBER, 0.05), 100_000);
    else if (!isFiniteNumber(given.massKg) || given.massKg < 0.01 || given.massKg > 100_000) refuse("bad_body", `${what}.massKg is ${JSON.stringify(given.massKg)}.`, `${what}.massKg`, "Give how heavy it is in kilograms, from 0.01 to 100000, or leave it out for one worked out from its size.");
    else massKg = given.massKg;
  } else if (given.massKg !== undefined && given.massKg !== null) refuse("bad_body", `${what} is fixed, which has no massKg.`, `${what}.massKg`, "Leave massKg out: the fixed world never moves, however hard it's hit.");
  if (given.canBeGrabbed !== undefined && typeof given.canBeGrabbed !== "boolean") refuse("bad_body", `${what}.canBeGrabbed isn't true or false.`, `${what}.canBeGrabbed`, "Give true or false, or leave it out: a moving body can be grabbed, the fixed world can't.");
  if (given.canBeGrabbed === true && isFixed) refuse("bad_body", `${what} is fixed and canBeGrabbed.`, `${what}.canBeGrabbed`, "Only a moving body can be grabbed and carried.");
  return {
    id,
    // 0 for a body with shapes of its own; else the place of its kind among the world's bodyKinds, from 1.
    bodyKindNumber,
    motionKind,
    positionM: pointOf(given.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${what}.positionM`),
    rotation: rotationOf(given.rotationDeg, "bad_body", `${what}.rotationDeg`),
    massKg,
    bouncePct: percentOf(given.bouncePct, 100, `${what}.bouncePct`),
    gripPct: percentOf(given.gripPct, 300, `${what}.gripPct`),
    canBeGrabbed: given.canBeGrabbed ?? !isFixed,
    shapes: shaped.map((each) => each.shape),
  };
}

/**
 * A world's kinds of body, checked: what a body is made of, by a name, for bodies that are alike (three boxes) and
 * for bodies added while playing, which every side must already know how to make. Answers [{ name, declared }].
 */
function checkBodyKinds(given) {
  if (given === undefined) return [];
  if (!isPlainObject(given) || Object.keys(given).length > MAXIMUM_BODY_KIND_COUNT) refuse("bad_world", `world.bodyKinds isn't an object of up to ${MAXIMUM_BODY_KIND_COUNT} kinds of body, by name.`, "world.bodyKinds", 'Give an object like { crate: { massKg: 8, shapes: [{ shapeKind: "box", sizeM: { x: 0.6, y: 0.6, z: 0.6 } }] } }.');
  return Object.entries(given).map(([name, declared]) => {
    const what = `world.bodyKinds.${name}`;
    if (!BODY_KIND_NAME_PATTERN.test(name)) refuse("bad_world", `"${name}" isn't a kind of body's name.`, what, 'Give lowercase words joined by underscores, like "crate" or "garden_chair".');
    refuseUnknownKeys(declared, BODY_KIND_KEYS, "bad_body", what);
    // Checked as a body of that kind would be: a kind is always of bodies that move.
    checkBody({ ...declared, id: "kind" }, what);
    return { name, declared: { ...declared } };
  });
}

/**
 * A physics world, checked: what createPhysics and physicsKind take. Write it in a file of its own that the game's
 * page and, with a game server, the game server both import, so both build the same world. Throws PieceError
 * "bad_world" or "bad_body" naming the field at fault.
 */
export function definePhysicsWorld(given = {}) {
  refuseUnknownKeys(given, WORLD_KEYS, "bad_world", "world");
  const { bodies = [], character = {}, playerCharacterMode = "on_join", startPositionsM = [{ x: 0, y: 0, z: 0 }], fallOutHeightM = -30 } = given;
  const bodyKinds = checkBodyKinds(given.bodyKinds);
  if (!Array.isArray(bodies) || bodies.length > MAXIMUM_BODY_COUNT) refuse("bad_world", `world.bodies isn't a list of up to ${MAXIMUM_BODY_COUNT} bodies.`, "world.bodies", 'Give the world\'s bodies, like [{ id: "floor", motionKind: "fixed", shapes: [...] }].');
  const ids = new Set();
  const checkedBodies = bodies.map((body, bodyIndex) => {
    const checked = checkBody(body, `world.bodies[${bodyIndex}]`, bodyKinds);
    if (ids.has(checked.id)) refuse("bad_world", `world.bodies names "${checked.id}" twice.`, `world.bodies[${bodyIndex}].id`, "Give each body its own id.");
    ids.add(checked.id);
    return checked;
  });
  refuseUnknownKeys(character, CHARACTER_KEYS, "bad_world", "world.character");
  const radiusM = character.radiusM === undefined ? 0.28 : lengthOf(character.radiusM, "bad_world", "world.character.radiusM", { minimumM: 0.05, maximumM: 5 });
  const heightM = character.heightM === undefined ? 1.5 : lengthOf(character.heightM, "bad_world", "world.character.heightM", { minimumM: 0.2, maximumM: 20 });
  if (heightM < radiusM * 2) refuse("bad_world", "world.character is shorter than it is wide.", "world.character.heightM", "Give a heightM of at least twice the radiusM: a character is a capsule standing up.");
  if (!PLAYER_CHARACTER_MODES.includes(playerCharacterMode)) refuse("bad_world", `world.playerCharacterMode is ${JSON.stringify(playerCharacterMode)}.`, "world.playerCharacterMode", `Use: ${PLAYER_CHARACTER_MODES.join(", ")}.`);
  if (!Array.isArray(startPositionsM) || !startPositionsM.length || startPositionsM.length > MAXIMUM_CHARACTER_COUNT) refuse("bad_world", "world.startPositionsM isn't a list of places.", "world.startPositionsM", "Give where characters start, their feet on the ground, like [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }]: each new character takes the next.");
  if (!isFiniteNumber(fallOutHeightM) || Math.abs(fallOutHeightM) > WORLD_REACH_M) refuse("bad_world", `world.fallOutHeightM is ${JSON.stringify(fallOutHeightM)}.`, "world.fallOutHeightM", "Give the height in metres below which anything that falls is put back where it started, like -30.");
  return {
    bodies: checkedBodies,
    bodyKinds,
    character: { heightM, radiusM },
    playerCharacterMode,
    startPositionsM: startPositionsM.map((position, positionIndex) => pointOf(position, { x: 0, y: 0, z: 0 }, "bad_world", `world.startPositionsM[${positionIndex}]`)),
    fallOutHeightM,
    isPhysicsWorld: true,
  };
}

/** The world something was given as: one definePhysicsWorld made, or a declaration to make one from. */
export function worldOf(given) {
  return given?.isPhysicsWorld === true ? given : definePhysicsWorld(given);
}

/** An id as a body or a character takes one, checked. */
export function checkId(given, code, field) {
  if (typeof given !== "string" || !ID_PATTERN.test(given)) refuse(code, `${JSON.stringify(given)} isn't an id.`, field, 'Give 1 to 64 letters, digits, "_", ".", ":" or "-".');
  return given;
}
