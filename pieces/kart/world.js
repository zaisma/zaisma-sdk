// The circuit as a @zaisma/physics world: road, kerbs, run-off grass, two-sided barrier walls, two wedge jump ramps
// for airtime, and eight karts on vehicleFeel: "kart". Used alike by the browser and the game server.
import { LINE, LINE_BOUNDS, TRACK, pointAt } from "./track.js";
import { KART, kartBodyId } from "./kart.js";

export const KART_COUNT = 8;

export const GRID = {
  /** Rows this far apart, metres; first row this far behind start line; two abreast this far either side. */
  rowM: 6,
  firstM: 5,
  sideM: 3.2,
};

/** Two jump ramps placed on straight sections of the circuit, for airtime and air control. */
export const RAMPS = [
  { distanceM: 38, lengthM: 10, widthM: 8.5, heightM: 1.1 },
  { distanceM: 595, lengthM: 10, widthM: 8.5, heightM: 1.1 },
];

const BARRIER_HEIGHT_M = 1.6;
const KERB_FROM_RAD_PER_M = 0.012;
const SURFACE_NAMES = ["road", "kerb", "grass", "barrier"];

/** Where slot 0..7 stands on the starting grid: { x, z, headingRad }. */
export function gridSlot(slotIndex) {
  const rowIndex = Math.floor(slotIndex / 2);
  const sideNumber = slotIndex % 2 === 0 ? -1 : 1;
  const point = pointAt(-GRID.firstM - rowIndex * GRID.rowM - (sideNumber > 0 ? GRID.rowM / 2 : 0));
  return {
    x: point.x - point.tangentZ * sideNumber * GRID.sideM,
    z: point.z + point.tangentX * sideNumber * GRID.sideM,
    headingRad: Math.atan2(point.tangentX, point.tangentZ),
  };
}

function bendAt(distanceM) {
  const before = pointAt(distanceM - 4);
  const after = pointAt(distanceM + 4);
  return Math.atan2(before.tangentX * after.tangentZ - before.tangentZ * after.tangentX, before.tangentX * after.tangentX + before.tangentZ * after.tangentZ) / 8;
}

/** Appends a flat strip along the circuit line to the mesh builder arrays, facing +Y. */
function appendStrip(points, indices, surfaces, fromM, toM, heightM, surfaceIndex, { startM = 0, endM = LINE.lengthM, stepM = 3 } = {}) {
  const startVertex = points.length / 3;
  let rowIndex = 0;
  for (let distanceM = startM; distanceM <= endM + 1e-6; distanceM += stepM) {
    const point = pointAt(distanceM);
    const rightX = -point.tangentZ;
    const rightZ = point.tangentX;
    points.push(point.x + rightX * fromM, heightM, point.z + rightZ * fromM, point.x + rightX * toM, heightM, point.z + rightZ * toM);
    if (rowIndex > 0) {
      const v = startVertex + rowIndex * 2;
      if (toM > fromM) indices.push(v - 2, v - 1, v, v - 1, v + 1, v);
      else indices.push(v - 2, v, v - 1, v - 1, v, v + 1);
      surfaces.push(surfaceIndex, surfaceIndex);
    }
    rowIndex += 1;
  }
}

/** Appends a vertical two-sided barrier wall along one side of the circuit at offsetM from the centre line. */
function appendBarrier(points, indices, surfaces, offsetM, heightM, stepM = 3) {
  const startVertex = points.length / 3;
  let rowIndex = 0;
  for (let distanceM = 0; distanceM <= LINE.lengthM + 1e-6; distanceM += stepM) {
    const point = pointAt(distanceM);
    const rightX = -point.tangentZ;
    const rightZ = point.tangentX;
    const x = point.x + rightX * offsetM;
    const z = point.z + rightZ * offsetM;
    points.push(x, 0, z, x, heightM, z);
    if (rowIndex > 0) {
      const v = startVertex + rowIndex * 2;
      indices.push(v - 2, v - 1, v, v - 1, v + 1, v);
      surfaces.push(3, 3);
    }
    rowIndex += 1;
  }
}

/** Appends a wedge jump ramp rising smoothly from start to crest along the track direction. */
function appendRamp(points, indices, surfaces, ramp) {
  const halfW = ramp.widthM / 2;
  const start = pointAt(ramp.distanceM);
  const end = pointAt(ramp.distanceM + ramp.lengthM);
  const sRightX = -start.tangentZ;
  const sRightZ = start.tangentX;
  const eRightX = -end.tangentZ;
  const eRightZ = end.tangentX;
  const baseY = 0.03;
  const topY = baseY + ramp.heightM;
  const v = points.length / 3;
  // 0: start-left, 1: start-right, 2: end-left top, 3: end-right top, 4: end-left base, 5: end-right base
  points.push(
    start.x - sRightX * halfW, baseY, start.z - sRightZ * halfW,
    start.x + sRightX * halfW, baseY, start.z + sRightZ * halfW,
    end.x - eRightX * halfW, topY, end.z - eRightZ * halfW,
    end.x + eRightX * halfW, topY, end.z + eRightZ * halfW,
    end.x - eRightX * halfW, baseY, end.z - eRightZ * halfW,
    end.x + eRightX * halfW, baseY, end.z + eRightZ * halfW,
  );
  // Sloped top deck (wound upward +Y), back drop face, and two triangular side walls.
  indices.push(
    v + 0, v + 1, v + 2, v + 1, v + 3, v + 2,
    v + 2, v + 3, v + 4, v + 3, v + 5, v + 4,
    v + 0, v + 2, v + 4,
    v + 1, v + 5, v + 3,
  );
  for (let i = 0; i < 6; i += 1) surfaces.push(0);
}

/** Builds the circuit's fixed physics meshes once (ground road/kerb/ramp deck + two-sided barrier walls). */
function buildCircuitMeshes() {
  const deckPoints = [];
  const deckIndices = [];
  const deckSurfaces = [];
  const halfRoadM = TRACK.widthM / 2;
  // Road deck across the full loop (surface 0 = road).
  appendStrip(deckPoints, deckIndices, deckSurfaces, -halfRoadM, halfRoadM, 0.03, 0, { stepM: 3 });
  // Run-off grass strips either side out to the barriers (surface 2 = grass).
  appendStrip(deckPoints, deckIndices, deckSurfaces, -(TRACK.barrierFromMiddleM + 1), -halfRoadM, 0.015, 2, { stepM: 4 });
  appendStrip(deckPoints, deckIndices, deckSurfaces, halfRoadM, TRACK.barrierFromMiddleM + 1, 0.015, 2, { stepM: 4 });
  // Kerbs on corners (surface 1 = kerb).
  let kerbStartM = null;
  for (let distanceM = 0; distanceM <= LINE.lengthM; distanceM += 2) {
    const isCorner = Math.abs(bendAt(distanceM)) > KERB_FROM_RAD_PER_M && distanceM < LINE.lengthM;
    if (isCorner && kerbStartM === null) kerbStartM = distanceM - 6;
    if (!isCorner && kerbStartM !== null) {
      for (const sideNumber of [-1, 1]) {
        appendStrip(deckPoints, deckIndices, deckSurfaces, sideNumber * halfRoadM, sideNumber * (halfRoadM + TRACK.kerbWidthM), 0.045, 1, { startM: kerbStartM, endM: distanceM + 6, stepM: 2 });
      }
      kerbStartM = null;
    }
  }
  // Wedge jump ramps on the straight stretches.
  for (const ramp of RAMPS) appendRamp(deckPoints, deckIndices, deckSurfaces, ramp);

  const wallPoints = [];
  const wallIndices = [];
  const wallSurfaces = [];
  appendBarrier(wallPoints, wallIndices, wallSurfaces, -TRACK.barrierFromMiddleM, BARRIER_HEIGHT_M, 3);
  appendBarrier(wallPoints, wallIndices, wallSurfaces, TRACK.barrierFromMiddleM, BARRIER_HEIGHT_M, 3);

  return {
    deck: {
      pointsM: new Float32Array(deckPoints),
      triangleIndices: new Uint32Array(deckIndices),
      triangleSurfaceIndices: deckSurfaces,
    },
    walls: {
      pointsM: new Float32Array(wallPoints),
      triangleIndices: new Uint32Array(wallIndices),
      triangleSurfaceIndices: wallSurfaces,
    },
  };
}

let cachedMeshes = null;

/** Character kind for kart drivers: riding-only seat controllers with steering, gas, brake, drift and jump. */
export function createKartDrivers(defineCharacterKind) {
  return defineCharacterKind({
    name: "kart_driver",
    isRidingOnly: true,
    inputFields: [
      { name: "moveX", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
      { name: "moveY", valueKind: "number", minimumNumber: -1, maximumNumber: 1, stepSizeNumber: 0.01 },
      { name: "isBraking", valueKind: "boolean" },
      { name: "isRunning", valueKind: "boolean" },
      { name: "jump", valueKind: "press" },
    ],
    step() {},
  });
}

/** Builds the checked @zaisma/physics circuit world with 8 karts on vehicleFeel: "kart". */
export function createCircuitWorld(definePhysicsWorld) {
  cachedMeshes ??= buildCircuitMeshes();
  const { minimumX, maximumX, minimumZ, maximumZ } = LINE_BOUNDS;
  const centerX = (minimumX + maximumX) / 2;
  const centerZ = (minimumZ + maximumZ) / 2;
  const spanX = maximumX - minimumX + 140;
  const spanZ = maximumZ - minimumZ + 140;

  const kartKind = {
    massKg: 160,
    bouncePct: 25,
    gripPct: 35,
    shapes: [{ shapeKind: "box", sizeM: { x: 1.24, y: 0.44, z: 1.92 } }],
    wheels: [
      { positionM: { x: -0.56, y: -0.14, z: 0.64 }, radiusM: 0.16, widthM: 0.18, suspensionRestM: 0.18, suspensionTravelM: 0.12, isSteered: true, isDriven: false },
      { positionM: { x: 0.56, y: -0.14, z: 0.64 }, radiusM: 0.16, widthM: 0.18, suspensionRestM: 0.18, suspensionTravelM: 0.12, isSteered: true, isDriven: false },
      { positionM: { x: -0.56, y: -0.14, z: -0.68 }, radiusM: 0.18, widthM: 0.24, suspensionRestM: 0.18, suspensionTravelM: 0.12, isSteered: false, isDriven: true },
      { positionM: { x: 0.56, y: -0.14, z: -0.68 }, radiusM: 0.18, widthM: 0.24, suspensionRestM: 0.18, suspensionTravelM: 0.12, isSteered: false, isDriven: true },
    ],
    vehicle: {
      vehicleFeel: "kart",
      surfaces: {
        grass: { gripPct: 70, topSpeedPct: 45 },
        kerb: { gripPct: 95, topSpeedPct: 98 },
      },
    },
    seats: [{ positionM: { x: 0, y: 0.28, z: -0.15 } }],
  };

  const kartBodies = Array.from({ length: KART_COUNT }, (_, slotIndex) => {
    const slot = gridSlot(slotIndex);
    return {
      id: kartBodyId(slotIndex),
      bodyKindName: "kart",
      positionM: { x: slot.x, y: KART.gridHeightM, z: slot.z },
      rotationDeg: { x: 0, y: (slot.headingRad * 180) / Math.PI, z: 0 },
    };
  });

  const startPositionsM = Array.from({ length: KART_COUNT }, (_, slotIndex) => {
    const slot = gridSlot(slotIndex);
    return { x: slot.x, y: KART.gridHeightM + 0.5, z: slot.z };
  });

  return definePhysicsWorld({
    surfaceNames: SURFACE_NAMES,
    bodyKinds: { kart: kartKind },
    startPositionsM,
    fallOutHeightM: -20,
    bodies: [
      {
        id: "ground:island",
        motionKind: "fixed",
        positionM: { x: centerX, y: -0.5, z: centerZ },
        shapes: [{ shapeKind: "box", sizeM: { x: spanX, y: 1, z: spanZ }, surfaceName: "grass" }],
      },
      {
        id: "track:deck",
        motionKind: "fixed",
        shapes: [{
          shapeKind: "mesh",
          pointsM: cachedMeshes.deck.pointsM,
          triangleIndices: cachedMeshes.deck.triangleIndices,
          triangleSurfaceIndices: cachedMeshes.deck.triangleSurfaceIndices,
        }],
      },
      {
        id: "track:barriers",
        motionKind: "fixed",
        bouncePct: 35,
        gripPct: 15,
        shapes: [{
          shapeKind: "mesh",
          pointsM: cachedMeshes.walls.pointsM,
          triangleIndices: cachedMeshes.walls.triangleIndices,
          triangleSurfaceIndices: cachedMeshes.walls.triangleSurfaceIndices,
          isTwoSided: true,
        }],
      },
      ...kartBodies,
    ],
  });
}
