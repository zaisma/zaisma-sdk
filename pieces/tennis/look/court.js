// The look, part one: the court. A blue hard court on a sunny afternoon: crisp lines on a fine-grained surface, a
// sagging net with its white tape and posts, a green surround, the light of the sun (@zaisma/lighting), and the
// stadium round it (stadium.js). Everything about how the game looks is in this folder; the rally and the rules never
// read it, so a game made from this template swaps the folder for its own.
//
// Coordinates are the court's (court.js): the net across x at z 0, the near baseline at z +11.885.
import * as THREE from "three";
import { BALL, COURT, netHeightAt } from "../court.js";
import { RUN_BACK_M, RUN_SIDE_M, buildStadium } from "./stadium.js";

export { BACK_WALL_M, SIDE_WALL_M, crowdTopAt } from "./stadium.js";

/**
 * The day, given to the lighting once: a clear summer afternoon, the sun high behind the near end and a little to
 * the side, so the far player is lit and shadows fall long across the court; a few clouds, and a warm, bright finish.
 */
export const COURT_LIGHTING = {
  timeOfDayHours: 14.2,
  dayLengthMin: 0,
  sunPeakElevationDeg: 66,
  sunPathTurnDeg: 20,
  weather: "clear",
  weatherChangeDurationSec: 0,
  season: "summer",
  cloudsPct: 12,
  windStrengthPct: 30,
  saturationPct: 122,
  contrastPct: 110,
  warmthPct: 6,
  vignettePct: 6,
  shadeFloorPct: 14,
  exposurePct: 116,
  eyeAdaptationEnabled: false,
};
/** The court's colours: the playing surface, the surround and the lines. */
const COURT_COLOR = "#3468bd";
const SURROUND_COLOR = "#2f7a57";
const LINE_COLOR = "#fbfbf6";

let seedNumber = 23;
const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);

/** The court drawn once: the blue playing surface with every line, on the green surround. */
function courtPicture() {
  const widthM = 2 * (COURT.doublesHalfWidthM + RUN_SIDE_M);
  const lengthM = 2 * (COURT.halfLengthM + RUN_BACK_M);
  const pxPerM = 48;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthM * pxPerM);
  canvas.height = Math.round(lengthM * pxPerM);
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  // Green round the court, blue inside its lines.
  canvasContext.fillStyle = SURROUND_COLOR;
  canvasContext.fillRect(0, 0, canvas.width, canvas.height);
  canvasContext.fillStyle = COURT_COLOR;
  canvasContext.fillRect(RUN_SIDE_M * pxPerM, RUN_BACK_M * pxPerM, COURT.doublesHalfWidthM * 2 * pxPerM, COURT.halfLengthM * 2 * pxPerM);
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
  const { halfLengthM, halfWidthM, doublesHalfWidthM, serviceLineM } = COURT;
  for (const sideSignNumber of [-1, 1]) {
    line(-doublesHalfWidthM, sideSignNumber * halfLengthM, doublesHalfWidthM, sideSignNumber * halfLengthM, 0.1);
    line(sideSignNumber * doublesHalfWidthM, -halfLengthM, sideSignNumber * doublesHalfWidthM, halfLengthM);
    line(sideSignNumber * halfWidthM, -halfLengthM, sideSignNumber * halfWidthM, halfLengthM);
    line(-halfWidthM, sideSignNumber * serviceLineM, halfWidthM, sideSignNumber * serviceLineM);
    // The centre mark on each baseline.
    line(0, sideSignNumber * halfLengthM, 0, sideSignNumber * (halfLengthM - 0.1), 0.05);
  }
  line(0, -serviceLineM, 0, serviceLineM);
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
function buildNet(scene) {
  const group = new THREE.Group();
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
  const postMaterial = new THREE.MeshStandardMaterial({ color: "#11402f", roughness: 0.35, metalness: 0.55 });
  for (const sideSignNumber of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, COURT.netPostHeightM + 0.06, 12), postMaterial);
    post.position.set(sideSignNumber * halfM, (COURT.netPostHeightM + 0.06) / 2, 0);
    post.castShadow = true;
    group.add(post);
  }
  // A crank on one post, and the post's caps.
  const crank = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), postMaterial);
  crank.position.set(halfM + 0.06, 0.85, 0);
  group.add(crank);
  group.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  scene.add(group);
  return group;
}
/**
 * Builds the court and the stadium into scene, lit by lighting (@zaisma/lighting). Answers the crowd and the screens:
 * { cheer(sizePct), wave(), showScreen({ rows, bannerText }), update(deltaSec, nowSec) }.
 */
export function buildCourt({ scene, lighting }) {
  const picture = courtPicture();
  const court = new THREE.Mesh(new THREE.PlaneGeometry(picture.widthM, picture.lengthM), new THREE.MeshStandardMaterial({ map: picture.texture, roughness: 0.55 }));
  court.rotation.x = -Math.PI / 2;
  court.receiveShadow = true;
  scene.add(court);
  // The court's green surround, out to the stands' walls.
  const surround = new THREE.Mesh(new THREE.PlaneGeometry(2 * (COURT.doublesHalfWidthM + RUN_SIDE_M + 0.6), 2 * (COURT.halfLengthM + RUN_BACK_M + 0.6)), new THREE.MeshStandardMaterial({ color: SURROUND_COLOR, roughness: 0.75 }));
  surround.rotation.x = -Math.PI / 2;
  surround.position.y = -0.004;
  surround.receiveShadow = true;
  scene.add(surround);
  const net = buildNet(scene);
  const stadium = buildStadium({ scene, lighting });
  if (lighting) {
    lighting.giveShadows(court, { isCasting: false, isReceiving: true });
    lighting.giveShadows(surround, { isCasting: false, isReceiving: true });
    lighting.giveShadows(net);
    for (const solid of stadium.solids) lighting.giveShadows(solid);
  }
  return stadium;
}

/** The ball: a fuzzy optic yellow, with its shadow on the court below it. */
export function ballLook() {
  // A bright optic yellow that glows a little on its own, so it reads against the blue court, the crowd and the sky.
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.radiusM, 18, 14), new THREE.MeshStandardMaterial({ color: "#e6ff3c", emissive: "#b8d21a", emissiveIntensity: 0.45, roughness: 0.85 }));
  ball.castShadow = true;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL.radiusM * 1.3, 16), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  // A thin dark rim, turned to the camera each frame: the ball's outline, so it stands out against sky, crowd and court
  // alike without glowing.
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = glowCanvas.height = 64;
  const paint = glowCanvas.getContext("2d");
  paint.beginPath();
  paint.arc(32, 32, 27, 0, Math.PI * 2);
  paint.lineWidth = 6;
  paint.strokeStyle = "rgba(12, 20, 40, 0.75)";
  paint.stroke();
  const glowTexture = new THREE.CanvasTexture(glowCanvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(BALL.radiusM * 2, BALL.radiusM * 2), new THREE.MeshBasicMaterial({ map: glowTexture, transparent: true, depthWrite: false, toneMapped: false }));
  return { ball, shadow, glow };
}

/** Where the ball landed, shown for a moment: a ring on the court, white when in, red when out. */
export function markLook() {
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.11, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.y = 0.007;
  mark.visible = false;
  return mark;
}
