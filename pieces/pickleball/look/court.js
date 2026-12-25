// The look, part one: the club. Paddle Up's club at golden hour (club.json, a place for the parts piece): the match
// court and two neighbours, each in a tall fence hung with black windscreens, strings of warm bulbs round the match
// court, a clubhouse with a raised terrace where members sit and watch, a hedge and trees with the sun low through
// them. Here: the courts' paint and lines, the nets, the members, the ball and its marks, and the light. Everything
// about how the game looks is in this folder; the rally and the rules never read it, so a game made from this template
// swaps the folder for its own.
//
// Coordinates are the court's (court.js): the net across x at z 0, the near baseline at z +6.706.
import * as THREE from "three";
import { BALL, COURT, netHeightAt } from "../court.js";

/**
 * The light at the club: late on a summer afternoon, the sun about 16 degrees up on the left and a little ahead, so it
 * rakes across the court and the players with long shadows rather than lighting it flat from behind the camera; warm
 * sunlight, a golden haze in the distance, the bulbs and the sun glowing.
 */
export const CLUB_LIGHTING = {
  timeOfDayHours: 16.8,
  dayLengthMin: 0,
  sunPeakElevationDeg: 62,
  sunPathTurnDeg: 345,
  weather: "clear",
  weatherChangeDurationSec: 0,
  season: "summer",
  cloudsPct: 22,
  windStrengthPct: 20,
  sunTintColor: "#ffdcae",
  sunStrengthPct: 125,
  skyTintColor: "#fff1df",
  airThicknessPct: 170,
  airTintColor: "#ffd9ae",
  shadeFloorPct: 24,
  shadowSoftnessPct: 30,
  exposurePct: 108,
  saturationPct: 114,
  contrastPct: 108,
  warmthPct: 16,
  vignettePct: 10,
  bloomLevel: "auto",
  bloomStrengthPct: 90,
  bloomThresholdPct: 170,
  lightShaftsLevel: "auto",
  lightShaftsStrengthPct: 80,
  eyeAdaptationEnabled: false,
};
/** The courts' colours: the playing surface, its kitchen, the surround and the lines. */
const COURT_COLOR = "#2a62c9";
const KITCHEN_COLOR = "#3a7fe0";
const SURROUND_COLOR = "#2f7a57";
const LINE_COLOR = "#f6f6f2";
/** Each court's fence, from its middle, metres. */
export const FENCE_HALF_WIDTH_M = 4.6;
export const FENCE_HALF_LENGTH_M = 10.5;
/** Where each court's middle is across, metres: the match court, then its two neighbours. */
const COURT_XS_M = [0, -9.2, -18.4];
/** The terrace the members watch from: its benches' rows across, their seat height, and where along each bench sits. */
const BENCH_XS_M = [6.6, 8.3];
const BENCH_SEAT_Y_M = 1.94;
const BENCH_ZS_M = [-6, -3.5, -1, 1.5, 4, 6.5];

let seedNumber = 23;
const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);

/** The court drawn once: the blue playing surface with every line, on the green surround. */
function courtPicture() {
  const widthM = 2 * FENCE_HALF_WIDTH_M;
  const lengthM = 2 * FENCE_HALF_LENGTH_M;
  const pxPerM = 48;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthM * pxPerM);
  canvas.height = Math.round(lengthM * pxPerM);
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  canvasContext.fillStyle = SURROUND_COLOR;
  canvasContext.fillRect(0, 0, canvas.width, canvas.height);
  // A faint grain, so the paint reads as a surface and not a flat colour.
  for (let index = 0; index < 9000; index += 1) {
    canvasContext.fillStyle = `rgba(${random() < 0.5 ? "255,255,255" : "0,0,40"}, ${0.015 + random() * 0.03})`;
    canvasContext.fillRect(random() * canvas.width, random() * canvas.height, 2, 2);
  }
  const toPx = (xM, zM) => [(xM + widthM / 2) * pxPerM, (zM + lengthM / 2) * pxPerM];
  const line = (x1, z1, x2, z2, widthLineM = 0.05) => {
    const [fromXPx, fromZPx] = toPx(x1, z1);
    const [toXPx, toZPx] = toPx(x2, z2);
    canvasContext.strokeStyle = LINE_COLOR;
    canvasContext.lineWidth = widthLineM * pxPerM;
    canvasContext.lineCap = "butt";
    canvasContext.beginPath();
    canvasContext.moveTo(fromXPx, fromZPx);
    canvasContext.lineTo(toXPx, toZPx);
    canvasContext.stroke();
  };
  const { halfLengthM, halfWidthM, kitchenM } = COURT;
  // The court inside its lines, and each kitchen a shade lighter, then the lines over them.
  const fill = (x1, z1, x2, z2, color) => {
    const [fromXPx, fromZPx] = toPx(x1, z1);
    const [toXPx, toZPx] = toPx(x2, z2);
    canvasContext.fillStyle = color;
    canvasContext.fillRect(Math.min(fromXPx, toXPx), Math.min(fromZPx, toZPx), Math.abs(toXPx - fromXPx), Math.abs(toZPx - fromZPx));
  };
  fill(-halfWidthM, -halfLengthM, halfWidthM, halfLengthM, COURT_COLOR);
  fill(-halfWidthM, -kitchenM, halfWidthM, kitchenM, KITCHEN_COLOR);
  for (const sideSignNumber of [-1, 1]) {
    line(-halfWidthM, sideSignNumber * halfLengthM, halfWidthM, sideSignNumber * halfLengthM);
    line(sideSignNumber * halfWidthM, -halfLengthM, sideSignNumber * halfWidthM, halfLengthM);
    line(-halfWidthM, sideSignNumber * kitchenM, halfWidthM, sideSignNumber * kitchenM);
    // The centre line, from the kitchen line back to the baseline.
    line(0, sideSignNumber * kitchenM, 0, sideSignNumber * halfLengthM);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, widthM, lengthM };
}

/** The net's mesh: a square weave, see-through between the cords. */
function netPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  canvasContext.strokeStyle = "rgba(20, 22, 26, 0.95)";
  canvasContext.lineWidth = 3;
  for (let index = 0; index <= 64; index += 16) {
    canvasContext.beginPath();
    canvasContext.moveTo(index, 0);
    canvasContext.lineTo(index, 64);
    canvasContext.moveTo(0, index);
    canvasContext.lineTo(64, index);
    canvasContext.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** The net: posts, the weave hanging in its sag, the white tape along the top, and the centre strap. */
function buildNet(scene, offsetXM) {
  const group = new THREE.Group();
  group.position.x = offsetXM;
  scene.add(group);
  const halfM = COURT.netPostXM;
  const segmentCount = 24;
  const weave = new THREE.PlaneGeometry(halfM * 2, 1, segmentCount, 1);
  const positions = weave.attributes.position;
  for (let index = 0; index < positions.count; index += 1) {
    const xM = positions.getX(index);
    const isTop = positions.getY(index) > 0;
    positions.setY(index, isTop ? netHeightAt(xM) - 0.04 : 0.02);
  }
  weave.computeVertexNormals();
  const netTexture = netPicture();
  netTexture.repeat.set((halfM * 2) / 0.045, 1 / 0.045);
  const net = new THREE.Mesh(weave, new THREE.MeshStandardMaterial({ map: netTexture, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 }));
  group.add(net);
  // The tape: a white band following the cord's sag.
  const tapePoints = [];
  for (let index = 0; index <= segmentCount; index += 1) {
    const xM = -halfM + (index / segmentCount) * halfM * 2;
    tapePoints.push(new THREE.Vector3(xM, netHeightAt(xM) - 0.02, 0));
  }
  const tape = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePoints), 48, 0.03, 6), new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.6 }));
  tape.castShadow = true;
  group.add(tape);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, COURT.netMiddleHeightM, 0.012), new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.6 }));
  strap.position.set(0, COURT.netMiddleHeightM / 2, 0);
  group.add(strap);
  const postMaterial = new THREE.MeshStandardMaterial({ color: "#1f3b2e", roughness: 0.4, metalness: 0.5 });
  for (const sideSignNumber of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, COURT.netPostHeightM + 0.06, 12), postMaterial);
    post.position.set(sideSignNumber * halfM, (COURT.netPostHeightM + 0.06) / 2, 0);
    post.castShadow = true;
    group.add(post);
  }
}

/** The members on the terrace: most bench places taken, each a body and a head, one instanced shape for all, facing the court. */
function buildMembers(scene) {
  const people = [];
  for (const benchX of BENCH_XS_M) {
    for (const benchZ of BENCH_ZS_M) {
      for (const alongM of [-0.65, 0, 0.65]) {
        if (random() < 0.25) continue;
        people.push({ x: benchX, y: BENCH_SEAT_Y_M, z: benchZ + alongM + (random() - 0.5) * 0.1, turn: -Math.PI / 2 });
      }
    }
  }
  // A few standing at the rail.
  for (let index = 0; index < 5; index += 1) people.push({ x: 5.9, y: 1.5, z: -7 + random() * 14, turn: -Math.PI / 2, isStanding: true });
  const personShape = new THREE.CapsuleGeometry(0.17, 0.38, 3, 8);
  personShape.translate(0, 0.36, 0);
  const headShape = new THREE.SphereGeometry(0.11, 10, 8);
  headShape.translate(0, 0.82, 0);
  const shirtColors = ["#f2f2ee", "#e86a5a", "#2b2f3a", "#3f7fd9", "#f5c445", "#5bbf8a", "#f29bb2", "#ef8a3c", "#d9d9d9", "#9fd7e8"];
  const skinColors = ["#f0c4a0", "#d7a07a", "#a8714f", "#7a4b30", "#e8b48c"];
  const crowdBodies = new THREE.InstancedMesh(personShape, new THREE.MeshStandardMaterial({ roughness: 0.9 }), people.length);
  const crowdHeads = new THREE.InstancedMesh(headShape, new THREE.MeshStandardMaterial({ roughness: 0.8 }), people.length);
  const placing = new THREE.Matrix4();
  const turning = new THREE.Quaternion();
  const scaling = new THREE.Vector3();
  const color = new THREE.Color();
  people.forEach((person, index) => {
    turning.setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.turn);
    person.sizeNumber = (person.isStanding ? 1.25 : 0.92) + random() * 0.16;
    scaling.setScalar(person.sizeNumber);
    placing.compose(new THREE.Vector3(person.x, person.y, person.z), turning, scaling);
    crowdBodies.setMatrixAt(index, placing);
    crowdHeads.setMatrixAt(index, placing);
    crowdBodies.setColorAt(index, color.set(shirtColors[Math.floor(random() * shirtColors.length)]));
    crowdHeads.setColorAt(index, color.set(skinColors[Math.floor(random() * skinColors.length)]));
  });
  scene.add(crowdBodies, crowdHeads);
  return { people, crowdBodies, crowdHeads };
}

/**
 * Builds the club into scene with the parts piece (parts): the place, each court's paint and net, and the members.
 * Answers the members, to cheer, and the fence behind the near player: { cheer(sizePct), showNearFence(isShown), update(deltaSec, nowSec), place }.
 */
export async function buildCourt({ scene, parts }) {
  const placeFile = await fetch(new URL("./club.json", import.meta.url)).then((answer) => answer.json());
  // The fence behind the near player is a place of its own, taken down while they play: their camera stands past it.
  const isNearFence = ({ position_m: atM }) => Boolean(atM) && atM.z === FENCE_HALF_LENGTH_M && Math.abs(atM.x) < FENCE_HALF_WIDTH_M;
  const place = parts.load({ ...placeFile, parts: placeFile.parts.filter((part) => !isNearFence(part)) });
  const nearFence = parts.load({ ...placeFile, name: "paddle_up_near_fence", parts: placeFile.parts.filter(isNearFence) });
  const picture = courtPicture();
  const courtMaterial = new THREE.MeshStandardMaterial({ map: picture.texture, roughness: 0.62 });
  for (const courtX of COURT_XS_M) {
    const court = new THREE.Mesh(new THREE.PlaneGeometry(picture.widthM, picture.lengthM), courtMaterial);
    court.rotation.x = -Math.PI / 2;
    court.position.set(courtX, 0.012, 0);
    court.receiveShadow = true;
    scene.add(court);
    buildNet(scene, courtX);
  }
  const crowd = buildMembers(scene);

  // The members stir: on a cheer, each head bobs for a moment, some more than others.
  const bob = new Float32Array(crowd.people.length);
  const placing = new THREE.Matrix4();
  const turning = new THREE.Quaternion();
  const scaling = new THREE.Vector3();
  const spot = new THREE.Vector3();
  let cheerSec = 0;
  return {
    place,
    showNearFence(isShown) {
      nearFence.group.visible = isShown;
    },
    cheer(sizePct) {
      cheerSec = 0.4 + (sizePct / 100) * 1.4;
      for (let index = 0; index < bob.length; index += 1) bob[index] = random() < 0.3 + sizePct / 140 ? 0.05 + random() * 0.12 : 0;
    },
    update(deltaSec, nowSec) {
      place.update?.(nowSec * 1000);
      if (cheerSec <= 0) return;
      cheerSec -= deltaSec;
      crowd.people.forEach((person, index) => {
        const liftM = cheerSec > 0 ? Math.abs(Math.sin(nowSec * 11 + index)) * bob[index] : 0;
        turning.setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.turn);
        spot.set(person.x, person.y + liftM, person.z);
        placing.compose(spot, turning, scaling.setScalar(person.sizeNumber));
        crowd.crowdBodies.setMatrixAt(index, placing);
        crowd.crowdHeads.setMatrixAt(index, placing);
      });
      crowd.crowdBodies.instanceMatrix.needsUpdate = true;
      crowd.crowdHeads.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * The ball: plain bright plastic that glows a little on its own, with its shadow on the court below it, and a thin dark
 * rim that play.js turns to the camera each frame: the ball's outline, so it stands out against the sky, the wall and
 * the court alike.
 */
export function ballLook() {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.radiusM, 20, 14), new THREE.MeshStandardMaterial({ color: "#f2ea2c", emissive: "#a89c10", emissiveIntensity: 0.45, roughness: 0.6 }));
  ball.castShadow = true;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL.radiusM * 1.3, 16), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  const rimCanvas = document.createElement("canvas");
  rimCanvas.width = rimCanvas.height = 64;
  const paint = rimCanvas.getContext("2d");
  paint.beginPath();
  paint.arc(32, 32, 27, 0, Math.PI * 2);
  paint.lineWidth = 6;
  paint.strokeStyle = "rgba(12, 20, 40, 0.75)";
  paint.stroke();
  const rimTexture = new THREE.CanvasTexture(rimCanvas);
  rimTexture.colorSpace = THREE.SRGBColorSpace;
  const rim = new THREE.Mesh(new THREE.PlaneGeometry(BALL.radiusM * 2, BALL.radiusM * 2), new THREE.MeshBasicMaterial({ map: rimTexture, transparent: true, depthWrite: false, toneMapped: false }));
  return { ball, shadow, rim };
}

/** Where the ball landed, shown for a moment: a ring on the court, white when in, red when out. */
export function markLook() {
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.14, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.y = 0.007;
  mark.visible = false;
  return mark;
}

/**
 * The game's hints on the court: each side's kitchen line, which glows warm while a player stands in the kitchen with a
 * ball coming that mustn't be volleyed.
 */
export function hintLooks() {
  const kitchenLines = [1, -1].map((signNumber) => {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(COURT.halfWidthM * 2 + 0.1, 0.16), new THREE.MeshBasicMaterial({ color: "#ffa04a", transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.016, signNumber * COURT.kitchenM);
    line.visible = false;
    return line;
  });
  return { kitchenLines };
}
