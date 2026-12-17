// The look, part one: the circuit on its island. The road along the track's line with its white edges, red and white
// kerbs through the corners, the barrier both sides, the start line, the grid and the lights over it, a grandstand down
// the main straight, palms, a beach, the sea round it all and a lighthouse on the point. The race never sees any of it.
import * as THREE from "three";
import { LINE, LINE_BOUNDS, TRACK, pointAt } from "../track.js";
import { RACE, gridSlot } from "../race.js";
import { RAMPS } from "../world.js";

/** A sunny afternoon by the sea. */
export const CIRCUIT_LIGHTING = {
  timeOfDayHours: 15.4,
  dayLengthMin: 0,
  sunPeakElevationDeg: 62,
  sunPathTurnDeg: 35,
  weather: "clear",
  weatherChangeDurationSec: 0,
  season: "summer",
  cloudsPct: 22,
  windStrengthPct: 45,
  saturationPct: 124,
  contrastPct: 108,
  warmthPct: 8,
  vignettePct: 8,
  shadeFloorPct: 16,
  // The soft shadow under each kart: light, so it grounds the kart without a dark smear when it drives into the sun.
  contactShadowsPct: 35,
};

/** A corner sharper than this, radians a metre, gets kerbs. */
const KERB_FROM_RAD_PER_M = 0.012;
const KERB_BLOCK_M = 2;
const BARRIER_BLOCK_M = 3;
const BARRIER_HEIGHT_M = 0.85;
/** Nothing stands nearer the line than this, metres: palms, stands, the lighthouse. */
const CLEAR_OF_LINE_M = 19;

/** How sharp the line turns at a distance round it, radians a metre. */
function bendAt(distanceM) {
  const before = pointAt(distanceM - 4);
  const after = pointAt(distanceM + 4);
  return Math.atan2(before.tangentX * after.tangentZ - before.tangentZ * after.tangentX, before.tangentX * after.tangentX + before.tangentZ * after.tangentZ) / 8;
}

/** The nearest the line comes to a place, metres. */
function distanceToLine(x, z) {
  let bestM = Infinity;
  for (let index = 0; index < LINE.points.length; index += 4) {
    const point = LINE.points[index];
    bestM = Math.min(bestM, Math.hypot(point.x - x, point.z - z));
  }
  return bestM;
}

/** A canvas made into a repeating texture. */
function picture(sizePx, draw, repeat = [1, 1]) {
  const canvas = document.createElement("canvas");
  canvas.width = sizePx;
  canvas.height = sizePx;
  draw(canvas.getContext("2d"), sizePx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Speckle over a colour: tarmac's grit, grass's blades, sand's grains. */
function speckle(canvasContext, sizePx, base, dots, dotCount, dotPx) {
  canvasContext.fillStyle = base;
  canvasContext.fillRect(0, 0, sizePx, sizePx);
  for (let index = 0; index < dotCount; index += 1) {
    canvasContext.fillStyle = dots[index % dots.length];
    canvasContext.globalAlpha = 0.25 + Math.random() * 0.5;
    canvasContext.fillRect(Math.random() * sizePx, Math.random() * sizePx, dotPx * (0.5 + Math.random()), dotPx * (0.5 + Math.random()));
  }
  canvasContext.globalAlpha = 1;
}

/** A strip along the line from across fromM to toM (right of the line above 0), y up: a BufferGeometry, v in metres. */
function stripAlong(fromM, toM, heightM, { startM = 0, endM = LINE.lengthM, stepM = 1 } = {}) {
  const positions = [];
  const uvs = [];
  const indexes = [];
  let stripRowIndex = 0;
  for (let distanceM = startM; distanceM <= endM + 1e-6; distanceM += stepM) {
    const point = pointAt(distanceM);
    const rightX = -point.tangentZ;
    const rightZ = point.tangentX;
    positions.push(point.x + rightX * fromM, heightM, point.z + rightZ * fromM, point.x + rightX * toM, heightM, point.z + rightZ * toM);
    uvs.push(0, distanceM, 1, distanceM);
    if (stripRowIndex > 0) {
      const vertexIndex = stripRowIndex * 2;
      // Wound so the face looks up whichever side of the line the strip is on.
      if (toM > fromM) indexes.push(vertexIndex - 2, vertexIndex - 1, vertexIndex, vertexIndex - 1, vertexIndex + 1, vertexIndex);
      else indexes.push(vertexIndex - 2, vertexIndex, vertexIndex - 1, vertexIndex - 1, vertexIndex, vertexIndex + 1);
    }
    stripRowIndex += 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indexes);
  geometry.computeVertexNormals();
  return geometry;
}

/** The whole circuit, added to scene: { lights, update(deltaSec, clockSec), bounds }. lights.show(litCount) sets the start lights. */
export function buildCircuit({ scene, lighting }) {
  const halfRoadM = TRACK.widthM / 2;
  const { minimumX, maximumX, minimumZ, maximumZ } = LINE_BOUNDS;
  const middle = { x: (minimumX + maximumX) / 2, z: (minimumZ + maximumZ) / 2 };
  // The island: an oval round the circuit, grown until every bit of the road is well inside it.
  let radiusX = (maximumX - minimumX) / 2 + 40;
  let radiusZ = (maximumZ - minimumZ) / 2 + 40;
  const isInside = (share) => LINE.points.every((point) => ((point.x - middle.x) / radiusX) ** 2 + ((point.z - middle.z) / radiusZ) ** 2 < share);
  while (!isInside(0.72)) {
    radiusX *= 1.04;
    radiusZ *= 1.04;
  }

  // The ground: grass on the island, sand round it, the sea beyond.
  const grassTexture = picture(256, (canvasContext, sizePx) => speckle(canvasContext, sizePx, "#5f9a3a", ["#4c8530", "#76b04a", "#6aa341", "#3f7428"], 2600, 3), [140, 140]);
  const grass = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: grassTexture, roughness: 0.95 }));
  grass.rotation.x = -Math.PI / 2;
  grass.scale.set(radiusX, radiusZ, 1);
  grass.position.set(middle.x, 0, middle.z);
  const sandTexture = picture(256, (canvasContext, sizePx) => speckle(canvasContext, sizePx, "#e9d6a7", ["#d8c08a", "#f4e6c0", "#cfb47c"], 3000, 2), [90, 90]);
  const sand = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: sandTexture, roughness: 1 }));
  sand.rotation.x = -Math.PI / 2;
  sand.scale.set(radiusX + 26, radiusZ + 26, 1);
  sand.position.set(middle.x, -0.3, middle.z);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 1, 1), lighting.surfaces.water({ color: "#2fb3c6", deepColor: "#0d4f7a", waveStrengthPct: 70, waveSizeM: 8, clarityPct: 70 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(middle.x, -0.7, middle.z);
  scene.add(grass, sand, sea);
  lighting.giveShadows(grass, { isCasting: false, isReceiving: true });
  lighting.giveShadows(sand, { isCasting: false, isReceiving: true });

  // The road: tarmac with its white edge lines, over a strip of darker run-off.
  const roadTexture = picture(256, (canvasContext, sizePx) => {
    speckle(canvasContext, sizePx, "#4a4c52", ["#3d3f44", "#5a5c62", "#35373b", "#66686e"], 5000, 2);
    canvasContext.fillStyle = "#f2f2ee";
    canvasContext.fillRect(sizePx * 0.025, 0, sizePx * 0.02, sizePx);
    canvasContext.fillRect(sizePx * 0.955, 0, sizePx * 0.02, sizePx);
  });
  roadTexture.repeat.set(1, 1 / 10);
  const road = new THREE.Mesh(stripAlong(-halfRoadM, halfRoadM, 0.03), new THREE.MeshStandardMaterial({ map: roadTexture, roughness: 0.88 }));
  const runOff = new THREE.Mesh(stripAlong(-TRACK.barrierFromMiddleM - 0.4, TRACK.barrierFromMiddleM + 0.4, 0.012), new THREE.MeshStandardMaterial({ color: "#6c9a4a", roughness: 1 }));
  runOff.material.map = grassTexture.clone();
  runOff.material.map.repeat.set(4, 1 / 4);
  runOff.material.map.needsUpdate = true;
  scene.add(runOff, road);
  lighting.giveShadows(road, { isCasting: false, isReceiving: true });
  lighting.giveShadows(runOff, { isCasting: false, isReceiving: true });

  // Jump ramps on the straights: yellow/navy chevron deck matching world.js RAMPS.
  const rampTexture = picture(128, (canvasContext, sizePx) => {
    canvasContext.fillStyle = "#162952";
    canvasContext.fillRect(0, 0, sizePx, sizePx);
    canvasContext.fillStyle = "#ffcf3a";
    for (let band = 0; band < 4; band += 1) {
      const y = (band / 4) * sizePx;
      canvasContext.beginPath();
      canvasContext.moveTo(0, y + sizePx * 0.14);
      canvasContext.lineTo(sizePx / 2, y);
      canvasContext.lineTo(sizePx, y + sizePx * 0.14);
      canvasContext.lineTo(sizePx, y + sizePx * 0.22);
      canvasContext.lineTo(sizePx / 2, y + sizePx * 0.08);
      canvasContext.lineTo(0, y + sizePx * 0.22);
      canvasContext.closePath();
      canvasContext.fill();
    }
  });
  const rampDeckMaterial = new THREE.MeshStandardMaterial({ map: rampTexture, roughness: 0.55 });
  const rampSideMaterial = new THREE.MeshStandardMaterial({ color: "#e23a2f", roughness: 0.65 });
  for (const ramp of RAMPS) {
    const start = pointAt(ramp.distanceM);
    const end = pointAt(ramp.distanceM + ramp.lengthM);
    const sRightX = -start.tangentZ;
    const sRightZ = start.tangentX;
    const eRightX = -end.tangentZ;
    const eRightZ = end.tangentX;
    const halfW = ramp.widthM / 2;
    const baseY = 0.035;
    const topY = baseY + ramp.heightM;
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute("position", new THREE.Float32BufferAttribute([
      start.x - sRightX * halfW, baseY, start.z - sRightZ * halfW,
      start.x + sRightX * halfW, baseY, start.z + sRightZ * halfW,
      end.x - eRightX * halfW, topY, end.z - eRightZ * halfW,
      end.x + eRightX * halfW, topY, end.z + eRightZ * halfW,
    ], 3));
    deckGeo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 2, 1, 2], 2));
    deckGeo.setIndex([0, 1, 2, 1, 3, 2]);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, rampDeckMaterial);
    const bodyGeo = new THREE.BufferGeometry();
    bodyGeo.setAttribute("position", new THREE.Float32BufferAttribute([
      start.x - sRightX * halfW, baseY, start.z - sRightZ * halfW,
      start.x + sRightX * halfW, baseY, start.z + sRightZ * halfW,
      end.x - eRightX * halfW, topY, end.z - eRightZ * halfW,
      end.x + eRightX * halfW, topY, end.z + eRightZ * halfW,
      end.x - eRightX * halfW, baseY, end.z - eRightZ * halfW,
      end.x + eRightX * halfW, baseY, end.z + eRightZ * halfW,
    ], 3));
    bodyGeo.setIndex([2, 3, 4, 3, 5, 4, 0, 2, 4, 1, 5, 3]);
    bodyGeo.computeVertexNormals();
    const bodyMesh = new THREE.Mesh(bodyGeo, rampSideMaterial);
    scene.add(deckMesh, bodyMesh);
    lighting.giveShadows(deckMesh);
    lighting.giveShadows(bodyMesh);
  }

  // Kerbs, red and white, both sides of every corner.
  const kerbTexture = picture(64, (canvasContext, sizePx) => {
    canvasContext.fillStyle = "#e23a2f";
    canvasContext.fillRect(0, 0, sizePx, sizePx / 2);
    canvasContext.fillStyle = "#f6f4ee";
    canvasContext.fillRect(0, sizePx / 2, sizePx, sizePx / 2);
  });
  kerbTexture.repeat.set(1, 1 / (KERB_BLOCK_M * 2));
  const kerbMaterial = new THREE.MeshStandardMaterial({ map: kerbTexture, roughness: 0.6 });
  let kerbStartM = null;
  const kerbRuns = [];
  for (let distanceM = 0; distanceM <= LINE.lengthM; distanceM += 1) {
    const isCorner = Math.abs(bendAt(distanceM)) > KERB_FROM_RAD_PER_M && distanceM < LINE.lengthM;
    if (isCorner && kerbStartM === null) kerbStartM = distanceM - 6;
    if (!isCorner && kerbStartM !== null) {
      kerbRuns.push([kerbStartM, distanceM + 6]);
      kerbStartM = null;
    }
  }
  for (const [startM, endM] of kerbRuns) {
    for (const sideNumber of [-1, 1]) {
      const kerb = new THREE.Mesh(stripAlong(sideNumber * halfRoadM, sideNumber * (halfRoadM + TRACK.kerbWidthM), 0.05, { startM, endM, stepM: 0.5 }), kerbMaterial);
      lighting.giveShadows(kerb, { isCasting: false, isReceiving: true });
      scene.add(kerb);
    }
  }

  // The barrier both sides: blocks in turn red and white, with a blue board every so often.
  const blockGeometry = new THREE.BoxGeometry(0.5, BARRIER_HEIGHT_M, BARRIER_BLOCK_M - 0.06);
  const blockCount = Math.floor(LINE.lengthM / BARRIER_BLOCK_M) * 2;
  const barrier = new THREE.InstancedMesh(blockGeometry, new THREE.MeshStandardMaterial({ roughness: 0.55 }), blockCount);
  const placing = new THREE.Object3D();
  const colors = [new THREE.Color("#e23a2f"), new THREE.Color("#f4f3ee"), new THREE.Color("#2554c7")];
  let blockIndex = 0;
  for (let distanceM = BARRIER_BLOCK_M / 2; distanceM < LINE.lengthM; distanceM += BARRIER_BLOCK_M) {
    const point = pointAt(distanceM);
    for (const sideNumber of [-1, 1]) {
      if (blockIndex >= blockCount) break;
      const fromM = TRACK.barrierFromMiddleM + 0.25;
      placing.position.set(point.x - point.tangentZ * sideNumber * fromM, BARRIER_HEIGHT_M / 2, point.z + point.tangentX * sideNumber * fromM);
      placing.rotation.set(0, Math.atan2(point.tangentX, point.tangentZ), 0);
      placing.updateMatrix();
      barrier.setMatrixAt(blockIndex, placing.matrix);
      const blockStepIndex = Math.round(distanceM / BARRIER_BLOCK_M);
      barrier.setColorAt(blockIndex, blockStepIndex % 9 === 4 ? colors[2] : colors[blockStepIndex % 2]);
      blockIndex += 1;
    }
  }
  barrier.count = blockIndex;
  scene.add(barrier);
  lighting.giveShadows(barrier);

  // The start line: a chequered band across the road, and the grid's boxes behind it.
  const chequer = picture(128, (canvasContext, sizePx) => {
    const cellPx = sizePx / 8;
    for (let rowIndex = 0; rowIndex < 8; rowIndex += 1) for (let columnIndex = 0; columnIndex < 8; columnIndex += 1) {
      canvasContext.fillStyle = (rowIndex + columnIndex) % 2 ? "#111" : "#f4f4f0";
      canvasContext.fillRect(columnIndex * cellPx, rowIndex * cellPx, cellPx, cellPx);
    }
  });
  chequer.repeat.set(1, 1);
  const startPoint = pointAt(0);
  const startHeadingRad = Math.atan2(startPoint.tangentX, startPoint.tangentZ);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(TRACK.widthM, 1.6), new THREE.MeshStandardMaterial({ map: chequer, roughness: 0.7 }));
  chequer.repeat.set(TRACK.widthM / 1.6, 1);
  // Laid flat, then turned to the road: its width across it.
  line.rotation.set(-Math.PI / 2, startHeadingRad, 0, "YXZ");
  line.position.set(startPoint.x, 0.04, startPoint.z);
  scene.add(line);
  const gridMaterial = new THREE.MeshBasicMaterial({ color: "#f4f4f0" });
  for (let slotIndex = 0; slotIndex < RACE.kartCount; slotIndex += 1) {
    const slot = gridSlot(slotIndex);
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.18), gridMaterial);
    mark.rotation.set(-Math.PI / 2, slot.headingRad, 0, "YXZ");
    const aheadX = Math.sin(slot.headingRad);
    const aheadZ = Math.cos(slot.headingRad);
    mark.position.set(slot.x + aheadX * 1.3, 0.04, slot.z + aheadZ * 1.3);
    scene.add(mark);
  }

  // The gantry over the line: two legs, a beam with the race's name, and the three lights hanging under it.
  const gantry = new THREE.Group();
  gantry.position.set(startPoint.x, 0, startPoint.z);
  gantry.rotation.y = startHeadingRad;
  const steel = new THREE.MeshStandardMaterial({ color: "#e9ecf1", roughness: 0.35, metalness: 0.7 });
  const legSpanM = TRACK.barrierFromMiddleM + 1.2;
  for (const sideNumber of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.6, 0.5), steel);
    leg.position.set(sideNumber * legSpanM, 3.3, 0);
    gantry.add(leg);
  }
  const bannerPicture = picture(1024, (canvasContext, sizePx) => {
    canvasContext.fillStyle = "#0d1a3a";
    canvasContext.fillRect(0, 0, sizePx, sizePx);
    canvasContext.fillStyle = "#ffcf3a";
    canvasContext.fillRect(0, sizePx * 0.86, sizePx, sizePx * 0.14);
    canvasContext.fillStyle = "#ffffff";
    canvasContext.font = `italic 900 ${sizePx * 0.4}px system-ui, sans-serif`;
    canvasContext.textAlign = "center";
    canvasContext.textBaseline = "middle";
    canvasContext.fillText("Zaisma Grand Prix", sizePx / 2, sizePx * 0.46, sizePx * 0.94);
  });
  bannerPicture.wrapS = THREE.ClampToEdgeWrapping;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(legSpanM * 2 + 0.6, 1.3, 0.5), [steel, steel, steel, steel, new THREE.MeshStandardMaterial({ map: bannerPicture, roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: bannerPicture, roughness: 0.6 })]);
  beam.position.set(0, 6.4, 0);
  gantry.add(beam);
  const lampOff = new THREE.MeshStandardMaterial({ color: "#1d1416", roughness: 0.3 });
  // Plain colour past the picture's tone curve: a lit lamp reads red or green, never burnt white.
  const lampRed = new THREE.MeshBasicMaterial({ color: "#ff2a1f", toneMapped: false });
  const lampGreen = new THREE.MeshBasicMaterial({ color: "#3dff6a", toneMapped: false });
  const lampHousing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 0.42), new THREE.MeshStandardMaterial({ color: "#121318", roughness: 0.5 }));
  lampHousing.position.set(0, 5.15, 0);
  gantry.add(lampHousing);
  const lamps = [-1, 0, 1].map((placeNumber) => {
    const facing = [];
    for (const sideNumber of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.36, 20), lampOff);
      lamp.position.set(placeNumber * 1.05, 5.15, sideNumber * 0.22);
      lamp.rotation.y = sideNumber > 0 ? 0 : Math.PI;
      gantry.add(lamp);
      facing.push(lamp);
    }
    return facing;
  });
  scene.add(gantry);
  lighting.giveShadows(gantry);

  // The grandstand down the main straight, outside it: steps of seats filled with a crowd in every colour, a roof over.
  const stand = new THREE.Group();
  const standPoint = pointAt(-40);
  const standSideNumber = -1;
  const standFromM = TRACK.barrierFromMiddleM + 6;
  stand.position.set(standPoint.x - standPoint.tangentZ * standSideNumber * standFromM, 0, standPoint.z + standPoint.tangentX * standSideNumber * standFromM);
  stand.rotation.y = Math.atan2(standPoint.tangentX, standPoint.tangentZ);
  const standLengthM = 70;
  const rowCount = 9;
  const concrete = new THREE.MeshStandardMaterial({ color: "#d9d6cf", roughness: 0.9 });
  const fans = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.36, 3, 8), new THREE.MeshStandardMaterial({ roughness: 0.8 }), rowCount * Math.floor(standLengthM / 0.75));
  const fanColors = ["#ff4f7a", "#2f7bff", "#ffcf3a", "#f4f4f0", "#1fc28a", "#e8352e", "#9b5cff", "#ff8a2a", "#2a2b30"].map((color) => new THREE.Color(color));
  let fanIndex = 0;
  const fanBase = [];
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    // The stand's own x runs away from the road (its left, as the stand is turned to the road).
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.1, (1 + rowIndex) * 0.5, standLengthM), concrete);
    step.position.set(1 + rowIndex * 1.1, ((1 + rowIndex) * 0.5) / 2, 0);
    stand.add(step);
    for (let seatM = -standLengthM / 2 + 0.5; seatM < standLengthM / 2 - 0.3; seatM += 0.75) {
      if (fanIndex >= fans.count || Math.random() < 0.12) continue;
      placing.position.set(step.position.x, (1 + rowIndex) * 0.5 + 0.38, seatM);
      placing.rotation.set(0, 0, 0);
      placing.updateMatrix();
      fans.setMatrixAt(fanIndex, placing.matrix);
      fans.setColorAt(fanIndex, fanColors[Math.floor(Math.random() * fanColors.length)]);
      fanBase.push({ index: fanIndex, x: placing.position.x, y: placing.position.y, z: seatM, phase: Math.random() * 6.28 });
      fanIndex += 1;
    }
  }
  fans.count = fanIndex;
  stand.add(fans);
  const roofX = (1 + (rowCount - 1) * 1.1) / 2 + 0.6;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(rowCount * 1.1 + 3, 0.25, standLengthM + 2), new THREE.MeshStandardMaterial({ color: "#2554c7", roughness: 0.5 }));
  roof.position.set(roofX, rowCount * 0.5 + 3.6, 0);
  roof.rotation.z = 0.08;
  stand.add(roof);
  for (const endM of [-standLengthM / 2, 0, standLengthM / 2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, rowCount * 0.5 + 3.6, 8), steel);
    post.position.set(1 + (rowCount - 1) * 1.1 + 0.6, (rowCount * 0.5 + 3.6) / 2, endM);
    stand.add(post);
  }
  scene.add(stand);
  lighting.giveShadows(stand);

  // Palms: a leaning trunk and a crown of drooping fronds, scattered wherever the ground is clear.
  const palms = new THREE.Group();
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: "#8a6a48", roughness: 0.95 });
  const frondMaterial = lighting.surfaces.foliage({ color: "#3f9a3a", heightM: 9, swayPct: 60 });
  frondMaterial.side = THREE.DoubleSide;
  const frondGeometry = (() => {
    const geometry = new THREE.PlaneGeometry(0.9, 3.6, 1, 8);
    const positions = geometry.attributes.position;
    for (let index = 0; index < positions.count; index += 1) {
      const alongM = positions.getY(index) + 1.8;
      const shareNumber = alongM / 3.6;
      const narrowShareNumber = Math.sin(Math.PI * Math.min(1, shareNumber * 1.1)) * 0.9 + 0.1;
      positions.setX(index, positions.getX(index) * narrowShareNumber);
      positions.setY(index, alongM * 0.9);
      positions.setZ(index, -shareNumber * shareNumber * 1.8);
    }
    geometry.computeVertexNormals();
    return geometry;
  })();
  const palmSpots = [];
  let tryCount = 0;
  while (palmSpots.length < 70 && tryCount < 4000) {
    tryCount += 1;
    const angleRad = Math.random() * Math.PI * 2;
    const reachShareNumber = Math.sqrt(Math.random()) * 0.98;
    const x = middle.x + Math.cos(angleRad) * radiusX * reachShareNumber;
    const z = middle.z + Math.sin(angleRad) * radiusZ * reachShareNumber;
    if (distanceToLine(x, z) < CLEAR_OF_LINE_M) continue;
    if (palmSpots.some((spot) => Math.hypot(spot.x - x, spot.z - z) < 7)) continue;
    // Not on the grandstand.
    const fromStand = stand.worldToLocal(new THREE.Vector3(x, 0, z));
    if (Math.abs(fromStand.z) < standLengthM / 2 + 4 && Math.abs(fromStand.x) < 16) continue;
    palmSpots.push({ x, z });
  }
  for (const spot of palmSpots) {
    const palm = new THREE.Group();
    const heightM = 6 + Math.random() * 4;
    const leanRad = 0.08 + Math.random() * 0.18;
    const trunkGeometry = new THREE.CylinderGeometry(0.17, 0.27, heightM, 8, 8);
    const positions = trunkGeometry.attributes.position;
    for (let index = 0; index < positions.count; index += 1) {
      const shareNumber = (positions.getY(index) + heightM / 2) / heightM;
      positions.setX(index, positions.getX(index) + shareNumber * shareNumber * heightM * leanRad);
      // Rings round the trunk.
      const ringScaleNumber = 1 + 0.06 * Math.sin(shareNumber * heightM * 6);
      positions.setZ(index, positions.getZ(index) * ringScaleNumber);
    }
    trunkGeometry.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.position.y = heightM / 2;
    palm.add(trunk);
    const crown = new THREE.Group();
    crown.position.set(heightM * leanRad, heightM, 0);
    const frondCount = 7 + Math.floor(Math.random() * 3);
    for (let frondIndex = 0; frondIndex < frondCount; frondIndex += 1) {
      const frond = new THREE.Mesh(frondGeometry, frondMaterial);
      frond.rotation.set(0, (frondIndex / frondCount) * Math.PI * 2 + Math.random() * 0.4, 0, "YXZ");
      frond.rotation.x = -1.05 + Math.random() * 0.3;
      crown.add(frond);
    }
    const nuts = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshStandardMaterial({ color: "#5a4022", roughness: 0.8 }));
    nuts.position.y = -0.2;
    crown.add(nuts);
    palm.add(crown);
    palm.position.set(spot.x, 0, spot.z);
    palm.rotation.y = Math.random() * Math.PI * 2;
    palms.add(palm);
  }
  scene.add(palms);
  lighting.giveShadows(palms);

  // A lighthouse on the point nearest the sea, striped red and white, and boats out on the water.
  const lighthouse = new THREE.Group();
  const towerPicture = picture(64, (canvasContext, sizePx) => {
    for (let bandIndex = 0; bandIndex < 4; bandIndex += 1) {
      canvasContext.fillStyle = bandIndex % 2 ? "#f4f3ee" : "#d8322a";
      canvasContext.fillRect(0, (bandIndex * sizePx) / 4, sizePx, sizePx / 4);
    }
  });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 16, 20), new THREE.MeshStandardMaterial({ map: towerPicture, roughness: 0.6 }));
  tower.position.y = 8;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2, 16), lighting.surfaces.glass({ color: "#fff4c8", tintPct: 30 }));
  lantern.position.y = 17;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.6, 16), new THREE.MeshStandardMaterial({ color: "#d8322a", roughness: 0.5 }));
  cap.position.y = 18.8;
  lighthouse.add(tower, lantern, cap);
  lighthouse.position.set(middle.x + radiusX * 0.9, 0, middle.z - radiusZ * 0.35);
  scene.add(lighthouse);
  lighting.giveShadows(lighthouse);
  const boats = [];
  for (let boatIndex = 0; boatIndex < 6; boatIndex += 1) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new RoundedHull(), new THREE.MeshStandardMaterial({ color: boatIndex % 2 ? "#f4f3ee" : "#2554c7", roughness: 0.5 }));
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(0, 7);
    sailShape.lineTo(3.2, 0.4);
    sailShape.closePath();
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), new THREE.MeshStandardMaterial({ color: "#fbf8ee", roughness: 0.8, side: THREE.DoubleSide }));
    sail.position.set(0, 1, -0.4);
    sail.rotation.y = Math.PI / 2;
    boat.add(hull, sail);
    const angleRad = (boatIndex / 6) * Math.PI * 2 + 0.4;
    boat.position.set(middle.x + Math.cos(angleRad) * (radiusX + 70 + boatIndex * 22), -0.2, middle.z + Math.sin(angleRad) * (radiusZ + 70 + boatIndex * 15));
    boat.rotation.y = angleRad + Math.PI / 2;
    boats.push({ boat, phase: boatIndex * 1.7 });
    scene.add(boat);
  }

  return {
    bounds: { middle, radiusX, radiusZ },
    /** The start lights: 0 none, 1 to 3 red, 4 green (go), lit on both faces. */
    lights: {
      show(litCount) {
        lamps.forEach((faces, lampIndex) => {
          const material = litCount >= 4 ? lampGreen : lampIndex < litCount ? lampRed : lampOff;
          for (const face of faces) face.material = material;
        });
      },
    },
    update(deltaSec, clockSec, crowdPct = 30) {
      // The crowd bobs, more as the race heats up.
      const bobM = 0.04 + (crowdPct / 100) * 0.22;
      for (const fan of fanBase) {
        const liftM = Math.max(0, Math.sin(clockSec * (3 + (fan.phase % 1.5)) + fan.phase)) * bobM;
        placing.position.set(fan.x, fan.y + liftM, fan.z);
        placing.rotation.set(0, 0, 0);
        placing.updateMatrix();
        fans.setMatrixAt(fan.index, placing.matrix);
      }
      fans.instanceMatrix.needsUpdate = true;
      for (const { boat, phase } of boats) {
        boat.position.y = -0.2 + Math.sin(clockSec * 0.9 + phase) * 0.12;
        boat.rotation.z = Math.sin(clockSec * 0.7 + phase) * 0.05;
      }
    },
  };
}

/** A small boat's hull: a long box pinched to a bow. */
function RoundedHull() {
  const shape = new THREE.Shape();
  shape.moveTo(-1.1, -2.4);
  shape.lineTo(1.1, -2.4);
  shape.lineTo(1.2, 1.2);
  shape.quadraticCurveTo(0.9, 2.6, 0, 3.2);
  shape.quadraticCurveTo(-0.9, 2.6, -1.2, 1.2);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
