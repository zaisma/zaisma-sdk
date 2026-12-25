// The look, part three: the stadium round the court, home of the Zaisma Open, on a sunny day in the city. Stands on all four sides with a
// crowd in summer clothes (hair, caps, sun hats, sunglasses), white shade roofs over the long sides, flags along their
// edges, a big screen over each end showing the score, line judges and ball kids, a park of trees outside, and the
// city's towers beyond. The crowd cheers with their arms up, and goes round in a wave through a long rally.
//
// Coordinates are the court's (court.js): the net across x at z 0, the near baseline at z +11.885.
import * as THREE from "three";
import { COURT } from "../court.js";

/** How far the hard court runs past the lines, metres: behind the baselines and beside the doubles lines. */
export const RUN_BACK_M = 6.4;
export const RUN_SIDE_M = 3.7;
/**
 * The stadium: the wall round the court, tall and plain dark green as a real show court's, so a ball is seen against it
 * rather than the crowd, with the boards along its foot; and the stands' rows, starting above it.
 */
const WALL_HEIGHT_M = 3.4;
const BOARD_HEIGHT_M = 1.1;
const STAND_ROW_COUNT = 9;
const STAND_ROW_DEPTH_M = 0.85;
const STAND_ROW_RISE_M = 0.5;
/** The back wall's distance from the net, metres, and how tall a seated person in the stands is. */
export const BACK_WALL_M = COURT.halfLengthM + RUN_BACK_M + 0.4;
export const SIDE_WALL_M = COURT.doublesHalfWidthM + RUN_SIDE_M + 0.4;
const SEATED_HEIGHT_M = 1.05;
/** Where the stands end, from their wall, metres, and how high their top row is. */
const STANDS_DEPTH_M = 0.6 + STAND_ROW_COUNT * STAND_ROW_DEPTH_M;
const TOP_ROW_HEIGHT_M = WALL_HEIGHT_M + (STAND_ROW_COUNT - 1) * STAND_ROW_RISE_M;
/** A seat's width, metres; this share of seats are empty; an aisle every this many seats. */
const SEAT_WIDTH_M = 0.55;
const EMPTY_SEAT_SHARE_NUMBER = 0.12;
const AISLE_EVERY_SEAT_COUNT = 14;
/** The shade roofs over the long sides: how high their front edge is and how far over the stands they reach, metres. */
const ROOF_FRONT_HEIGHT_M = 10.2;
const ROOF_REACH_M = 7.4;
/** The big screens over each end: their size and how high their middle is, metres. */
const SCREEN_WIDTH_M = 11;
const SCREEN_HEIGHT_M = 5.6;
const SCREEN_MIDDLE_HEIGHT_M = TOP_ROW_HEIGHT_M + 5.4;
/** The crowd's wave: how fast it goes round, radians a second, and how wide a slice stands at once. */
const WAVE_RAD_PER_SEC = 1.7;
const WAVE_WIDTH_RAD = 0.32;

/** How high the crowd's heads are at this distance from the net behind the court, metres: 0 inside the wall. */
export function crowdTopAt(distanceM) {
  const outM = distanceM - BACK_WALL_M;
  if (outM < 0) return 0;
  if (outM < 0.6 - STAND_ROW_DEPTH_M / 2) return WALL_HEIGHT_M;
  const rowIndex = Math.min(STAND_ROW_COUNT - 1, Math.floor((outM - 0.6 + STAND_ROW_DEPTH_M / 2) / STAND_ROW_DEPTH_M));
  return WALL_HEIGHT_M + rowIndex * STAND_ROW_RISE_M + 0.12 + SEATED_HEIGHT_M;
}

let seedNumber = 41;
const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);
const pick = (list) => list[Math.floor(random() * list.length)];

/** Several shapes made one, so they're drawn at once: each already placed where it goes. */
function mergeShapes(shapes) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vertexOffsetCount = 0;
  for (const shape of shapes) {
    const indexed = shape.index ? shape : shape.setIndex([...Array(shape.attributes.position.count).keys()]);
    positions.push(...indexed.attributes.position.array);
    normals.push(...indexed.attributes.normal.array);
    if (indexed.attributes.uv) uvs.push(...indexed.attributes.uv.array);
    else uvs.push(...new Array(indexed.attributes.position.count * 2).fill(0));
    for (const index of indexed.index.array) indices.push(index + vertexOffsetCount);
    vertexOffsetCount += indexed.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  merged.setIndex(indices);
  return merged;
}

/** A shape moved: turned turnRad round the up axis, then to x, y, z. */
function placed(shape, x, y, z, turnRad = 0) {
  return shape.rotateY(turnRad).translate(x, y, z);
}

/** A picture drawn once on a canvas: draw(context, widthPx, heightPx). */
function picture(widthPx, heightPx, draw, { repeat = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  draw(canvasContext, widthPx, heightPx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  return texture;
}

/** The boards round the court: deep green, a stripe of optic yellow, and the game's name along them. */
function wallPicture() {
  return picture(512, 64, (canvasContext, widthPx, heightPx) => {
    canvasContext.fillStyle = "#11402f";
    canvasContext.fillRect(0, 0, widthPx, heightPx);
    canvasContext.fillStyle = "#d9f23a";
    canvasContext.fillRect(0, heightPx - 7, widthPx, 3);
    canvasContext.fillStyle = "rgba(255, 255, 255, 0.92)";
    canvasContext.font = "italic 900 30px ui-rounded, 'SF Pro Rounded', Nunito, system-ui, sans-serif";
    canvasContext.textBaseline = "middle";
    canvasContext.fillText("Zaisma Open", 22, heightPx / 2 - 2);
    canvasContext.fillText("Zaisma Open", 278, heightPx / 2 - 2);
    canvasContext.fillStyle = "#d9f23a";
    for (const xPx of [236, 492]) {
      canvasContext.beginPath();
      canvasContext.arc(xPx, heightPx / 2 - 2, 9, 0, Math.PI * 2);
      canvasContext.fill();
    }
  }, { repeat: true });
}

/** A tower's face: floors of windows, some catching the sky and some dark, on its own colour. */
function windowsPicture({ wallColor, glassColors }) {
  return picture(64, 128, (canvasContext, widthPx, heightPx) => {
    canvasContext.fillStyle = wallColor;
    canvasContext.fillRect(0, 0, widthPx, heightPx);
    for (let rowIndex = 0; rowIndex < 8; rowIndex += 1) {
      for (let columnIndex = 0; columnIndex < 4; columnIndex += 1) {
        canvasContext.fillStyle = pick(glassColors);
        canvasContext.fillRect(columnIndex * 16 + 2, rowIndex * 16 + 3, 12, 11);
      }
    }
  }, { repeat: true });
}

/** A tower's windows repeat every this many metres across and up: four windows, eight floors. */
const WINDOW_TILE_WIDTH_M = 7;
const WINDOW_TILE_HEIGHT_M = 26;

/** A box for a tower, its windows the right size whatever its size. */
function towerShape(widthM, heightM, depthM) {
  const shape = new THREE.BoxGeometry(widthM, heightM, depthM);
  const uv = shape.attributes.uv;
  const normal = shape.attributes.normal;
  for (let index = 0; index < uv.count; index += 1) {
    const isTop = Math.abs(normal.getY(index)) > 0.5;
    const acrossM = Math.abs(normal.getX(index)) > 0.5 ? depthM : widthM;
    if (isTop) uv.setXY(index, 0.1, 0.1);
    else uv.setXY(index, uv.getX(index) * (acrossM / WINDOW_TILE_WIDTH_M), uv.getY(index) * (heightM / WINDOW_TILE_HEIGHT_M));
  }
  shape.translate(0, heightM / 2, 0);
  return shape;
}

/** The city round the park: towers of glass and stone, taller the further off, most of them beyond the far end. */
function buildSkyline(scene) {
  const kinds = [
    { wallColor: "#9fb6cc", glassColors: ["#cfe4f5", "#a9c8e6", "#6f93b8", "#e8f2fa"], roughness: 0.25, metalness: 0.35 },
    { wallColor: "#d9cbb6", glassColors: ["#2c3a4a", "#3e536b", "#8fb0cc", "#24303d"], roughness: 0.6, metalness: 0.05 },
    { wallColor: "#eef0f2", glassColors: ["#5d7a96", "#88a8c6", "#c6dbee", "#3a4f66"], roughness: 0.4, metalness: 0.15 },
  ];
  const shapesByKind = kinds.map(() => []);
  const taken = [];
  for (let index = 0; index < 64; index += 1) {
    // Round the stadium on an oval, mostly beyond the far end where the near camera looks.
    const angleRad = random() < 0.65 ? Math.PI + (random() - 0.5) * 2.2 : random() * Math.PI * 2;
    const reachShareNumber = 0.7 + random() * 0.6;
    const x = Math.sin(angleRad) * 70 * reachShareNumber;
    const z = Math.cos(angleRad) * 95 * reachShareNumber;
    if (Math.abs(x) < 50 && Math.abs(z) < 62) continue;
    const widthM = 10 + random() * 14;
    const depthM = 10 + random() * 12;
    if (taken.some((other) => Math.abs(other.x - x) < (other.widthM + widthM) / 2 && Math.abs(other.z - z) < (other.depthM + depthM) / 2)) continue;
    taken.push({ x, z, widthM, depthM });
    const heightM = 22 + random() * 40 + Math.max(0, Math.hypot(x, z) - 70) * 0.6;
    const kindIndex = Math.floor(random() * kinds.length);
    shapesByKind[kindIndex].push(placed(towerShape(widthM, heightM, depthM), x, 0, z, Math.round(random() * 3) * 0.05));
    // Some towers step back near the top.
    if (random() < 0.4) shapesByKind[kindIndex].push(placed(towerShape(widthM * 0.6, heightM * 0.25, depthM * 0.6), x, heightM, z));
  }
  kinds.forEach((kind, kindIndex) => {
    if (!shapesByKind[kindIndex].length) return;
    const material = new THREE.MeshStandardMaterial({ map: windowsPicture(kind), roughness: kind.roughness, metalness: kind.metalness });
    scene.add(new THREE.Mesh(mergeShapes(shapesByKind[kindIndex]), material));
  });
}

/** The park round the stadium: rounded trees, their leaves moving in the wind, on grass with a pale path round. */
function buildPark(scene, lighting) {
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: "#5d9446", roughness: 0.95 }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.02;
  grass.receiveShadow = true;
  scene.add(grass);
  const outerHalfWidthM = SIDE_WALL_M + STANDS_DEPTH_M + 1;
  const outerHalfLengthM = BACK_WALL_M + STANDS_DEPTH_M + 1;
  const path = new THREE.Mesh(new THREE.PlaneGeometry(outerHalfWidthM * 2 + 12, outerHalfLengthM * 2 + 12), new THREE.MeshStandardMaterial({ color: "#d8d2c4", roughness: 0.9 }));
  path.rotation.x = -Math.PI / 2;
  path.position.y = -0.012;
  path.receiveShadow = true;
  scene.add(path);
  const canopies = [];
  const trunks = [];
  for (let index = 0; index < 220 && canopies.length < 90 * 3; index += 1) {
    const x = (random() * 2 - 1) * 50;
    const z = (random() * 2 - 1) * 64;
    if (Math.abs(x) < outerHalfWidthM + 7 && Math.abs(z) < outerHalfLengthM + 7) continue;
    const heightM = 4 + random() * 3;
    trunks.push(placed(new THREE.CylinderGeometry(0.18, 0.26, heightM, 6), x, heightM / 2, z));
    for (let blobIndex = 0; blobIndex < 3; blobIndex += 1) {
      const radiusM = 1.6 + random() * 1.2;
      canopies.push(placed(new THREE.IcosahedronGeometry(radiusM, 1), x + (random() - 0.5) * 1.6, heightM + 0.6 + random() * 1.4, z + (random() - 0.5) * 1.6));
    }
  }
  const leaves = lighting ? lighting.surfaces.foliage({ color: "#3f7d34", heightM: 8, swayPct: 35 }) : new THREE.MeshStandardMaterial({ color: "#3f7d34", roughness: 0.85 });
  const canopy = new THREE.Mesh(mergeShapes(canopies), leaves);
  canopy.castShadow = true;
  const trunk = new THREE.Mesh(mergeShapes(trunks), new THREE.MeshStandardMaterial({ color: "#6b4a32", roughness: 0.9 }));
  trunk.castShadow = true;
  scene.add(canopy, trunk);
}

/** The stands round the court: concrete steps with blue seats, a white back wall, and the long sides' shade roofs. */
function buildStands(scene) {
  const stands = new THREE.Group();
  const stepMaterial = new THREE.MeshStandardMaterial({ color: "#c4c8cf", roughness: 0.85 });
  const seatMaterials = [new THREE.MeshStandardMaterial({ color: "#1f5fc4", roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: "#2a74dc", roughness: 0.5 })];
  const wallTexture = wallPicture();
  const backMaterial = new THREE.MeshStandardMaterial({ color: "#f1f2f4", roughness: 0.7 });
  const bandMaterial = new THREE.MeshStandardMaterial({ color: "#11402f", roughness: 0.6 });
  const wallMaterial = new THREE.MeshStandardMaterial({ color: "#0d3527", roughness: 0.85 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: "#f7f8fa", roughness: 0.55, side: THREE.DoubleSide });
  const steelMaterial = new THREE.MeshStandardMaterial({ color: "#d3d7de", roughness: 0.35, metalness: 0.6 });
  const sides = [
    { alongM: BACK_WALL_M * 2 + 4, place: (along, out) => [SIDE_WALL_M + out, along], turn: -Math.PI / 2, isLong: true },
    { alongM: BACK_WALL_M * 2 + 4, place: (along, out) => [-SIDE_WALL_M - out, along], turn: Math.PI / 2, isLong: true },
    { alongM: SIDE_WALL_M * 2, place: (along, out) => [along, -BACK_WALL_M - out], turn: 0, isLong: false },
    { alongM: SIDE_WALL_M * 2, place: (along, out) => [along, BACK_WALL_M + out], turn: Math.PI, isLong: false },
  ];
  const seats = [];
  for (const side of sides) {
    // The boards round the court, at the foot of the stands.
    const boardMaterial = new THREE.MeshStandardMaterial({ map: wallTexture.clone(), roughness: 0.6 });
    boardMaterial.map.repeat.set(side.alongM / 9, 1);
    boardMaterial.map.needsUpdate = true;
    const board = new THREE.Mesh(new THREE.BoxGeometry(side.alongM, BOARD_HEIGHT_M, 0.2), [bandMaterial, bandMaterial, bandMaterial, bandMaterial, boardMaterial, bandMaterial]);
    const [wallX, wallZ] = side.place(0, 0);
    board.position.set(wallX, BOARD_HEIGHT_M / 2, wallZ);
    board.rotation.y = side.turn;
    stands.add(board);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(side.alongM, WALL_HEIGHT_M - BOARD_HEIGHT_M, 0.2), wallMaterial);
    wall.position.set(wallX, BOARD_HEIGHT_M + (WALL_HEIGHT_M - BOARD_HEIGHT_M) / 2, wallZ);
    wall.rotation.y = side.turn;
    stands.add(wall);
    for (let rowIndex = 0; rowIndex < STAND_ROW_COUNT; rowIndex += 1) {
      const outM = 0.6 + rowIndex * STAND_ROW_DEPTH_M;
      const heightM = WALL_HEIGHT_M + rowIndex * STAND_ROW_RISE_M;
      const rowLengthM = side.alongM + rowIndex * 2 * STAND_ROW_DEPTH_M;
      const step = new THREE.Mesh(new THREE.BoxGeometry(rowLengthM, heightM, STAND_ROW_DEPTH_M), stepMaterial);
      const [stepX, stepZ] = side.place(0, outM);
      step.position.set(stepX, heightM / 2, stepZ);
      step.rotation.y = side.turn;
      stands.add(step);
      const seatRow = new THREE.Mesh(new THREE.BoxGeometry(rowLengthM, 0.14, STAND_ROW_DEPTH_M * 0.45), seatMaterials[rowIndex % 2]);
      const [seatX, seatZ] = side.place(0, outM + STAND_ROW_DEPTH_M * 0.12);
      seatRow.position.set(seatX, heightM + 0.07, seatZ);
      seatRow.rotation.y = side.turn;
      stands.add(seatRow);
      const seatCount = Math.floor(rowLengthM / SEAT_WIDTH_M);
      for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) {
        if (seatIndex % AISLE_EVERY_SEAT_COUNT === AISLE_EVERY_SEAT_COUNT - 1) continue;
        const alongM = -((seatCount - 1) * SEAT_WIDTH_M) / 2 + seatIndex * SEAT_WIDTH_M + (random() - 0.5) * 0.08;
        const [personX, personZ] = side.place(alongM, outM);
        seats.push({ x: personX, y: heightM + 0.12, z: personZ, turn: side.turn, isEmpty: random() < EMPTY_SEAT_SHARE_NUMBER });
      }
    }
    // The back wall behind the top row, with a green band along its top.
    const backHeightM = TOP_ROW_HEIGHT_M + 2.6;
    const backLengthM = side.alongM + STAND_ROW_COUNT * 2 * STAND_ROW_DEPTH_M + 1;
    const back = new THREE.Mesh(new THREE.BoxGeometry(backLengthM, backHeightM, 0.4), backMaterial);
    const [backX, backZ] = side.place(0, STANDS_DEPTH_M + 0.2);
    back.position.set(backX, backHeightM / 2, backZ);
    back.rotation.y = side.turn;
    const band = new THREE.Mesh(new THREE.BoxGeometry(backLengthM, 0.5, 0.45), bandMaterial);
    band.position.set(backX, backHeightM - 0.25, backZ);
    band.rotation.y = side.turn;
    stands.add(back, band);
    if (!side.isLong) continue;
    // A shade roof over the long side: a white sheet leaning out over the stands from steel columns behind them.
    const roof = new THREE.Mesh(new THREE.BoxGeometry(backLengthM, 0.12, ROOF_REACH_M), roofMaterial);
    const [roofX, roofZ] = side.place(0, STANDS_DEPTH_M - ROOF_REACH_M / 2 + 0.6);
    roof.position.set(roofX, ROOF_FRONT_HEIGHT_M + 0.5, roofZ);
    roof.rotation.y = side.turn;
    roof.rotateX(-0.08);
    stands.add(roof);
    for (let columnIndex = 0; columnIndex <= 8; columnIndex += 1) {
      const alongM = -backLengthM / 2 + 1 + (columnIndex / 8) * (backLengthM - 2);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, ROOF_FRONT_HEIGHT_M + 1.2, 8), steelMaterial);
      const [pillarX, pillarZ] = side.place(alongM, STANDS_DEPTH_M + 0.7);
      pillar.position.set(pillarX, (ROOF_FRONT_HEIGHT_M + 1.2) / 2, pillarZ);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, ROOF_REACH_M), steelMaterial);
      const [armX, armZ] = side.place(alongM, STANDS_DEPTH_M - ROOF_REACH_M / 2 + 0.6);
      arm.position.set(armX, ROOF_FRONT_HEIGHT_M + 0.35, armZ);
      arm.rotation.y = side.turn;
      arm.rotateX(-0.08);
      stands.add(pillar, arm);
    }
  }
  stands.traverse((part) => {
    if (part.isMesh) {
      part.castShadow = true;
      part.receiveShadow = true;
    }
  });
  scene.add(stands);
  return { stands, seats };
}

/** The crowd's clothes, skins, hair and hats: summer colours. */
const SHIRT_COLORS = ["#ffffff", "#f4f1e8", "#ff6f61", "#ffd23f", "#4fb3ff", "#7ed957", "#ff8fc7", "#1f3b73", "#e94b3c", "#9b6dff", "#ffa33a", "#36c9b4", "#f2f2f2", "#2b2f3a"];
const SKIN_COLORS = ["#f3cfb3", "#e7b48f", "#d39c74", "#b57a52", "#8d5a3c", "#6b4430", "#f0c4a0"];
const HAIR_COLORS = ["#2a1d15", "#4a3020", "#7a4a22", "#b8892f", "#e0c27a", "#16151a", "#8a8a8a", "#a3482a"];
const HAT_COLORS = ["#ffffff", "#f4e3b5", "#1f3b73", "#ff6f61", "#d9f23a", "#2b2f3a"];

/** A seated person's shapes, in their own space: facing +z, sitting on y 0. */
function personShapes() {
  const torso = new THREE.CapsuleGeometry(0.17, 0.3, 3, 8).translate(0, 0.37, 0);
  torso.scale(1, 1, 0.78);
  const head = new THREE.SphereGeometry(0.105, 12, 9).translate(0, 0.79, 0.01);
  const shortHair = new THREE.SphereGeometry(0.114, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 0.8, -0.008);
  const longHair = mergeShapes([new THREE.SphereGeometry(0.116, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.6).translate(0, 0.8, -0.01), new THREE.BoxGeometry(0.2, 0.22, 0.06).translate(0, 0.68, -0.085)]);
  const cap = mergeShapes([new THREE.SphereGeometry(0.118, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 0.82, -0.005), new THREE.CylinderGeometry(0.07, 0.08, 0.012, 10).scale(1.2, 1, 1.6).translate(0, 0.83, 0.12)]);
  const sunHat = mergeShapes([new THREE.CylinderGeometry(0.09, 0.11, 0.1, 12).translate(0, 0.9, 0), new THREE.CylinderGeometry(0.22, 0.22, 0.012, 16).translate(0, 0.855, 0)]);
  const shades = new THREE.BoxGeometry(0.17, 0.035, 0.02).translate(0, 0.8, 0.1);
  const arm = () => new THREE.CapsuleGeometry(0.045, 0.27, 2, 6);
  const armsDown = mergeShapes([-1, 1].map((signNumber) => arm().rotateX(-0.9).rotateZ(signNumber * 0.15).translate(signNumber * 0.2, 0.46, 0.1)));
  const armsUp = mergeShapes([-1, 1].map((signNumber) => arm().rotateZ(-signNumber * 0.35).translate(signNumber * 0.25, 0.95, 0.02)));
  return { torso, head, shortHair, longHair, cap, sunHat, shades, armsDown, armsUp };
}

/**
 * The crowd: one instanced shape for each part (bodies, heads, each kind of hair and hat, sunglasses, arms down and
 * arms up), each person a mix. Answers { cheer(sizePct), wave(), update(deltaSec, nowSec) }.
 */
function buildCrowd(scene, seats, staff) {
  const shapes = personShapes();
  const people = [];
  for (const seat of seats) {
    if (seat.isEmpty) continue;
    const headwearRollNumber = random();
    people.push({
      ...seat,
      size: 0.92 + random() * 0.16,
      shirtColor: pick(SHIRT_COLORS),
      skinColor: pick(SKIN_COLORS),
      hairColor: pick(HAIR_COLORS),
      hair: headwearRollNumber < 0.18 ? "cap" : headwearRollNumber < 0.27 ? "sunHat" : headwearRollNumber < 0.62 ? "shortHair" : headwearRollNumber < 0.95 ? "longHair" : null,
      hatColor: pick(HAT_COLORS),
      hasShades: random() < 0.3,
      isStaff: false,
    });
  }
  for (const each of staff) people.push({ ...each, size: 1, shirtColor: "#1b2a55", skinColor: pick(SKIN_COLORS), hairColor: pick(HAIR_COLORS), hair: "cap", hatColor: "#f4f4f0", hasShades: random() < 0.5, isStaff: true });
  const parts = [
    { shape: shapes.torso, colorOf: (person) => person.shirtColor, has: () => true, roughness: 0.9 },
    { shape: shapes.head, colorOf: (person) => person.skinColor, has: () => true, roughness: 0.7 },
    { shape: shapes.shortHair, colorOf: (person) => person.hairColor, has: (person) => person.hair === "shortHair", roughness: 0.9 },
    { shape: shapes.longHair, colorOf: (person) => person.hairColor, has: (person) => person.hair === "longHair", roughness: 0.9 },
    { shape: shapes.cap, colorOf: (person) => person.hatColor, has: (person) => person.hair === "cap", roughness: 0.8 },
    { shape: shapes.sunHat, colorOf: (person) => (person.hatColor === "#2b2f3a" ? "#f4e3b5" : person.hatColor), has: (person) => person.hair === "sunHat", roughness: 0.9 },
    { shape: shapes.shades, colorOf: () => "#141418", has: (person) => person.hasShades, roughness: 0.2 },
    { shape: shapes.armsDown, colorOf: (person) => person.skinColor, has: () => true, roughness: 0.7, isArmsDown: true },
    { shape: shapes.armsUp, colorOf: (person) => person.skinColor, has: () => true, roughness: 0.7, isArmsUp: true },
  ];
  const color = new THREE.Color();
  for (const part of parts) {
    part.indices = people.map((person, index) => (part.has(person) ? index : -1)).filter((index) => index >= 0);
    part.mesh = new THREE.InstancedMesh(part.shape, new THREE.MeshStandardMaterial({ roughness: part.roughness }), part.indices.length);
    part.mesh.receiveShadow = true;
    part.indices.forEach((personIndex, slot) => part.mesh.setColorAt(slot, color.set(part.colorOf(people[personIndex]))));
    part.mesh.frustumCulled = false;
    scene.add(part.mesh);
  }
  const turnings = people.map((person) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.turn));
  /** Each person's angle round the stadium, for the wave. */
  const angles = people.map((person) => Math.atan2(person.x, person.z));
  const lifts = new Float32Array(people.length);
  const armsUp = new Uint8Array(people.length);
  const bob = new Float32Array(people.length);
  const placing = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const place = new THREE.Vector3();
  const scaling = new THREE.Vector3();
  const matrices = people.map(() => new THREE.Matrix4());

  function write() {
    people.forEach((person, index) => {
      place.set(person.x, person.y + lifts[index], person.z);
      scaling.setScalar(person.size);
      matrices[index].compose(place, turnings[index], scaling);
    });
    for (const part of parts) {
      part.indices.forEach((personIndex, slot) => {
        const isShown = part.isArmsUp ? armsUp[personIndex] === 1 : part.isArmsDown ? armsUp[personIndex] === 0 : true;
        part.mesh.setMatrixAt(slot, isShown ? matrices[personIndex] : hidden);
      });
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  write();

  let cheerSec = 0;
  let waveSec = 0;
  let waveAngleRad = 0;
  let isStill = true;
  return {
    /** The crowd at a point's end: sizePct from a polite few to everyone up. */
    cheer(sizePct) {
      cheerSec = 0.5 + (sizePct / 100) * 1.8;
      people.forEach((person, index) => {
        const isUp = !person.isStaff && random() < 0.15 + sizePct / 130;
        bob[index] = isUp ? 0.05 + random() * 0.14 : 0;
        armsUp[index] = isUp && random() < 0.35 + sizePct / 200 ? 1 : 0;
      });
    },
    /** A wave round the stadium, for a long rally: it goes round once and a bit. */
    wave() {
      if (waveSec > 0) return;
      waveSec = (Math.PI * 2.4) / WAVE_RAD_PER_SEC;
      waveAngleRad = Math.PI;
    },
    update(deltaSec, nowSec) {
      if (cheerSec <= 0 && waveSec <= 0) {
        if (!isStill) {
          lifts.fill(0);
          armsUp.fill(0);
          write();
          isStill = true;
        }
        return;
      }
      isStill = false;
      cheerSec = Math.max(0, cheerSec - deltaSec);
      if (waveSec > 0) {
        waveSec = Math.max(0, waveSec - deltaSec);
        waveAngleRad += WAVE_RAD_PER_SEC * deltaSec;
      }
      people.forEach((person, index) => {
        let liftM = cheerSec > 0 ? Math.abs(Math.sin(nowSec * 10 + index * 1.7)) * bob[index] : 0;
        let isUp = cheerSec > 0 && armsUp[index] === 1;
        if (waveSec > 0 && !person.isStaff) {
          const offRad = Math.atan2(Math.sin(angles[index] - waveAngleRad), Math.cos(angles[index] - waveAngleRad));
          const waveShareNumber = Math.max(0, 1 - Math.abs(offRad) / WAVE_WIDTH_RAD);
          if (waveShareNumber > 0) {
            liftM = Math.max(liftM, waveShareNumber * 0.32);
            isUp = isUp || waveShareNumber > 0.35;
          }
        }
        lifts[index] = liftM;
        if (cheerSec <= 0) armsUp[index] = isUp ? 1 : 0;
        else if (isUp) armsUp[index] = 1;
      });
      write();
    },
    parts,
  };
}

/** Where the line judges and ball kids are, seated or crouched round the court facing it, and the umpire up on the chair. */
function staffPlaces() {
  const { halfLengthM, doublesHalfWidthM, netPostXM: netPostAcrossM } = COURT;
  const facing = (x, z) => Math.atan2(-x, -z);
  const places = [
    ...[-1, 1].flatMap((sideZ) => [-1, 1].map((sideX) => ({ x: sideX * 3.2, y: 0.42, z: sideZ * (BACK_WALL_M - 0.7) }))),
    ...[-1, 1].flatMap((sideX) => [-1, 1].map((sideZ) => ({ x: sideX * (SIDE_WALL_M - 0.7), y: 0.42, z: sideZ * 6.4 }))),
    { x: -(netPostAcrossM + 0.9), y: -0.2, z: 0.7 },
    { x: -(netPostAcrossM + 0.9), y: -0.2, z: -0.7 },
    ...[-1, 1].flatMap((sideZ) => [-1, 1].map((sideX) => ({ x: sideX * (doublesHalfWidthM + 2.2), y: -0.2, z: sideZ * (halfLengthM + 4.6) }))),
  ];
  const staff = places.map((place) => ({ ...place, turn: facing(place.x, place.z) }));
  // The umpire, up on the chair by the right-hand post, looking across the court.
  staff.push({ x: netPostAcrossM + 1.15, y: 2.16, z: 0, turn: -Math.PI / 2 });
  return staff;
}

/** The line judges' chairs, the umpire's chair, and the players' benches under their sunshades. */
function buildCourtside(scene, staff) {
  const group = new THREE.Group();
  const darkMaterial = new THREE.MeshStandardMaterial({ color: "#11402f", roughness: 0.6 });
  const whiteMaterial = new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.6 });
  for (const person of staff) {
    if (person.y < 0.3 || person.y > 1) continue;
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.5), darkMaterial);
    chair.position.set(person.x, 0.21, person.z);
    group.add(chair);
  }
  const chair = new THREE.Group();
  for (const [legX, legZ] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6), darkMaterial);
    leg.position.set(legX, 1.05, legZ);
    chair.add(leg);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), darkMaterial);
  seat.position.y = 2.1;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.9), darkMaterial);
  back.position.set(0.45, 2.5, 0);
  const shade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 1.2), whiteMaterial);
  shade.position.y = 3.35;
  const shadePole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), darkMaterial);
  shadePole.position.set(0.4, 2.75, 0);
  chair.add(seat, back, shade, shadePole);
  chair.position.set(COURT.netPostXM + 1.1, 0, 0);
  group.add(chair);
  // The players' benches either side of the umpire, each under a sunshade.
  for (const sideZ of [-1, 1]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 1.8), darkMaterial);
    bench.position.set(SIDE_WALL_M - 0.6, 0.225, sideZ * 2.6);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6), whiteMaterial);
    pole.position.set(SIDE_WALL_M - 0.6, 1.2, sideZ * 2.6);
    const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.45, 12, 1, true), new THREE.MeshStandardMaterial({ color: sideZ < 0 ? "#d9f23a" : "#ffffff", roughness: 0.7, side: THREE.DoubleSide }));
    umbrella.position.set(SIDE_WALL_M - 0.6, 2.45, sideZ * 2.6);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.5), new THREE.MeshStandardMaterial({ color: sideZ < 0 ? "#ff6f61" : "#4fb3ff", roughness: 0.95 }));
    towel.position.set(SIDE_WALL_M - 0.6, 0.47, sideZ * 2.6 + 0.4);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 8), new THREE.MeshStandardMaterial({ color: "#9fd8ff", roughness: 0.2 }));
    bottle.position.set(SIDE_WALL_M - 0.6, 0.57, sideZ * 2.6 - 0.5);
    group.add(bench, pole, umbrella, towel, bottle);
  }
  group.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  scene.add(group);
  return group;
}

/** The flags along the roofs' front edges and the ends' back walls: one cloth shape, rippling, in many colours. */
function buildFlags(scene) {
  const cloth = new THREE.PlaneGeometry(1.5, 0.9, 12, 1).translate(0.75, 0, 0);
  const rest = cloth.attributes.position.array.slice();
  const colors = ["#d9f23a", "#ffffff", "#2a74dc", "#ff6f61", "#11402f", "#ffd23f"];
  const materials = colors.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide }));
  const poleMaterial = new THREE.MeshStandardMaterial({ color: "#d3d7de", roughness: 0.3, metalness: 0.6 });
  const spots = [];
  for (const sideX of [-1, 1]) {
    for (let index = 0; index < 7; index += 1) spots.push({ x: sideX * (SIDE_WALL_M + STANDS_DEPTH_M - ROOF_REACH_M + 0.6), y: ROOF_FRONT_HEIGHT_M + 0.9, z: -BACK_WALL_M + 3 + index * ((BACK_WALL_M * 2 - 6) / 6) });
  }
  for (const sideZ of [-1, 1]) {
    for (const x of [-13, -9, 9, 13]) spots.push({ x, y: TOP_ROW_HEIGHT_M + 2.6, z: sideZ * (BACK_WALL_M + STANDS_DEPTH_M + 0.2) });
  }
  spots.forEach((spot, index) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6), poleMaterial);
    pole.position.set(spot.x, spot.y + 1.2, spot.z);
    const flag = new THREE.Mesh(cloth, materials[index % materials.length]);
    flag.position.set(spot.x, spot.y + 1.9, spot.z);
    flag.rotation.y = 0.6 + (index % 3) * 0.1;
    scene.add(pole, flag);
  });
  return {
    update(nowSec) {
      const positions = cloth.attributes.position;
      for (let index = 0; index < positions.count; index += 1) {
        const x = rest[index * 3];
        positions.setZ(index, Math.sin(x * 3.6 - nowSec * 5.5) * 0.14 * (x / 1.5));
        positions.setY(index, rest[index * 3 + 1] - (x / 1.5) * 0.08 + Math.sin(x * 2.4 - nowSec * 4) * 0.03);
      }
      positions.needsUpdate = true;
    },
  };
}

/**
 * The big screens over each end, showing the match: show({ rows, bannerText }) with rows of { title, color, games,
 * points, isServing } (none for the stadium's own welcome) and bannerText a big word across them, or null.
 */
function buildScreens(scene) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 326;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const font = (sizePx, weightNumber = 900) => `italic ${weightNumber} ${sizePx}px ui-rounded, 'SF Pro Rounded', Nunito, system-ui, sans-serif`;
  let shownKey = null;
  function show({ rows = [], bannerText = null } = {}) {
    // What's on the screens already isn't drawn, or sent to the graphics chip, again.
    const key = JSON.stringify([rows, bannerText]);
    if (key === shownKey) return;
    shownKey = key;
    const widthPx = canvas.width;
    const heightPx = canvas.height;
    const sky = canvasContext.createLinearGradient(0, 0, 0, heightPx);
    sky.addColorStop(0, "#14204a");
    sky.addColorStop(1, "#070b1c");
    canvasContext.fillStyle = sky;
    canvasContext.fillRect(0, 0, widthPx, heightPx);
    canvasContext.fillStyle = "#d9f23a";
    canvasContext.fillRect(0, 0, widthPx, 8);
    canvasContext.textBaseline = "middle";
    if (!rows.length) {
      // The stadium's own name between matches: Zaisma small over a big Open.
      canvasContext.textAlign = "center";
      canvasContext.fillStyle = "#d9f23a";
      canvasContext.font = font(48, 800);
      canvasContext.fillText("Zaisma", widthPx / 2, heightPx / 2 - 74);
      canvasContext.fillStyle = "#ffffff";
      canvasContext.font = font(140);
      canvasContext.fillText("Open", widthPx / 2, heightPx / 2 + 14);
      canvasContext.fillStyle = "#d9f23a";
      canvasContext.fillRect(widthPx / 2 - 150, heightPx / 2 + 84, 300, 10);
    } else {
      rows.forEach((row, rowIndex) => {
        const topPx = 46 + rowIndex * 118;
        canvasContext.fillStyle = row.color;
        canvasContext.fillRect(28, topPx, 14, 96);
        canvasContext.textAlign = "left";
        canvasContext.fillStyle = "#ffffff";
        canvasContext.font = font(70);
        canvasContext.fillText(row.title, 62, topPx + 50);
        if (row.isServing) {
          canvasContext.fillStyle = "#d9f23a";
          canvasContext.beginPath();
          canvasContext.arc(62 + canvasContext.measureText(row.title).width + 34, topPx + 50, 13, 0, Math.PI * 2);
          canvasContext.fill();
        }
        canvasContext.textAlign = "center";
        canvasContext.fillStyle = "rgba(255, 255, 255, 0.12)";
        canvasContext.fillRect(430, topPx, 84, 96);
        canvasContext.fillStyle = "#ffffff";
        canvasContext.font = font(72);
        canvasContext.fillText(String(row.games), 472, topPx + 52);
        canvasContext.fillStyle = "#d9f23a";
        canvasContext.fillRect(522, topPx, 96, 96);
        canvasContext.fillStyle = "#10131f";
        canvasContext.font = font(row.points.length > 2 ? 50 : 66);
        canvasContext.fillText(row.points, 570, topPx + 52);
      });
    }
    if (bannerText) {
      canvasContext.fillStyle = "rgba(7, 11, 28, 0.72)";
      canvasContext.fillRect(0, 0, widthPx, heightPx);
      canvasContext.save();
      canvasContext.translate(widthPx / 2, heightPx / 2);
      canvasContext.transform(1, 0, -0.21, 1, 0, 0);
      canvasContext.fillStyle = "#d9f23a";
      canvasContext.fillRect(-280, -78, 560, 156);
      canvasContext.restore();
      canvasContext.fillStyle = "#10131f";
      canvasContext.textAlign = "center";
      canvasContext.font = font(bannerText.length > 8 ? 84 : 120);
      canvasContext.fillText(bannerText, widthPx / 2, heightPx / 2 + 4);
    }
    texture.needsUpdate = true;
  }
  show();
  const frameMaterial = new THREE.MeshStandardMaterial({ color: "#1d2230", roughness: 0.5, metalness: 0.4 });
  const screenMaterial = new THREE.MeshBasicMaterial({ map: texture });
  for (const sideZ of [-1, 1]) {
    const screen = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_WIDTH_M + 0.5, SCREEN_HEIGHT_M + 0.5, 0.5), frameMaterial);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_WIDTH_M, SCREEN_HEIGHT_M), screenMaterial);
    face.position.z = 0.26;
    screen.add(frame, face);
    for (const legX of [-SCREEN_WIDTH_M / 3, SCREEN_WIDTH_M / 3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, SCREEN_MIDDLE_HEIGHT_M, 0.4), frameMaterial);
      leg.position.set(legX, -SCREEN_MIDDLE_HEIGHT_M / 2, -0.4);
      screen.add(leg);
    }
    screen.position.set(0, SCREEN_MIDDLE_HEIGHT_M, sideZ * (BACK_WALL_M + STANDS_DEPTH_M + 1.4));
    screen.rotation.y = sideZ < 0 ? 0 : Math.PI;
    screen.traverse((part) => {
      if (part.isMesh) part.castShadow = true;
    });
    scene.add(screen);
  }
  return { show };
}

/**
 * Builds everything round the court into scene: the stands and their crowd, the roofs, flags and screens, the people
 * at courtside, the park and the city. lighting (@zaisma/lighting) gives the trees their leaves. Answers
 * { cheer(sizePct), wave(), showScreen({ rows, bannerText }), update(deltaSec, nowSec), solids }.
 */
export function buildStadium({ scene, lighting }) {
  const { stands, seats } = buildStands(scene);
  const staff = staffPlaces();
  const courtside = buildCourtside(scene, staff);
  const crowd = buildCrowd(scene, seats, staff);
  const flags = buildFlags(scene);
  const screens = buildScreens(scene);
  buildPark(scene, lighting);
  buildSkyline(scene);
  return {
    cheer: (sizePct) => crowd.cheer(sizePct),
    wave: () => crowd.wave(),
    showScreen: (shown) => screens.show(shown),
    update(deltaSec, nowSec) {
      crowd.update(deltaSec, nowSec);
      flags.update(nowSec);
    },
    solids: [stands, courtside],
  };
}
