// A physics world as a game declares it: its bodies (the floor, the walls, the furniture), its characters' size,
// and where they start. Plain data, checked once, with no engine in it: a game writes it in one file that its page
// and its game server both import, so every side builds exactly the same world. The reference is index.d.ts.
import { PieceError } from "../piece/index.js";

export const PIECE_NAME = "@zaisma/physics";

/** Throws this piece's error: code stable, field the argument at fault (or null), fix what to do. */
export function refuse(code, message, field, fix) {
  throw new PieceError(PIECE_NAME, code, { message, field: field ?? null, fix });
}

export const MOTION_KINDS = ["moving", "kinematic", "fixed"];
export const SHAPE_KINDS = ["box", "ball", "capsule", "cylinder", "hull", "mesh", "heightfield"];
export const JOINT_KINDS = ["fixed", "ball", "hinge", "slider", "spring", "rope"];
export const PLAYER_CHARACTER_MODES = ["on_join", "by_game"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

/** Bodies one world holds at most, declared and added while playing together. */
export const MAXIMUM_BODY_COUNT = 1000;
/** Characters one world holds at most: players' and bots'. */
export const MAXIMUM_CHARACTER_COUNT = 64;
const MAXIMUM_SHAPE_COUNT = 16;
const MAXIMUM_HULL_POINT_COUNT = 255;
const MAXIMUM_MESH_TRIANGLE_COUNT = 50_000;
/** A mesh read from a data file may be a whole level's ground: this many triangles at most. */
export const MAXIMUM_DATA_MESH_TRIANGLE_COUNT = 2_000_000;
/** A heightfield's rows and columns of heights, at most: 4,096 by 4,096 is a 4 km valley at a metre a cell. */
const MAXIMUM_HEIGHTFIELD_SIDE_COUNT = 4096;
/** Collision layers one world declares at most (the engine's groups are 16 bits), the built-in "riding" among them. */
export const MAXIMUM_COLLISION_LAYER_COUNT = 16;
/** Joints one world holds at most, declared and added while playing together. */
export const MAXIMUM_JOINT_COUNT = 1000;
const MAXIMUM_WHEEL_COUNT = 8;
const MAXIMUM_SEAT_COUNT = 8;
/** The layer a character riding in a seat is on: it touches nothing, not its seat nor the body under it. */
export const RIDING_LAYER_NAME = "riding";
/** The layers a world has when it declares none: everything touches everything. */
const DEFAULT_LAYER_NAMES = ["world", "body", "character"];
/** How far from the middle of the world anything may be, in metres. */
export const WORLD_REACH_M = 10_000;
/** How heavy a cubic metre of a body is when it doesn't say its mass: furniture is mostly air. */
export const DEFAULT_DENSITY_KG_PER_M3_NUMBER = 250;

const WORLD_KEYS = ["bodies", "bodyKinds", "character", "playerCharacterMode", "startPositionsM", "fallOutHeightM", "collisionLayers", "joints", "substepCount", "groundReachM"];
const BODY_KEYS = ["id", "bodyKindName", "motionKind", "positionM", "rotationDeg", "massKg", "bouncePct", "gripPct", "linearDampingNumber", "angularDampingNumber", "canBeGrabbed", "shapes", "collisionLayerName", "wheels", "vehicle", "seats"];
const BODY_KIND_KEYS = ["massKg", "bouncePct", "gripPct", "linearDampingNumber", "angularDampingNumber", "canBeGrabbed", "shapes", "collisionLayerName", "wheels", "vehicle", "seats"];
const WHEEL_KEYS = ["positionM", "radiusM", "suspensionRestM", "suspensionTravelM", "isSteered", "isDriven"];
const VEHICLE_KEYS = ["maximumEngineForceNewtons", "maximumBrakeForceNewtons", "maximumSteerDeg", "suspensionStiffnessNumber", "suspensionDampingNumber", "frictionSlipNumber", "sideFrictionNumber", "maximumSuspensionForceNewtons", "wheelCollisionLayerNames"];
const SEAT_KEYS = ["positionM", "facingYawDeg"];
const JOINT_KEYS = ["id", "jointKind", "bodyId", "otherBodyId", "anchorM", "otherAnchorM", "axis", "minimumNumber", "maximumNumber", "restLengthM", "stiffnessNumber", "dampingNumber"];
const COLLISION_LAYER_KEYS = ["touches"];
const DATA_PATH_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,199}$/;
const BODY_KIND_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** Kinds of body one world declares at most. */
export const MAXIMUM_BODY_KIND_COUNT = 250;
const SHAPE_KEYS = ["shapeKind", "sizeM", "radiusM", "heightM", "pointsM", "triangleIndices", "triangleGroupNumbers", "positionM", "rotationDeg", "dataPath", "heightsM", "rowCount", "columnCount", "cellSizeM"];
/** A mesh's triangle groups a world switches on and off while playing (doors, bridges): numbered 1 to this; 0 is always there. */
export const MAXIMUM_TRIANGLE_GROUP_NUMBER = 31;
const CHARACTER_KEYS = ["heightM", "radiusM", "stepHeightM", "maximumSlopeDeg"];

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
  if (shapeKind === "heightfield" || (shapeKind === "mesh" && given.dataPath !== undefined)) return groundShapeOf(given, isFixed, what);
  if (shapeKind !== "mesh" && given.triangleGroupNumbers !== undefined) refuse("bad_body", `${what} is a ${shapeKind}, which has no triangleGroupNumbers.`, `${what}.triangleGroupNumbers`, "Only a mesh's triangles come in groups.");
  for (const key of ["dataPath", "heightsM", "rowCount", "columnCount", "cellSizeM"]) if (given[key] !== undefined) refuse("bad_body", `${what} is a ${shapeKind}, which has no ${key}.`, `${what}.${key}`, key === "dataPath" ? "Only a mesh or a heightfield is read from a data file." : "rowCount, columnCount, cellSizeM and heightsM are a heightfield's.");
  const takes = { box: ["sizeM"], ball: ["radiusM"], capsule: ["radiusM", "heightM"], cylinder: ["radiusM", "heightM"], hull: ["pointsM"], mesh: ["pointsM", "triangleIndices"] }[shapeKind];
  for (const key of ["sizeM", "radiusM", "heightM", "pointsM", "triangleIndices"]) {
    if (takes.includes(key) !== (given[key] !== undefined)) {
      refuse("bad_body", takes.includes(key) ? `${what} is a ${shapeKind} with no ${key}.` : `${what} is a ${shapeKind}, which has no ${key}.`, `${what}.${key}`, `A ${shapeKind} takes: ${takes.join(", ")}.`);
    }
  }
  const shape = { shapeKind, sizeM: null, radiusM: null, heightM: null, pointsM: null, triangleIndices: null, triangleGroupNumbers: null, dataPath: null, heightsM: null, rowCount: null, columnCount: null, cellSizeM: null, positionM: pointOf(given.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${what}.positionM`), rotation: rotationOf(given.rotationDeg, "bad_body", `${what}.rotationDeg`) };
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
    // A level's collision may come as a typed array the game already holds: taken as it is, never copied.
    const isTyped = points instanceof Float32Array;
    if (!(Array.isArray(points) || isTyped) || points.length < 12 || points.length % 3 !== 0 || Array.prototype.some.call(points, (part) => !isFiniteNumber(part) || Math.abs(part) > WORLD_REACH_M)) {
      refuse("bad_body", `${what}.pointsM isn't a list of points.`, `${what}.pointsM`, "Give the points as numbers in a row, x, y, z of each in metres (a list, or a Float32Array): at least four points.");
    }
    shape.pointsM = isTyped ? points : points.slice();
    const low = { x: Infinity, y: Infinity, z: Infinity };
    const high = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let index = 0; index < points.length; index += 3) {
      low.x = Math.min(low.x, points[index]);
      low.y = Math.min(low.y, points[index + 1]);
      low.z = Math.min(low.z, points[index + 2]);
      high.x = Math.max(high.x, points[index]);
      high.y = Math.max(high.y, points[index + 1]);
      high.z = Math.max(high.z, points[index + 2]);
    }
    // Half the box round it: near enough for a made-up mass, and a body that minds says its own.
    volumeNumber = ((high.x - low.x) * (high.y - low.y) * (high.z - low.z)) / 2;
    if (shapeKind === "hull") {
      if (points.length / 3 > MAXIMUM_HULL_POINT_COUNT) refuse("bad_body", `${what} is a hull of ${points.length / 3} points.`, `${what}.pointsM`, `Give at most ${MAXIMUM_HULL_POINT_COUNT} points: a hull is the simple shape round a thing, never its every corner.`);
    } else {
      if (!isFixed) refuse("bad_body", `${what} is a mesh on a body that moves.`, `${what}.shapeKind`, 'A mesh is for the fixed world (a level\'s ground and walls). Give a moving body boxes, balls, capsules, cylinders or hulls: they collide well and cheaply.');
      const indices = given.triangleIndices;
      const pointCount = points.length / 3;
      const isTypedIndices = indices instanceof Uint32Array;
      const maximumTriangleCount = isTyped && isTypedIndices ? MAXIMUM_DATA_MESH_TRIANGLE_COUNT : MAXIMUM_MESH_TRIANGLE_COUNT;
      if (!(Array.isArray(indices) || isTypedIndices) || !indices.length || indices.length % 3 !== 0 || indices.length / 3 > maximumTriangleCount || Array.prototype.some.call(indices, (pointIndex) => !Number.isInteger(pointIndex) || pointIndex < 0 || pointIndex >= pointCount)) {
        refuse("bad_body", `${what}.triangleIndices isn't a list of triangles.`, `${what}.triangleIndices`, `Give three point indexes for each triangle, each from 0 to ${pointCount - 1}, for at most ${MAXIMUM_MESH_TRIANGLE_COUNT} triangles (${MAXIMUM_DATA_MESH_TRIANGLE_COUNT} as a Float32Array and a Uint32Array).`);
      }
      shape.triangleIndices = isTypedIndices ? indices : indices.slice();
      shape.triangleGroupNumbers = triangleGroupsOf(given.triangleGroupNumbers, indices.length / 3, what);
    }
  }
  return { shape, volumeNumber };
}

/** A mesh's triangle groups, checked: one number a triangle, 0 (always there) or a group from 1 to 31 the world switches. */
function triangleGroupsOf(given, triangleCount, what) {
  if (given === undefined) return null;
  const isList = Array.isArray(given) || given instanceof Uint8Array;
  if (!isList || given.length !== triangleCount || Array.prototype.some.call(given, (groupNumber) => !Number.isInteger(groupNumber) || groupNumber < 0 || groupNumber > MAXIMUM_TRIANGLE_GROUP_NUMBER)) {
    refuse("bad_body", `${what}.triangleGroupNumbers isn't a group for each of its ${triangleCount} triangles.`, `${what}.triangleGroupNumbers`, `Give one number a triangle (a list or a Uint8Array): 0 for always there, or a group from 1 to ${MAXIMUM_TRIANGLE_GROUP_NUMBER} that setTriangleGroup switches on and off (a door, a bridge).`);
  }
  return Uint8Array.from(given);
}

/**
 * A level's ground, checked: a heightfield (rows of heights a cell apart, given or read from a data file) or a mesh
 * read from a data file. Only the fixed world has one. A heightfield's file is its heights as 32-bit floats, little
 * endian, row after row (a row runs along +x; the next row is cellSizeM further along +z); a mesh's file is its point
 * count and triangle count as 32-bit whole numbers, then the points' x, y, z as 32-bit floats, then three point
 * indexes a triangle as 32-bit whole numbers.
 */
function groundShapeOf(given, isFixed, what) {
  const { shapeKind } = given;
  if (!isFixed) refuse("bad_body", `${what} is a ${shapeKind} on a body that moves.`, `${what}.shapeKind`, "A heightfield or a mesh read from a file is the fixed world's ground: give its body motionKind \"fixed\".");
  const shape = { shapeKind, sizeM: null, radiusM: null, heightM: null, pointsM: null, triangleIndices: null, triangleGroupNumbers: null, dataPath: null, heightsM: null, rowCount: null, columnCount: null, cellSizeM: null, positionM: pointOf(given.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${what}.positionM`), rotation: rotationOf(given.rotationDeg, "bad_body", `${what}.rotationDeg`) };
  for (const key of ["sizeM", "radiusM", "heightM", "pointsM", "triangleIndices", ...(shapeKind === "heightfield" ? ["triangleGroupNumbers"] : [])]) if (given[key] !== undefined) refuse("bad_body", `${what} is a ${shapeKind} ${shapeKind === "mesh" ? "read from a file" : ""}, which has no ${key}.`, `${what}.${key}`, shapeKind === "mesh" ? "A mesh gives either pointsM and triangleIndices, or dataPath." : "A heightfield takes rowCount, columnCount, cellSizeM, and heightsM or dataPath.");
  if (given.dataPath !== undefined) {
    if (typeof given.dataPath !== "string" || !DATA_PATH_PATTERN.test(given.dataPath) || given.dataPath.includes("..")) refuse("bad_body", `${what}.dataPath is ${JSON.stringify(given.dataPath)}.`, `${what}.dataPath`, 'Give the data file\'s path from the game\'s folder (and the same from zaisma-server/), like "levels/valley-heights.bin".');
    shape.dataPath = given.dataPath;
  }
  if (shapeKind === "mesh") {
    // A mesh read from a file may still say its triangles' groups; how many it has is known once the file is read.
    if (given.triangleGroupNumbers !== undefined) shape.triangleGroupNumbers = triangleGroupsOf(given.triangleGroupNumbers, given.triangleGroupNumbers?.length, what);
    return { shape, volumeNumber: 0 };
  }
  for (const key of ["rowCount", "columnCount"]) {
    if (!Number.isInteger(given[key]) || given[key] < 2 || given[key] > MAXIMUM_HEIGHTFIELD_SIDE_COUNT) refuse("bad_body", `${what}.${key} is ${JSON.stringify(given[key])}.`, `${what}.${key}`, `Give how many ${key === "rowCount" ? "rows (along +z)" : "columns (along +x)"} of heights it has, from 2 to ${MAXIMUM_HEIGHTFIELD_SIDE_COUNT}.`);
    shape[key] = given[key];
  }
  shape.cellSizeM = lengthOf(given.cellSizeM, "bad_body", `${what}.cellSizeM`, { minimumM: 0.05, maximumM: 100 });
  if ((given.heightsM === undefined) === (given.dataPath === undefined)) refuse("bad_body", `${what} needs heightsM or dataPath, one of them.`, `${what}.heightsM`, "Give the heights as a list (rowCount times columnCount numbers, row after row), or dataPath for a file of them.");
  if (given.heightsM !== undefined) {
    const heights = given.heightsM;
    const isList = Array.isArray(heights) || heights instanceof Float32Array || heights instanceof Float64Array;
    if (!isList || heights.length !== shape.rowCount * shape.columnCount || Array.prototype.some.call(heights, (heightM) => !isFiniteNumber(heightM) || Math.abs(heightM) > WORLD_REACH_M)) refuse("bad_body", `${what}.heightsM isn't ${shape.rowCount * shape.columnCount} heights.`, `${what}.heightsM`, "Give rowCount times columnCount heights in metres, row after row.");
    shape.heightsM = Float32Array.from(heights);
  }
  return { shape, volumeNumber: 0 };
}

function dampingOf(given, isFixed, what) {
  if (given === undefined || given === null) return null;
  if (isFixed || !isFiniteNumber(given) || given < 0 || given > 100) refuse("bad_body", `${what} is ${JSON.stringify(given)}.`, what, "Give how quickly it slows by itself, from 0 (never) to 100, on a body that moves; or leave it out for the world's.");
  return given;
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
  if (given.collisionLayerName !== undefined && (typeof given.collisionLayerName !== "string" || !BODY_KIND_NAME_PATTERN.test(given.collisionLayerName))) refuse("bad_body", `${what}.collisionLayerName is ${JSON.stringify(given.collisionLayerName)}.`, `${what}.collisionLayerName`, "Give the name of one of the world's collisionLayers.");
  if (!Array.isArray(given.shapes) || !given.shapes.length || given.shapes.length > MAXIMUM_SHAPE_COUNT) refuse("bad_body", `${what}.shapes isn't a list of 1 to ${MAXIMUM_SHAPE_COUNT} shapes.`, `${what}.shapes`, 'Give its shapes, like [{ shapeKind: "box", sizeM: { x: 2, y: 0.8, z: 0.9 } }].');
  const shaped = given.shapes.map((shape, shapeIndex) => shapeOf(shape, isFixed, `${what}.shapes[${shapeIndex}]`));
  let massKg = null;
  if (!isFixed) {
    if (given.massKg === undefined || given.massKg === null) massKg = Math.min(Math.max(shaped.reduce((totalNumber, each) => totalNumber + each.volumeNumber, 0) * DEFAULT_DENSITY_KG_PER_M3_NUMBER, 0.05), 100_000);
    else if (!isFiniteNumber(given.massKg) || given.massKg < 0.01 || given.massKg > 100_000) refuse("bad_body", `${what}.massKg is ${JSON.stringify(given.massKg)}.`, `${what}.massKg`, "Give how heavy it is in kilograms, from 0.01 to 100000, or leave it out for one worked out from its size.");
    else massKg = given.massKg;
  } else if (given.massKg !== undefined && given.massKg !== null) refuse("bad_body", `${what} is fixed, which has no massKg.`, `${what}.massKg`, "Leave massKg out: the fixed world never moves, however hard it's hit.");
  const wheels = checkWheels(given.wheels, isFixed, what);
  const vehicle = checkVehicle(given.vehicle, wheels, what);
  const seats = checkSeats(given.seats, isFixed, what);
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
    // null: the world's (0.05 and 0.2): how quickly a body's speed and spin die away by themselves.
    linearDampingNumber: dampingOf(given.linearDampingNumber, isFixed, `${what}.linearDampingNumber`),
    angularDampingNumber: dampingOf(given.angularDampingNumber, isFixed, `${what}.angularDampingNumber`),
    canBeGrabbed: given.canBeGrabbed ?? motionKind === "moving",
    shapes: shaped.map((each) => each.shape),
    collisionLayerName: given.collisionLayerName ?? (isFixed ? "world" : "body"),
    wheels,
    vehicle,
    seats,
  };
}

/** A vehicle's wheels, checked: each where it hangs from the body, its size and its springs. */
function checkWheels(given, isFixed, what) {
  if (given === undefined) return [];
  if (isFixed || !Array.isArray(given) || !given.length || given.length > MAXIMUM_WHEEL_COUNT) refuse("bad_body", `${what}.wheels isn't a list of 1 to ${MAXIMUM_WHEEL_COUNT} wheels on a body that moves.`, `${what}.wheels`, 'Give each wheel as { positionM, radiusM, isSteered, isDriven }: where it hangs from the body, like { x: -0.8, y: -0.2, z: 1.3 } for the front left.');
  return given.map((wheel, wheelIndex) => {
    const wheelWhat = `${what}.wheels[${wheelIndex}]`;
    refuseUnknownKeys(wheel, WHEEL_KEYS, "bad_body", wheelWhat);
    for (const key of ["isSteered", "isDriven"]) if (wheel[key] !== undefined && typeof wheel[key] !== "boolean") refuse("bad_body", `${wheelWhat}.${key} isn't true or false.`, `${wheelWhat}.${key}`, "Give true or false.");
    return {
      positionM: pointOf(wheel.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${wheelWhat}.positionM`),
      radiusM: lengthOf(wheel.radiusM, "bad_body", `${wheelWhat}.radiusM`, { minimumM: 0.02, maximumM: 5 }),
      suspensionRestM: wheel.suspensionRestM === undefined ? 0.3 : lengthOf(wheel.suspensionRestM, "bad_body", `${wheelWhat}.suspensionRestM`, { minimumM: 0.01, maximumM: 3 }),
      suspensionTravelM: wheel.suspensionTravelM === undefined ? 0.25 : lengthOf(wheel.suspensionTravelM, "bad_body", `${wheelWhat}.suspensionTravelM`, { minimumM: 0.01, maximumM: 3 }),
      isSteered: wheel.isSteered ?? false,
      isDriven: wheel.isDriven ?? true,
    };
  });
}

const positiveNumberOf = (given, fallbackNumber, maximumNumber, what) => {
  if (given === undefined) return fallbackNumber;
  if (!isFiniteNumber(given) || given < 0 || given > maximumNumber) refuse("bad_body", `${what} is ${JSON.stringify(given)}.`, what, `Give a number from 0 to ${maximumNumber}, or leave it out.`);
  return given;
};

/** How a vehicle drives, checked: its engine, brakes, steering and springs. Only a body with wheels has one. */
function checkVehicle(given, wheels, what) {
  if (given === undefined) return wheels.length ? checkVehicle({}, wheels, what) : null;
  if (!wheels.length) refuse("bad_body", `${what} has a vehicle but no wheels.`, `${what}.vehicle`, "Give it wheels too, or leave vehicle out.");
  refuseUnknownKeys(given, VEHICLE_KEYS, "bad_body", `${what}.vehicle`);
  return {
    maximumEngineForceNewtons: positiveNumberOf(given.maximumEngineForceNewtons, 4000, 1_000_000, `${what}.vehicle.maximumEngineForceNewtons`),
    maximumBrakeForceNewtons: positiveNumberOf(given.maximumBrakeForceNewtons, 60, 1_000_000, `${what}.vehicle.maximumBrakeForceNewtons`),
    maximumSteerDeg: positiveNumberOf(given.maximumSteerDeg, 32, 80, `${what}.vehicle.maximumSteerDeg`),
    suspensionStiffnessNumber: positiveNumberOf(given.suspensionStiffnessNumber, 28, 1000, `${what}.vehicle.suspensionStiffnessNumber`),
    suspensionDampingNumber: positiveNumberOf(given.suspensionDampingNumber, 2.3, 100, `${what}.vehicle.suspensionDampingNumber`),
    frictionSlipNumber: positiveNumberOf(given.frictionSlipNumber, 10.5, 1000, `${what}.vehicle.frictionSlipNumber`),
    sideFrictionNumber: positiveNumberOf(given.sideFrictionNumber, 1, 10, `${what}.vehicle.sideFrictionNumber`),
    // null: the engine's 6,000 N, or more for a heavy vehicle (two and a half times its weight on each wheel).
    maximumSuspensionForceNewtons: given.maximumSuspensionForceNewtons === undefined ? null : positiveNumberOf(given.maximumSuspensionForceNewtons, null, 10_000_000, `${what}.vehicle.maximumSuspensionForceNewtons`),
    // null: every layer the vehicle touches but characters'.
    wheelCollisionLayerNames: wheelLayerNamesOf(given.wheelCollisionLayerNames, `${what}.vehicle.wheelCollisionLayerNames`),
  };
}

function wheelLayerNamesOf(given, what) {
  if (given === undefined) return null;
  if (!Array.isArray(given) || given.length > MAXIMUM_COLLISION_LAYER_COUNT || given.some((name) => typeof name !== "string" || !BODY_KIND_NAME_PATTERN.test(name))) refuse("bad_body", `${what} isn't a list of collision layers' names.`, what, 'Give the layers the wheels stand on, like ["world"]; or leave it out for every layer the vehicle touches but characters\'.');
  return [...given];
}

/** Where characters sit on a body (a car's seats, a cart's bench), checked. */
function checkSeats(given, isFixed, what) {
  if (given === undefined) return [];
  if (!Array.isArray(given) || !given.length || given.length > MAXIMUM_SEAT_COUNT) refuse("bad_body", `${what}.seats isn't a list of 1 to ${MAXIMUM_SEAT_COUNT} seats.`, `${what}.seats`, "Give where each sitter's feet go on the body, like [{ positionM: { x: -0.4, y: 0.2, z: 0.1 } }]: the first is the driver's.");
  return given.map((seat, seatIndex) => {
    const seatWhat = `${what}.seats[${seatIndex}]`;
    refuseUnknownKeys(seat, SEAT_KEYS, "bad_body", seatWhat);
    if (seat.facingYawDeg !== undefined && !isFiniteNumber(seat.facingYawDeg)) refuse("bad_body", `${seatWhat}.facingYawDeg isn't a number.`, `${seatWhat}.facingYawDeg`, "Give which way a sitter faces, in degrees about the body's up, or leave it out for the body's forward (+z).");
    return { positionM: pointOf(seat.positionM, { x: 0, y: 0, z: 0 }, "bad_body", `${seatWhat}.positionM`), facingYawRad: ((seat.facingYawDeg ?? 0) * Math.PI) / 180 };
  });
}

/** The world's collision layers, checked: names, and which touch which (both ways). Answers [{ name, touchedNames }], "riding" last. */
function checkCollisionLayers(given) {
  const declared = given === undefined ? Object.fromEntries(DEFAULT_LAYER_NAMES.map((name) => [name, { touches: DEFAULT_LAYER_NAMES }])) : given;
  if (!isPlainObject(declared) || !Object.keys(declared).length || Object.keys(declared).length > MAXIMUM_COLLISION_LAYER_COUNT - 1) refuse("bad_world", `world.collisionLayers isn't an object of 1 to ${MAXIMUM_COLLISION_LAYER_COUNT - 1} layers, by name.`, "world.collisionLayers", 'Give an object like { world: { touches: ["world", "body", "character"] }, body: { touches: ["world", "body", "character"] }, character: { touches: ["world", "body"] } }.');
  const names = Object.keys(declared);
  for (const name of names) {
    if (!BODY_KIND_NAME_PATTERN.test(name) || name === RIDING_LAYER_NAME) refuse("bad_world", `"${name}" isn't a collision layer's name.`, `world.collisionLayers.${name}`, `Give lowercase words joined by underscores, like "vehicle"; "${RIDING_LAYER_NAME}" is the piece's own (what sits in a seat touches nothing).`);
    refuseUnknownKeys(declared[name], COLLISION_LAYER_KEYS, "bad_world", `world.collisionLayers.${name}`);
    const touches = declared[name].touches ?? [];
    if (!Array.isArray(touches) || touches.some((touched) => !names.includes(touched))) refuse("bad_world", `world.collisionLayers.${name}.touches names a layer the world doesn't have.`, `world.collisionLayers.${name}.touches`, `Give names from: ${names.join(", ")}.`);
  }
  for (const needed of ["world", "body", "character"]) if (!names.includes(needed)) refuse("bad_world", `world.collisionLayers has no "${needed}".`, "world.collisionLayers", 'Declare "world" (the fixed world\'s), "body" (moving bodies\') and "character" (characters\') too: they\'re where things are unless they name another.');
  // Touching goes both ways: a layer touches another when either says so.
  const layers = names.map((name) => ({ name, touchedNames: new Set(declared[name].touches ?? []) }));
  for (const layer of layers) for (const other of layers) if (other.touchedNames.has(layer.name)) layer.touchedNames.add(other.name);
  return [...layers.map((layer) => ({ name: layer.name, touchedNames: [...layer.touchedNames] })), { name: RIDING_LAYER_NAME, touchedNames: [] }];
}

/** A joint's declaration, checked: two bodies (or a body and the world) held together as its kind holds them. */
export function checkJoint(given, what, bodyIdOf = () => true) {
  refuseUnknownKeys(given, JOINT_KEYS, "bad_joint", what);
  const { id, jointKind, bodyId, otherBodyId = null } = given;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) refuse("bad_joint", `${what}.id is ${JSON.stringify(id)}.`, `${what}.id`, 'Give 1 to 64 letters, digits, "_", ".", ":" or "-", like "cart:1:hitch".');
  if (!JOINT_KINDS.includes(jointKind)) refuse("bad_joint", `${what}.jointKind is ${JSON.stringify(jointKind)}.`, `${what}.jointKind`, `Use: ${JOINT_KINDS.join(", ")}.`);
  for (const [key, given] of [["bodyId", bodyId], ["otherBodyId", otherBodyId]]) {
    if (key === "otherBodyId" && given === null) continue;
    if (typeof given !== "string" || !bodyIdOf(given)) refuse("bad_joint", `${what}.${key} is ${JSON.stringify(given)}.`, `${what}.${key}`, key === "otherBodyId" ? "Give the id of the other body or character it holds, or leave it out to hold the body to where it is in the world." : "Give the id of a body (or a character) in the world.");
  }
  const numberOf = (key, fallbackNumber, minimumNumber, maximumNumber) => {
    if (given[key] === undefined) return fallbackNumber;
    if (!isFiniteNumber(given[key]) || given[key] < minimumNumber || given[key] > maximumNumber) refuse("bad_joint", `${what}.${key} is ${JSON.stringify(given[key])}.`, `${what}.${key}`, `Give a number from ${minimumNumber} to ${maximumNumber}, or leave it out.`);
    return given[key];
  };
  const axis = pointOf(given.axis, { x: 0, y: 1, z: 0 }, "bad_joint", `${what}.axis`);
  if (Math.hypot(axis.x, axis.y, axis.z) < 1e-6) refuse("bad_joint", `${what}.axis has no length.`, `${what}.axis`, "Give the direction it turns about (a hinge) or slides along (a slider), like { x: 0, y: 1, z: 0 }.");
  return {
    id,
    jointKind,
    bodyId,
    otherBodyId,
    anchorM: pointOf(given.anchorM, { x: 0, y: 0, z: 0 }, "bad_joint", `${what}.anchorM`),
    otherAnchorM: pointOf(given.otherAnchorM, { x: 0, y: 0, z: 0 }, "bad_joint", `${what}.otherAnchorM`),
    axis,
    minimumNumber: given.minimumNumber === undefined ? null : numberOf("minimumNumber", 0, -WORLD_REACH_M, WORLD_REACH_M),
    maximumNumber: given.maximumNumber === undefined ? null : numberOf("maximumNumber", 0, -WORLD_REACH_M, WORLD_REACH_M),
    restLengthM: numberOf("restLengthM", 0, 0, WORLD_REACH_M),
    stiffnessNumber: numberOf("stiffnessNumber", 2000, 0, 1e9),
    dampingNumber: numberOf("dampingNumber", 100, 0, 1e9),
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
  const { bodies = [], character = {}, playerCharacterMode = "on_join", startPositionsM = [{ x: 0, y: 0, z: 0 }], fallOutHeightM = -30, joints = [], substepCount = 2, groundReachM = 24 } = given;
  const collisionLayers = checkCollisionLayers(given.collisionLayers);
  const bodyKinds = checkBodyKinds(given.bodyKinds);
  if (!Array.isArray(bodies) || bodies.length > MAXIMUM_BODY_COUNT) refuse("bad_world", `world.bodies isn't a list of up to ${MAXIMUM_BODY_COUNT} bodies.`, "world.bodies", 'Give the world\'s bodies, like [{ id: "floor", motionKind: "fixed", shapes: [...] }].');
  const ids = new Set();
  const checkedBodies = bodies.map((body, bodyIndex) => {
    const checked = checkBody(body, `world.bodies[${bodyIndex}]`, bodyKinds);
    if (ids.has(checked.id)) refuse("bad_world", `world.bodies names "${checked.id}" twice.`, `world.bodies[${bodyIndex}].id`, "Give each body its own id.");
    ids.add(checked.id);
    return checked;
  });
  const layerNames = collisionLayers.map((layer) => layer.name);
  for (const [bodyIndex, body] of checkedBodies.entries()) if (!layerNames.includes(body.collisionLayerName)) refuse("bad_world", `world.bodies[${bodyIndex}].collisionLayerName is "${body.collisionLayerName}".`, `world.bodies[${bodyIndex}].collisionLayerName`, `Use one of the world's collisionLayers: ${layerNames.join(", ")}.`);
  for (const bodyKind of bodyKinds) {
    const layerName = bodyKind.declared.collisionLayerName ?? "body";
    if (!layerNames.includes(layerName)) refuse("bad_world", `world.bodyKinds.${bodyKind.name}.collisionLayerName is "${layerName}".`, `world.bodyKinds.${bodyKind.name}.collisionLayerName`, `Use one of the world's collisionLayers: ${layerNames.join(", ")}.`);
  }
  const wheelLayerNamesOfKinds = bodyKinds.map((bodyKind) => [`world.bodyKinds.${bodyKind.name}`, bodyKind.declared.vehicle?.wheelCollisionLayerNames]);
  for (const [what, wheelLayerNames] of [...checkedBodies.map((body, bodyIndex) => [`world.bodies[${bodyIndex}]`, body.vehicle?.wheelCollisionLayerNames]), ...wheelLayerNamesOfKinds]) {
    for (const name of wheelLayerNames ?? []) if (!layerNames.includes(name)) refuse("bad_world", `${what}.vehicle.wheelCollisionLayerNames names "${name}".`, `${what}.vehicle.wheelCollisionLayerNames`, `Use the world's collisionLayers: ${layerNames.join(", ")}.`);
  }
  if (!Array.isArray(joints) || joints.length > MAXIMUM_JOINT_COUNT) refuse("bad_world", `world.joints isn't a list of up to ${MAXIMUM_JOINT_COUNT} joints.`, "world.joints", 'Give joints like [{ id: "door:hinge", jointKind: "hinge", bodyId: "door", anchorM: { x: -0.45, y: 0, z: 0 } }].');
  const jointIds = new Set();
  const checkedJoints = joints.map((joint, jointIndex) => {
    const checked = checkJoint(joint, `world.joints[${jointIndex}]`, (bodyId) => ids.has(bodyId));
    if (jointIds.has(checked.id)) refuse("bad_world", `world.joints names "${checked.id}" twice.`, `world.joints[${jointIndex}].id`, "Give each joint its own id.");
    jointIds.add(checked.id);
    return checked;
  });
  if (!Number.isInteger(substepCount) || substepCount < 1 || substepCount > 8) refuse("bad_world", `world.substepCount is ${JSON.stringify(substepCount)}.`, "world.substepCount", "Give how many times the engine steps in each of the room's fixed steps, from 1 to 8: 2 (the default) steps a 30-a-second room 60 times a second, which cars and quick things want.");
  const groundReach = lengthOf(groundReachM, "bad_world", "world.groundReachM", { minimumM: 2, maximumM: 1000 });
  refuseUnknownKeys(character, CHARACTER_KEYS, "bad_world", "world.character");
  const radiusM = character.radiusM === undefined ? 0.28 : lengthOf(character.radiusM, "bad_world", "world.character.radiusM", { minimumM: 0.05, maximumM: 5 });
  const heightM = character.heightM === undefined ? 1.5 : lengthOf(character.heightM, "bad_world", "world.character.heightM", { minimumM: 0.2, maximumM: 20 });
  if (heightM < radiusM * 2) refuse("bad_world", "world.character is shorter than it is wide.", "world.character.heightM", "Give a heightM of at least twice the radiusM: a character is a capsule standing up.");
  const stepHeightM = character.stepHeightM === undefined ? 0.35 : lengthOf(character.stepHeightM, "bad_world", "world.character.stepHeightM", { minimumM: 0, maximumM: 5 });
  if (character.maximumSlopeDeg !== undefined && (!isFiniteNumber(character.maximumSlopeDeg) || character.maximumSlopeDeg < 0 || character.maximumSlopeDeg > 89)) refuse("bad_world", `world.character.maximumSlopeDeg is ${JSON.stringify(character.maximumSlopeDeg)}.`, "world.character.maximumSlopeDeg", "Give the steepest ground a character walks up, in degrees from 0 to 89.");
  const maximumSlopeDeg = character.maximumSlopeDeg ?? 50;
  if (!PLAYER_CHARACTER_MODES.includes(playerCharacterMode)) refuse("bad_world", `world.playerCharacterMode is ${JSON.stringify(playerCharacterMode)}.`, "world.playerCharacterMode", `Use: ${PLAYER_CHARACTER_MODES.join(", ")}.`);
  if (!Array.isArray(startPositionsM) || !startPositionsM.length || startPositionsM.length > MAXIMUM_CHARACTER_COUNT) refuse("bad_world", "world.startPositionsM isn't a list of places.", "world.startPositionsM", "Give where characters start, their feet on the ground, like [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }]: each new character takes the next.");
  if (!isFiniteNumber(fallOutHeightM) || Math.abs(fallOutHeightM) > WORLD_REACH_M) refuse("bad_world", `world.fallOutHeightM is ${JSON.stringify(fallOutHeightM)}.`, "world.fallOutHeightM", "Give the height in metres below which anything that falls is put back where it started, like -30.");
  return {
    bodies: checkedBodies,
    bodyKinds,
    character: { heightM, radiusM, stepHeightM, maximumSlopeDeg },
    collisionLayers,
    joints: checkedJoints,
    substepCount,
    groundReachM: groundReach,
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
