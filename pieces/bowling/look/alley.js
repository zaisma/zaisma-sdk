// The look, part one: the alley. Strike Night is a neighbourhood bowling alley in the mid 1980s on a Friday: maple
// lanes under rows of fluorescent tubes, walnut panelling with an orange and brown racing stripe, a loud carpet, curved
// vinyl settees, a CRT score monitor over every pair of lanes and a mural on the masking unit. Late in the game the
// house lights go down for the cosmic session: blacklight, a mirror ball, the arrows, pins and carpet glowing. Both are
// one room and one set of lights, mixed by nightShare (setNight). Everything about how the game looks is in this
// folder; the lane's physics and the rules never read it, so a game made from this template swaps the folder for its own.
//
// Coordinates are the lane's (lane.js): the foul line at z 0, the pins down -z, metres.
import * as THREE from "three";
import { BALL, LANE, PIN, PIN_SPOTS } from "../lane.js";

/** The lighting piece's settings for the room: no sun or sky, the lamps do it all; a warm, slightly filmic finish. */
export const ALLEY_LIGHTING = {
  timeOfDayHours: 0,
  dayLengthMin: 0,
  weather: "clear",
  weatherChangeDurationSec: 0,
  cloudsPct: 0,
  windStrengthPct: 0,
  starsEnabled: false,
  skyStrengthPct: 0,
  sunStrengthPct: 0,
  nightBrightnessPct: 4,
  shadeFloorPct: 6,
  exposurePct: 112,
  airEnabled: true,
  airThicknessPct: 3,
  airTintColor: "#3a2414",
  fogEnabled: false,
  groundFogPct: 0,
  lampHalosPct: 0,
  // Off under the house lights, where it hazes the pins; the cosmic session turns it on (setNight), where glow is the look.
  bloomLevel: "off",
  bloomStrengthPct: 28,
  bloomThresholdPct: 170,
  saturationPct: 112,
  contrastPct: 110,
  warmthPct: 20,
  vignettePct: 30,
  lightShaftsLevel: "off",
  eyeAdaptationEnabled: false,
};
/** The room's even light on its surfaces, as a share of their own colour, and its warm tint. */
const ROOM_LIGHT_SHARE_NUMBER = 0.18;
const ROOM_LIGHT_TINT = new THREE.Color("#ffe6c8");

/** How the picture's finish moves for the cosmic session: cooler, punchier, darker corners. */
/** How far into the cosmic session its glow (bloom) comes on. */
const NIGHT_BLOOM_FROM_SHARE_NUMBER = 0.3;
const NIGHT_FINISH = { warmthPct: -6, saturationPct: 128, contrastPct: 118, vignettePct: 42, bloomStrengthPct: 70, bloomThresholdPct: 120 };

/** How far apart the lanes stand, centre to centre, metres, and how many either side of the player's. */
export const LANE_PITCH_M = 1.83;
const SIDE_LANE_COUNT = 3;
const ROOM_HALF_WIDTH_M = LANE_PITCH_M * (SIDE_LANE_COUNT + 0.5) + 1.4;
const CEILING_M = 3.6;
/** Where the room ends behind the settees, and where the pit's back wall stands. */
const BACK_WALL_Z_M = 11;
const PIT_WALL_Z_M = -(LANE.lengthM + LANE.deckLengthM + 1.5);
/** The masking unit over the pins: where its front face stands, and its bottom and top edges. */
const MASKING_Z_M = -LANE.lengthM + 1.25;
const MASKING_BOTTOM_M = 1.0;
const MASKING_TOP_M = 2.6;
/** The score monitors: how high they hang and where along the approach. */
const MONITOR_Z_M = -1.8;
const MONITOR_HEIGHT_M = 2.95;
/** The mirror ball: where it hangs, how many spots of light it throws, how fast it turns. */
const MIRROR_BALL_M = { x: 0, y: 3.2, z: 3.4 };
const MIRROR_SPOT_COUNT = 140;
const MIRROR_TURNS_PER_SEC = 0.05;

/** The 80s colours of the room, the scoring screens and the shirts. */
export const PALETTE = { walnut: "#4a2c17", walnutDark: "#2c190c", orange: "#e8742a", rust: "#b8431f", mustard: "#e3a63a", cream: "#f2e3c2", teal: "#1f8a8a", brown: "#5a3418", vinyl: "#7a2420", screenGreen: "#5dff8a", uvPink: "#ff3dd6", uvGreen: "#b6ff3a", uvViolet: "#7a3cff", uvYellow: "#fff23a" };

let seedNumber = 11;
const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);

function canvasOf(widthPx, heightPx) {
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
}
function textureOf(canvas, { repeatX = 1, repeatY = 1, isColor = true } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (isColor) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  return texture;
}

/** The lane's boards: 39 strips of maple, each its own shade; the approach a touch paler. */
function lanePicture() {
  const { canvas, context: drawingContext } = canvasOf(512, 4096);
  const boardPx = 512 / 39;
  for (let boardIndex = 0; boardIndex < 39; boardIndex += 1) {
    const shadeNumber = 0.84 + random() * 0.16;
    drawingContext.fillStyle = `rgb(${Math.round(226 * shadeNumber)}, ${Math.round(172 * shadeNumber)}, ${Math.round(108 * shadeNumber)})`;
    drawingContext.fillRect(boardIndex * boardPx, 0, boardPx + 1, 4096);
    for (let streakIndex = 0; streakIndex < 7; streakIndex += 1) {
      drawingContext.fillStyle = `rgba(120, 66, 24, ${0.04 + random() * 0.06})`;
      drawingContext.fillRect(boardIndex * boardPx + random() * boardPx, random() * 4096, 1, 200 + random() * 900);
    }
    drawingContext.fillStyle = "rgba(80, 45, 18, 0.3)";
    drawingContext.fillRect(boardIndex * boardPx, 0, 1, 4096);
  }
  // The pin deck's end of the picture (its top) is the darker, worn maple of the deck.
  const deckShareNumber = LANE.deckLengthM / (LANE.lengthM + LANE.deckLengthM + LANE.approachLengthM);
  drawingContext.fillStyle = "rgba(90, 50, 20, 0.18)";
  drawingContext.fillRect(0, 0, 512, 4096 * deckShareNumber);
  // The approach (its bottom) is paler.
  const approachShareNumber = LANE.approachLengthM / (LANE.lengthM + LANE.deckLengthM + LANE.approachLengthM);
  drawingContext.fillStyle = "rgba(255, 236, 200, 0.12)";
  drawingContext.fillRect(0, 4096 * (1 - approachShareNumber), 512, 4096 * approachShareNumber);
  return canvas;
}

/** The carpet: a loud 80s pattern of rust, mustard, teal and brown shapes on deep brown. Its glow map is the confetti under blacklight. */
function carpetPictures() {
  const sizePx = 512;
  const base = canvasOf(sizePx, sizePx);
  const glow = canvasOf(sizePx, sizePx);
  base.context.fillStyle = "#3a1c10";
  base.context.fillRect(0, 0, sizePx, sizePx);
  glow.context.fillStyle = "#000";
  glow.context.fillRect(0, 0, sizePx, sizePx);
  const colors = [PALETTE.rust, PALETTE.mustard, PALETTE.teal, "#6a2a14", PALETTE.orange];
  const glowColors = [PALETTE.uvPink, PALETTE.uvGreen, PALETTE.uvYellow, "#3ad8ff"];
  for (let shapeIndex = 0; shapeIndex < 120; shapeIndex += 1) {
    const xPx = random() * sizePx;
    const yPx = random() * sizePx;
    const color = colors[shapeIndex % colors.length];
    const glowColor = glowColors[shapeIndex % glowColors.length];
    const shapeKindIndex = shapeIndex % 4;
    const shapeSizePx = 10 + random() * 22;
    const angleRad = random() * Math.PI * 2;
    // Each shape drawn on both pictures, wrapped so the pattern tiles.
    for (const [drawingContext, fill] of [[base.context, color], [glow.context, glowColor]]) {
      for (const [offsetX, offsetY] of [[0, 0], [-sizePx, 0], [sizePx, 0], [0, -sizePx], [0, sizePx]]) {
        drawingContext.save();
        drawingContext.translate(xPx + offsetX, yPx + offsetY);
        drawingContext.rotate(angleRad);
        drawingContext.fillStyle = fill;
        drawingContext.strokeStyle = fill;
        drawingContext.lineWidth = 4;
        if (shapeKindIndex === 0) {
          drawingContext.beginPath();
          drawingContext.moveTo(0, -shapeSizePx);
          drawingContext.lineTo(shapeSizePx * 0.9, shapeSizePx * 0.6);
          drawingContext.lineTo(-shapeSizePx * 0.9, shapeSizePx * 0.6);
          drawingContext.closePath();
          drawingContext.fill();
        } else if (shapeKindIndex === 1) {
          drawingContext.beginPath();
          for (let stepIndex = 0; stepIndex <= 6; stepIndex += 1) drawingContext.lineTo(-shapeSizePx + stepIndex * (shapeSizePx / 3), stepIndex % 2 ? -shapeSizePx * 0.3 : shapeSizePx * 0.3);
          drawingContext.stroke();
        } else if (shapeKindIndex === 2) {
          drawingContext.beginPath();
          drawingContext.arc(0, 0, shapeSizePx * 0.45, 0, Math.PI * 2);
          drawingContext.lineWidth = 5;
          drawingContext.stroke();
        } else {
          drawingContext.fillRect(-shapeSizePx * 0.4, -shapeSizePx * 0.12, shapeSizePx * 0.8, shapeSizePx * 0.24);
        }
        drawingContext.restore();
      }
    }
  }
  return { base: base.canvas, glow: glow.canvas };
}

/** Walnut panelling: vertical boards with dark grooves and a little grain. */
function panellingPicture() {
  const { canvas, context: drawingContext } = canvasOf(512, 512);
  const boardPx = 64;
  for (let boardIndex = 0; boardIndex < 8; boardIndex += 1) {
    const shadeNumber = 0.82 + random() * 0.18;
    drawingContext.fillStyle = `rgb(${Math.round(92 * shadeNumber)}, ${Math.round(56 * shadeNumber)}, ${Math.round(30 * shadeNumber)})`;
    drawingContext.fillRect(boardIndex * boardPx, 0, boardPx, 512);
    for (let streakIndex = 0; streakIndex < 22; streakIndex += 1) {
      drawingContext.strokeStyle = `rgba(30, 14, 6, ${0.08 + random() * 0.14})`;
      drawingContext.lineWidth = 1 + random() * 2;
      drawingContext.beginPath();
      const xPx = boardIndex * boardPx + random() * boardPx;
      drawingContext.moveTo(xPx, 0);
      drawingContext.bezierCurveTo(xPx + (random() - 0.5) * 14, 170, xPx + (random() - 0.5) * 14, 340, xPx + (random() - 0.5) * 10, 512);
      drawingContext.stroke();
    }
    drawingContext.fillStyle = "#1a0c05";
    drawingContext.fillRect(boardIndex * boardPx, 0, 3, 512);
  }
  return canvas;
}

/** The racing stripe round the walls: orange, rust and mustard bands on cream. */
function stripePicture() {
  const { canvas, context: drawingContext } = canvasOf(16, 256);
  const bands = [[0, 40, PALETTE.cream], [40, 92, PALETTE.mustard], [92, 104, PALETTE.cream], [104, 156, PALETTE.orange], [156, 168, PALETTE.cream], [168, 220, PALETTE.rust], [220, 256, PALETTE.cream]];
  for (const [fromPx, toPx, color] of bands) {
    drawingContext.fillStyle = color;
    drawingContext.fillRect(0, fromPx, 16, toPx - fromPx);
  }
  return canvas;
}

/** The drop ceiling: cream tiles with a pinhole texture and a thin metal grid. */
function ceilingPicture() {
  const { canvas, context: drawingContext } = canvasOf(256, 256);
  drawingContext.fillStyle = "#e8dfcc";
  drawingContext.fillRect(0, 0, 256, 256);
  for (let holeIndex = 0; holeIndex < 900; holeIndex += 1) {
    drawingContext.fillStyle = `rgba(90, 80, 60, ${0.1 + random() * 0.2})`;
    drawingContext.fillRect(random() * 256, random() * 256, 1.5, 1.5);
  }
  drawingContext.fillStyle = "#b8ae98";
  drawingContext.fillRect(0, 0, 256, 5);
  drawingContext.fillRect(0, 0, 5, 256);
  return canvas;
}

/** The masking unit's mural: bold diagonal stripes in the house colours, a lane number over each lane, the alley's name. */
function maskingPicture(laneCount) {
  const widthPx = 4096;
  const heightPx = 512;
  const { canvas, context: drawingContext } = canvasOf(widthPx, heightPx);
  drawingContext.fillStyle = "#1c2a4a";
  drawingContext.fillRect(0, 0, widthPx, heightPx);
  const stripes = [PALETTE.cream, PALETTE.mustard, PALETTE.orange, PALETTE.rust, PALETTE.teal];
  for (let repeatIndex = -1; repeatIndex < 6; repeatIndex += 1) {
    stripes.forEach((color, stripeIndex) => {
      drawingContext.fillStyle = color;
      const startPx = repeatIndex * 900 + stripeIndex * 70;
      drawingContext.beginPath();
      drawingContext.moveTo(startPx, heightPx);
      drawingContext.lineTo(startPx + 56, heightPx);
      drawingContext.lineTo(startPx + 56 + 420, 0);
      drawingContext.lineTo(startPx + 420, 0);
      drawingContext.closePath();
      drawingContext.fill();
    });
  }
  // A dark band along the bottom where the lane numbers sit, like the real units.
  drawingContext.fillStyle = "#120c08";
  drawingContext.fillRect(0, heightPx - 96, widthPx, 96);
  drawingContext.font = "bold 72px 'Futura', 'Avenir Next', 'Trebuchet MS', sans-serif";
  drawingContext.textAlign = "center";
  drawingContext.textBaseline = "middle";
  for (let laneIndex = 0; laneIndex < laneCount; laneIndex += 1) {
    const xPx = ((laneIndex + 0.5) / laneCount) * widthPx;
    drawingContext.fillStyle = PALETTE.mustard;
    drawingContext.fillText(String(laneIndex + 9), xPx, heightPx - 48);
  }
  // The alley's name in a big italic over the middle lane.
  drawingContext.font = "italic bold 150px 'Futura', 'Avenir Next', 'Trebuchet MS', sans-serif";
  drawingContext.lineWidth = 14;
  drawingContext.strokeStyle = "#120c08";
  drawingContext.strokeText("Strike Night", widthPx / 2, 190);
  drawingContext.fillStyle = PALETTE.cream;
  drawingContext.fillText("Strike Night", widthPx / 2, 190);
  return canvas;
}

/** A poster for the walls: a block 80s league poster, drawn. */
function posterPicture(title, color) {
  const { canvas, context: drawingContext } = canvasOf(256, 360);
  drawingContext.fillStyle = PALETTE.cream;
  drawingContext.fillRect(0, 0, 256, 360);
  drawingContext.fillStyle = color;
  drawingContext.fillRect(14, 14, 228, 230);
  drawingContext.fillStyle = PALETTE.cream;
  for (const [xPx, yPx] of [[128, 70], [104, 120], [152, 120], [80, 170], [128, 170], [176, 170]]) {
    drawingContext.beginPath();
    drawingContext.ellipse(xPx, yPx, 13, 30, 0, 0, Math.PI * 2);
    drawingContext.fill();
  }
  drawingContext.fillStyle = "#2a1408";
  drawingContext.font = "bold 40px 'Futura', 'Avenir Next', sans-serif";
  drawingContext.textAlign = "center";
  drawingContext.fillText(title, 128, 296);
  drawingContext.font = "22px 'Futura', 'Avenir Next', sans-serif";
  drawingContext.fillText("Fridays at 7", 128, 330);
  return canvas;
}

/** A gutter: a shallow channel open at the top, as a strip bent through half an ellipse, running lengthM along -z. */
function channelGeometry(widthM, depthM, lengthM) {
  const stepCount = 14;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indexes = [];
  for (let stepIndex = 0; stepIndex <= stepCount; stepIndex += 1) {
    const angleRad = Math.PI + (stepIndex / stepCount) * Math.PI;
    const xM = Math.cos(angleRad) * widthM / 2;
    const yM = Math.sin(angleRad) * depthM;
    const normal = new THREE.Vector3(-Math.cos(angleRad) / (widthM / 2), -Math.sin(angleRad) / depthM, 0).normalize();
    for (const zM of [0, -lengthM]) {
      positions.push(xM, yM, zM);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(stepIndex / stepCount, -zM);
    }
  }
  for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) {
    const vertexIndex = stepIndex * 2;
    indexes.push(vertexIndex, vertexIndex + 2, vertexIndex + 1, vertexIndex + 1, vertexIndex + 2, vertexIndex + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indexes);
  return geometry;
}

/**
 * A pin's shape, turned smooth from its profile, its picture's v running up its height so the red necks sit where they
 * should: stepCount rings up its height and sideCount sides round. The player's own pins are seen close; the other
 * lanes' are far, and take fewer.
 */
export function pinGeometry({ stepCount = 22, sideCount = 18 } = {}) {
  const points = [];
  const profile = PIN.profileM;
  for (let stepIndex = 0; stepIndex <= stepCount; stepIndex += 1) {
    const heightM = (stepIndex / stepCount) * PIN.heightM;
    let lowerIndex = 0;
    while (lowerIndex < profile.length - 2 && profile[lowerIndex + 1][1] < heightM) lowerIndex += 1;
    const [lowRadiusM, lowHeightM] = profile[lowerIndex];
    const [highRadiusM, highHeightM] = profile[lowerIndex + 1];
    const heightShareNumber = Math.max(0, Math.min(1, (heightM - lowHeightM) / Math.max(1e-6, highHeightM - lowHeightM)));
    const easedShareNumber = heightShareNumber * heightShareNumber * (3 - 2 * heightShareNumber);
    points.push(new THREE.Vector2(lowRadiusM + (highRadiusM - lowRadiusM) * easedShareNumber, heightM));
  }
  points[points.length - 1].x = 0.0001;
  // The base, closed: from the middle out to the rim, the rim twice so the base's edge stays sharp.
  points.unshift(new THREE.Vector2(0.0001, 0), new THREE.Vector2(points[0].x, 0));
  const geometry = new THREE.LatheGeometry(points, sideCount);
  geometry.computeVertexNormals();
  return geometry;
}

function pinPicture() {
  const { canvas, context: drawingContext } = canvasOf(16, 512);
  drawingContext.fillStyle = "#f6f3ee";
  drawingContext.fillRect(0, 0, 16, 512);
  const stripe = (fromM, toM) => drawingContext.fillRect(0, 512 * (1 - toM / PIN.heightM), 16, 512 * ((toM - fromM) / PIN.heightM));
  drawingContext.fillStyle = "#c4161c";
  stripe(0.252, 0.262);
  stripe(0.27, 0.28);
  return canvas;
}

/** The pins' material and shape, shared by every pin drawn. Under blacklight their white glows. */
export function pinLook() {
  const picture = textureOf(pinPicture());
  picture.wrapS = picture.wrapT = THREE.ClampToEdgeWrapping;
  return { geometry: pinGeometry(), material: new THREE.MeshStandardMaterial({ map: picture, emissiveMap: picture, emissive: new THREE.Color("#c8fff0"), emissiveIntensity: 0, roughness: 0.25, metalness: 0 }) };
}

/** A ball's picture: marbled swirls in its colours, and its three finger holes. */
function ballPicture(mainColor, swirlColor) {
  const { canvas, context: drawingContext } = canvasOf(512, 256);
  drawingContext.fillStyle = mainColor;
  drawingContext.fillRect(0, 0, 512, 256);
  for (let swirlIndex = 0; swirlIndex < 70; swirlIndex += 1) {
    drawingContext.strokeStyle = swirlColor;
    drawingContext.globalAlpha = 0.12 + random() * 0.3;
    drawingContext.lineWidth = 2 + random() * 9;
    drawingContext.beginPath();
    let xPx = random() * 512;
    let yPx = random() * 256;
    drawingContext.moveTo(xPx, yPx);
    for (let stepIndex = 0; stepIndex < 6; stepIndex += 1) {
      const nextX = xPx + (random() - 0.5) * 140;
      const nextY = yPx + (random() - 0.5) * 70;
      drawingContext.quadraticCurveTo(xPx + (random() - 0.5) * 90, yPx + (random() - 0.5) * 60, nextX, nextY);
      xPx = nextX;
      yPx = nextY;
    }
    drawingContext.stroke();
  }
  drawingContext.globalAlpha = 1;
  drawingContext.fillStyle = "#07070a";
  for (const [xPx, yPx, radiusPx] of [[248, 70, 11], [272, 70, 11], [260, 118, 13]]) {
    drawingContext.beginPath();
    drawingContext.ellipse(xPx, yPx, radiusPx * 0.55, radiusPx, 0, 0, Math.PI * 2);
    drawingContext.fill();
  }
  return canvas;
}

/** Every ball's material, so the cosmic session can make them glow from within, and how much they glow now (a ball made later starts there). */
const ballMaterials = [];
let ballGlowNumber = 0.18;
/** A ball in a bowler's colours. */
export function ballObject(mainColor, swirlColor) {
  const picture = textureOf(ballPicture(mainColor, swirlColor));
  const material = new THREE.MeshStandardMaterial({ map: picture, emissiveMap: picture, emissive: new THREE.Color("#ffffff"), emissiveIntensity: ballGlowNumber, roughness: 0.1, metalness: 0.05 });
  ballMaterials.push(material);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.radiusM, 24, 16), material);
  ball.castShadow = true;
  return ball;
}

/** Marks on the lane, as their own thin meshes so they stay crisp: the foul line, the dots and the arrows. They glow under blacklight. */
function laneMarks(markMaterial, xM) {
  const marks = new THREE.Group();
  marks.position.x = xM;
  const foul = new THREE.Mesh(new THREE.PlaneGeometry(LANE.halfWidthM * 2, 0.025), new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.4 }));
  foul.rotation.x = -Math.PI / 2;
  foul.position.set(0, 0.0015, 0);
  marks.add(foul);
  const boardM = (LANE.halfWidthM * 2) / 39;
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.17);
  arrowShape.lineTo(-0.017, 0);
  arrowShape.lineTo(0.017, 0);
  const arrowGeometry = new THREE.ShapeGeometry(arrowShape);
  for (const boardFromRightNumber of [5, 10, 15, 20, 25, 30, 35]) {
    const arrow = new THREE.Mesh(arrowGeometry, markMaterial);
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(LANE.halfWidthM - boardFromRightNumber * boardM, 0.0015, -(3.7 + (20 - Math.abs(boardFromRightNumber - 20)) * 0.06));
    marks.add(arrow);
  }
  const dotGeometry = new THREE.CircleGeometry(0.011, 12);
  for (const [boardFromRightNumber, zM] of [[3, -2.1], [5, -2.1], [8, -2.1], [11, -2.1], [14, -2.1], [25, -2.1], [28, -2.1], [31, -2.1], [34, -2.1], [36, -2.1], [5, 1.0], [10, 1.0], [15, 1.0], [20, 1.0], [25, 1.0], [30, 1.0], [35, 1.0], [10, 3.5], [20, 3.5], [30, 3.5]]) {
    const dot = new THREE.Mesh(dotGeometry, markMaterial);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(LANE.halfWidthM - boardFromRightNumber * boardM, 0.0015, zM);
    marks.add(dot);
  }
  return marks;
}

/** One lane's wood, gutters, kickbacks and pit, at xM across the room. */
function laneObject(materials, xM) {
  const lane = new THREE.Group();
  lane.position.x = xM;
  const playLengthM = LANE.lengthM + LANE.deckLengthM;
  const wood = new THREE.Mesh(new THREE.PlaneGeometry(LANE.halfWidthM * 2, playLengthM + LANE.approachLengthM), materials.lane);
  wood.rotation.x = -Math.PI / 2;
  wood.position.z = (LANE.approachLengthM - playLengthM) / 2;
  lane.add(wood);
  const channel = channelGeometry(LANE.gutterWidthM, LANE.gutterDepthM, playLengthM);
  for (const sideNumber of [-1, 1]) {
    const gutter = new THREE.Mesh(channel, materials.gutter);
    gutter.position.set(sideNumber * (LANE.halfWidthM + LANE.gutterWidthM / 2), 0, 0);
    lane.add(gutter);
    // The capping between this lane's gutter and the next: a low rounded rail.
    const cappingWidthM = LANE_PITCH_M / 2 - LANE.halfWidthM - LANE.gutterWidthM;
    const capping = new THREE.Mesh(new THREE.BoxGeometry(cappingWidthM, 0.05, playLengthM), materials.capping);
    capping.position.set(sideNumber * (LANE.halfWidthM + LANE.gutterWidthM + cappingWidthM / 2), 0.012, -playLengthM / 2);
    lane.add(capping);
    // Where the approach runs either side of the gutters: the same maple, level with the lane.
    const approachSide = new THREE.Mesh(new THREE.PlaneGeometry(cappingWidthM + LANE.gutterWidthM, LANE.approachLengthM), materials.approach);
    approachSide.rotation.x = -Math.PI / 2;
    approachSide.position.set(sideNumber * (LANE.halfWidthM + (cappingWidthM + LANE.gutterWidthM) / 2), 0, LANE.approachLengthM / 2);
    lane.add(approachSide);
  }
  // The pit behind the deck, its dark curtain, and the kickbacks the pins fly off.
  const pit = new THREE.Mesh(new THREE.BoxGeometry(LANE_PITCH_M, 0.02, 1.4), materials.pit);
  pit.position.set(0, -LANE.pitDepthM, -playLengthM - 0.7);
  lane.add(pit);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(LANE_PITCH_M, MASKING_BOTTOM_M + 0.6), materials.curtain);
  curtain.position.set(0, (MASKING_BOTTOM_M + 0.6) / 2 - LANE.pitDepthM, -playLengthM - 1.35);
  lane.add(curtain);
  for (const sideNumber of [-1, 1]) {
    const kickback = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.75, 2.6), materials.kickback);
    kickback.position.set(sideNumber * (LANE.halfWidthM + LANE.gutterWidthM + 0.04), 0.32, -LANE.lengthM - 0.5);
    lane.add(kickback);
  }
  return lane;
}

/** A ball return between two lanes: the hood the balls come up through and the rack they wait on, in 80s plastic. */
function ballReturnObject(materials, xM) {
  const unit = new THREE.Group();
  unit.position.set(xM, 0, 2.7);
  const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.7, 6, 18), materials.returnHood);
  hood.rotation.x = Math.PI / 2;
  hood.position.set(0, 0.36, -0.4);
  hood.scale.set(1, 1, 0.9);
  unit.add(hood);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 1.05), materials.returnStripe);
  stripe.position.set(0, 0.42, -0.4);
  unit.add(stripe);
  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 1.3), materials.chrome);
  rack.position.set(0, 0.56, 0.55);
  unit.add(rack);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 1.4), materials.returnHood);
  base.position.set(0, 0.25, 0.55);
  unit.add(base);
  const houseColors = [["#1d3a9e", "#8fb4ff"], ["#9e1d3a", "#ffb0c0"], ["#127a6a", "#8ff0d8"], ["#d9881a", "#ffe0a0"], ["#3a1d6e", "#c9a0ff"]];
  houseColors.forEach(([mainColor, swirlColor], rackIndex) => {
    const houseBall = ballObject(mainColor, swirlColor);
    houseBall.position.set(0, 0.73, 0.05 + rackIndex * 0.235);
    houseBall.rotation.set(rackIndex * 0.7, rackIndex * 1.3, 0);
    unit.add(houseBall);
  });
  return unit;
}

/** The settees: how far behind the foul line, how many seats round each curve, its radius and how far it bends, radians. */
const SETTEE_Z_M = 7.0;
const SETTEE_SEAT_COUNT = 7;
const SETTEE_RADIUS_M = 2.2;
const SETTEE_BEND_RAD = 1.6;
/** The player's settee, behind their lane and the next. */
const OWN_SETTEE_X_M = -LANE_PITCH_M * 0.5;
const seatAngleOf = (seatIndex) => ((seatIndex - (SETTEE_SEAT_COUNT - 1) / 2) / SETTEE_SEAT_COUNT) * SETTEE_BEND_RAD;
/** The seats of the player's settee: where each one's middle is on the cushion, and which way someone on it faces. */
export const SETTEE_SEATS = Array.from({ length: SETTEE_SEAT_COUNT }, (_, seatIndex) => {
  const angleRad = seatAngleOf(seatIndex);
  return { positionM: { x: OWN_SETTEE_X_M + Math.sin(angleRad) * SETTEE_RADIUS_M, y: 0.45, z: SETTEE_Z_M + Math.cos(angleRad) * SETTEE_RADIUS_M - SETTEE_RADIUS_M }, turnRad: Math.PI + angleRad };
});

/** A curved vinyl settee facing the lanes, its seat, back and chrome trim, with a little table in front. */
function setteeObject(materials, xM) {
  const settee = new THREE.Group();
  settee.position.set(xM, 0, SETTEE_Z_M);
  const segmentCount = SETTEE_SEAT_COUNT;
  const radiusM = SETTEE_RADIUS_M;
  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const angleRad = seatAngleOf(segmentIndex);
    const piece = new THREE.Group();
    piece.position.set(Math.sin(angleRad) * radiusM, 0, Math.cos(angleRad) * radiusM - radiusM);
    piece.rotation.y = angleRad;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.6), materials.vinyl);
    seat.position.set(0, 0.36, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.62, 0.16), materials.vinyl);
    back.position.set(0, 0.68, 0.3);
    back.rotation.x = -0.12;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.27, 0.56), materials.chrome);
    plinth.position.set(0, 0.135, 0);
    piece.add(seat, back, plinth);
    settee.add(piece);
  }
  const table = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 24), materials.tableTop);
  table.position.set(0, 0.5, -1.15);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.12, 0.5, 12), materials.chrome);
  leg.position.set(0, 0.25, -1.15);
  settee.add(table, leg);
  // Two paper cups on the table.
  for (const [offsetX, color] of [[-0.1, PALETTE.rust], [0.12, PALETTE.teal]]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.13, 14), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    cup.position.set(offsetX, 0.585, -1.12);
    settee.add(cup);
  }
  return settee;
}

/** An arcade cabinet of the alley's own: a tall box with a glowing screen and marquee. */
function arcadeObject(materials, screenMaterial) {
  const cabinet = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.75), materials.cabinet);
  body.position.y = 0.9;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.4), screenMaterial);
  screen.position.set(0, 1.32, -0.38);
  screen.rotation.y = Math.PI;
  screen.rotation.x = 0.2;
  const marquee = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.1), new THREE.MeshStandardMaterial({ color: PALETTE.orange, emissive: PALETTE.orange, emissiveIntensity: 1.2 }));
  marquee.position.set(0, 1.72, -0.36);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.3), materials.cabinet);
  panel.position.set(0, 0.98, -0.5);
  panel.rotation.x = 0.3;
  cabinet.add(body, screen, marquee, panel);
  return cabinet;
}

/** The arcade's screen: blocky shapes on black, redrawn now and then so it looks alive. */
function arcadePicture(canvas, timeSec) {
  const drawingContext = canvas.getContext("2d");
  drawingContext.fillStyle = "#04030a";
  drawingContext.fillRect(0, 0, 128, 96);
  const colors = ["#ff4040", "#ffd23a", "#40c8ff", "#39ff14"];
  for (let rowIndex = 0; rowIndex < 3; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < 6; columnIndex += 1) {
      drawingContext.fillStyle = colors[rowIndex];
      const xPx = 14 + columnIndex * 17 + Math.round(Math.sin(timeSec * 1.4) * 8);
      drawingContext.fillRect(xPx, 14 + rowIndex * 14, 10, 7);
    }
  }
  drawingContext.fillStyle = "#39ff14";
  drawingContext.fillRect(58 + Math.round(Math.sin(timeSec * 2.2) * 40), 82, 12, 6);
}

/**
 * The score monitor's screen, where the game draws the scores and its strike cartoon: a 512 by 384 picture shown on
 * the CRT over the player's lane (and copied to the others, so the room shows the game going on).
 */
function createMonitorScreen() {
  const { canvas, context: drawingContext } = canvasOf(512, 384);
  drawingContext.fillStyle = "#02160c";
  drawingContext.fillRect(0, 0, 512, 384);
  const texture = textureOf(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.MeshStandardMaterial({ color: "#000000", emissive: new THREE.Color("#ffffff"), emissiveMap: texture, emissiveIntensity: 1.1, roughness: 0.55 });
  return { canvas, context: drawingContext, texture, material, show: () => (texture.needsUpdate = true) };
}

/** A CRT score monitor as it hung in the 80s: a deep beige box, a curved dark screen, hung on a pole from the ceiling. */
function monitorObject(materials, screenMaterial) {
  const monitor = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.7, 0.62), materials.monitorCase);
  box.position.z = -0.28;
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.68, 0.04), materials.monitorBezel);
  bezel.position.z = 0.02;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.555), screenMaterial);
  screen.position.z = 0.045;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, CEILING_M - MONITOR_HEIGHT_M), materials.chrome);
  pole.position.set(0, (CEILING_M - MONITOR_HEIGHT_M) / 2 + 0.3, -0.28);
  monitor.add(box, bezel, screen, pole);
  return monitor;
}

/** The fluorescent tube fixture: a white housing with a glowing diffuser. */
function tubeObject(materials, tubeMaterial) {
  const fixture = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 1.25), materials.fixture);
  const diffuser = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 1.18), tubeMaterial);
  diffuser.rotation.x = Math.PI / 2;
  diffuser.position.y = -0.031;
  fixture.add(housing, diffuser);
  return fixture;
}

/** A neon sign: words drawn glowing on a dark panel, for the back wall. */
function neonSignPicture(words, color) {
  const { canvas, context: drawingContext } = canvasOf(1024, 256);
  drawingContext.fillStyle = "#000";
  drawingContext.fillRect(0, 0, 1024, 256);
  drawingContext.font = "italic 150px 'Brush Script MT', 'Snell Roundhand', 'Segoe Script', cursive";
  drawingContext.textAlign = "center";
  drawingContext.textBaseline = "middle";
  drawingContext.shadowColor = color;
  drawingContext.shadowBlur = 26;
  drawingContext.lineWidth = 9;
  drawingContext.strokeStyle = color;
  drawingContext.strokeText(words, 512, 128);
  drawingContext.shadowBlur = 0;
  drawingContext.lineWidth = 3;
  drawingContext.strokeStyle = "#fff6fb";
  drawingContext.strokeText(words, 512, 128);
  return canvas;
}

const mix = (from, to, share) => from + (to - from) * share;

/**
 * Builds the alley into scene, lit through lighting (the lighting piece). Answers { pinLook, monitor, setNight, update }:
 * the pins' shape for the lane's own pins; the score monitor's screen to draw on; setNight(share) mixes the league
 * night (0) into the cosmic session (1); update(deltaSec, camera) runs the mirror ball and the arcade.
 */
export function buildAlley({ scene, lighting }) {
  scene.background = new THREE.Color("#0b0705");
  lighting.settings.set(ALLEY_LIGHTING);

  const laneTexture = textureOf(lanePicture());
  laneTexture.wrapS = laneTexture.wrapT = THREE.ClampToEdgeWrapping;
  laneTexture.anisotropy = 16;
  const approachTexture = textureOf(lanePicture());
  const carpet = carpetPictures();
  const carpetTexture = textureOf(carpet.base, { repeatX: ROOM_HALF_WIDTH_M, repeatY: 4 });
  const carpetGlowTexture = textureOf(carpet.glow, { repeatX: ROOM_HALF_WIDTH_M, repeatY: 4 });
  const roomLengthM = BACK_WALL_Z_M - PIT_WALL_Z_M;
  const panelTexture = textureOf(panellingPicture(), { repeatX: roomLengthM / 2.2, repeatY: 1 });
  const backPanelTexture = textureOf(panellingPicture(), { repeatX: (ROOM_HALF_WIDTH_M * 2) / 2.2, repeatY: 1 });
  const stripeTexture = textureOf(stripePicture());
  const ceilingTexture = textureOf(ceilingPicture(), { repeatX: ROOM_HALF_WIDTH_M * 2 / 0.6, repeatY: roomLengthM / 0.6 });
  const laneCount = SIDE_LANE_COUNT * 2 + 1;
  const maskingTexture = textureOf(maskingPicture(laneCount));
  maskingTexture.wrapS = maskingTexture.wrapT = THREE.ClampToEdgeWrapping;

  const materials = {
    lane: new THREE.MeshStandardMaterial({ map: laneTexture, roughness: 0.12, metalness: 0.02 }),
    approach: new THREE.MeshStandardMaterial({ map: approachTexture, roughness: 0.2, metalness: 0.02 }),
    gutter: new THREE.MeshStandardMaterial({ color: "#2a2c30", roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }),
    capping: new THREE.MeshStandardMaterial({ color: "#3a2414", roughness: 0.4 }),
    pit: new THREE.MeshStandardMaterial({ color: "#050403", roughness: 1 }),
    curtain: new THREE.MeshStandardMaterial({ color: "#0c0806", roughness: 1 }),
    kickback: new THREE.MeshStandardMaterial({ color: "#1a120c", roughness: 0.8 }),
    masking: new THREE.MeshStandardMaterial({ map: maskingTexture, emissiveMap: maskingTexture, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.7 }),
    maskingBody: new THREE.MeshStandardMaterial({ color: "#120c08", roughness: 0.8 }),
    carpet: new THREE.MeshStandardMaterial({ map: carpetTexture, emissiveMap: carpetGlowTexture, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0, roughness: 0.95 }),
    panel: new THREE.MeshStandardMaterial({ map: panelTexture, roughness: 0.55 }),
    backPanel: new THREE.MeshStandardMaterial({ map: backPanelTexture, roughness: 0.55 }),
    stripe: new THREE.MeshStandardMaterial({ map: stripeTexture, roughness: 0.6 }),
    ceiling: new THREE.MeshStandardMaterial({ map: ceilingTexture, roughness: 0.9 }),
    fixture: new THREE.MeshStandardMaterial({ color: "#d8d2c4", roughness: 0.5 }),
    returnHood: new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: 0.3, metalness: 0.1 }),
    returnStripe: new THREE.MeshStandardMaterial({ color: PALETTE.orange, roughness: 0.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#c8c8cc", roughness: 0.18, metalness: 0.95 }),
    vinyl: new THREE.MeshStandardMaterial({ color: PALETTE.vinyl, roughness: 0.35, metalness: 0.05 }),
    tableTop: new THREE.MeshStandardMaterial({ color: "#d9cdb0", roughness: 0.4 }),
    cabinet: new THREE.MeshStandardMaterial({ color: "#1a1a2a", roughness: 0.5 }),
    monitorCase: new THREE.MeshStandardMaterial({ color: "#cfc4a8", roughness: 0.55 }),
    monitorBezel: new THREE.MeshStandardMaterial({ color: "#1a1814", roughness: 0.6 }),
    marks: new THREE.MeshStandardMaterial({ color: "#5a2a12", emissive: new THREE.Color(PALETTE.uvGreen), emissiveIntensity: 0, roughness: 0.3 }),
  };
  const tubeMaterial = new THREE.MeshStandardMaterial({ color: "#000000", emissive: new THREE.Color("#fff3dc"), emissiveIntensity: 1.0 });
  const level = new THREE.Group();

  for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) {
    level.add(laneObject(materials, laneIndex * LANE_PITCH_M));
    level.add(laneMarks(materials.marks, laneIndex * LANE_PITCH_M));
  }
  // A ball return between each pair of lanes, the player's on their left.
  for (const xM of [-LANE_PITCH_M * 2.5, -LANE_PITCH_M * 0.5, LANE_PITCH_M * 1.5]) level.add(ballReturnObject(materials, xM));

  // The masking unit: its mural face over every lane, and its dark body back to the pit wall.
  const maskingWidthM = LANE_PITCH_M * laneCount;
  const masking = new THREE.Mesh(new THREE.PlaneGeometry(maskingWidthM, MASKING_TOP_M - MASKING_BOTTOM_M), materials.masking);
  masking.position.set(0, (MASKING_TOP_M + MASKING_BOTTOM_M) / 2, MASKING_Z_M);
  level.add(masking);
  const maskingBody = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF_WIDTH_M * 2, CEILING_M - MASKING_BOTTOM_M, MASKING_Z_M - PIT_WALL_Z_M), materials.maskingBody);
  maskingBody.position.set(0, (CEILING_M + MASKING_BOTTOM_M) / 2, (MASKING_Z_M + PIT_WALL_Z_M) / 2 - 0.01);
  level.add(maskingBody);

  // The floor: carpet behind the approach and down the side walkways, a dark base under the lanes for the gutters.
  const lanesHalfWidthM = LANE_PITCH_M * (SIDE_LANE_COUNT + 0.5);
  const behindLengthM = BACK_WALL_Z_M - LANE.approachLengthM;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, behindLengthM), materials.carpet);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.004, LANE.approachLengthM + behindLengthM / 2);
  level.add(floor);
  for (const sideNumber of [-1, 1]) {
    const walkwayWidthM = ROOM_HALF_WIDTH_M - lanesHalfWidthM;
    const walkway = new THREE.Mesh(new THREE.PlaneGeometry(walkwayWidthM, LANE.approachLengthM - MASKING_Z_M), materials.carpet);
    walkway.rotation.x = -Math.PI / 2;
    walkway.position.set(sideNumber * (lanesHalfWidthM + walkwayWidthM / 2), -0.004, (LANE.approachLengthM + MASKING_Z_M) / 2);
    level.add(walkway);
  }
  const base = new THREE.Mesh(new THREE.PlaneGeometry(lanesHalfWidthM * 2, LANE.approachLengthM - PIT_WALL_Z_M), materials.pit);
  base.rotation.x = -Math.PI / 2;
  base.position.set(0, -LANE.gutterDepthM - 0.03, (LANE.approachLengthM + PIT_WALL_Z_M) / 2);
  level.add(base);

  // The walls: walnut panelling to the ceiling, the racing stripe round the room at shoulder height.
  for (const sideNumber of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(roomLengthM, CEILING_M), materials.panel);
    wall.rotation.y = -sideNumber * Math.PI / 2;
    wall.position.set(sideNumber * ROOM_HALF_WIDTH_M, CEILING_M / 2, (BACK_WALL_Z_M + PIT_WALL_Z_M) / 2);
    level.add(wall);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(roomLengthM, 0.42), materials.stripe);
    stripe.rotation.y = -sideNumber * Math.PI / 2;
    stripe.position.set(sideNumber * (ROOM_HALF_WIDTH_M - 0.01), 1.55, (BACK_WALL_Z_M + PIT_WALL_Z_M) / 2);
    level.add(stripe);
    // Posters down the side walls.
    [["League", PALETTE.teal, 2.5], ["Strikes", PALETTE.rust, -4], ["Bowl", PALETTE.orange, -10]].forEach(([title, color, zM]) => {
      const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.98), new THREE.MeshStandardMaterial({ map: textureOf(posterPicture(title, color)), roughness: 0.6 }));
      poster.rotation.y = -sideNumber * Math.PI / 2;
      poster.position.set(sideNumber * (ROOM_HALF_WIDTH_M - 0.02), 2.4, zM + (sideNumber > 0 ? 1.2 : 0));
      level.add(poster);
    });
  }
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, CEILING_M), materials.backPanel);
  backWall.rotation.y = Math.PI;
  backWall.position.set(0, CEILING_M / 2, BACK_WALL_Z_M);
  level.add(backWall);
  const backStripe = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, 0.42), materials.stripe);
  backStripe.rotation.y = Math.PI;
  backStripe.position.set(0, 1.55, BACK_WALL_Z_M - 0.01);
  level.add(backStripe);
  const pitWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, CEILING_M + 1), materials.curtain);
  pitWall.position.set(0, CEILING_M / 2 - 0.5, PIT_WALL_Z_M);
  level.add(pitWall);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, roomLengthM), materials.ceiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, CEILING_M, (BACK_WALL_Z_M + PIT_WALL_Z_M) / 2);
  level.add(ceiling);

  // The neon sign on the back wall: the alley's name in pink script.
  const signTexture = textureOf(neonSignPicture("Strike Night", "#ff4fa8"));
  signTexture.wrapS = signTexture.wrapT = THREE.ClampToEdgeWrapping;
  const signMaterial = new THREE.MeshStandardMaterial({ color: "#000", emissive: new THREE.Color("#ffffff"), emissiveMap: signTexture, emissiveIntensity: 1.6, transparent: true, alphaMap: signTexture });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), signMaterial);
  sign.rotation.y = Math.PI;
  sign.position.set(-2.2, 2.65, BACK_WALL_Z_M - 0.03);
  level.add(sign);

  // Settees behind each pair of lanes, and the arcade in the back corner.
  for (const xM of [-LANE_PITCH_M * 2.5, OWN_SETTEE_X_M, LANE_PITCH_M * 1.5]) level.add(setteeObject(materials, xM));
  const arcadeCanvas = canvasOf(128, 96).canvas;
  const arcadeTexture = textureOf(arcadeCanvas);
  arcadeTexture.wrapS = arcadeTexture.wrapT = THREE.ClampToEdgeWrapping;
  const arcadeScreen = new THREE.MeshStandardMaterial({ color: "#000", emissive: new THREE.Color("#ffffff"), emissiveMap: arcadeTexture, emissiveIntensity: 1.4 });
  const arcade = arcadeObject(materials, arcadeScreen);
  arcade.position.set(ROOM_HALF_WIDTH_M - 0.6, 0, BACK_WALL_Z_M - 0.7);
  level.add(arcade);
  const arcadeTwo = arcadeObject(materials, arcadeScreen);
  arcadeTwo.position.set(ROOM_HALF_WIDTH_M - 1.4, 0, BACK_WALL_Z_M - 0.7);
  level.add(arcadeTwo);

  // The score monitors: one over each pair of lanes, the player's straight over their approach.
  const monitorScreen = createMonitorScreen();
  for (const xM of [-LANE_PITCH_M * 2.5, -LANE_PITCH_M * 0.5, LANE_PITCH_M * 1.5]) {
    const monitor = monitorObject(materials, monitorScreen.material);
    monitor.position.set(xM, MONITOR_HEIGHT_M, MONITOR_Z_M);
    monitor.rotation.x = -0.22;
    level.add(monitor);
  }

  // The fluorescent tubes in rows over every lane, and the light they give.
  const tubes = new THREE.Group();
  const tubeRowsZM = [3.4, 0.4, -2.8, -6.2, -9.6, -13];
  for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) {
    for (const zM of tubeRowsZM) {
      const tube = tubeObject(materials, tubeMaterial);
      tube.position.set(laneIndex * LANE_PITCH_M, CEILING_M - 0.04, zM);
      tubes.add(tube);
    }
    for (const zM of [6.2, 8.8]) {
      const tube = tubeObject(materials, tubeMaterial);
      tube.position.set(laneIndex * LANE_PITCH_M, CEILING_M - 0.04, zM);
      tube.rotation.y = Math.PI / 2;
      tubes.add(tube);
    }
  }
  level.add(tubes);

  // The mirror ball, for the cosmic session, and the spots of light it throws round the room.
  const mirrorBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 2), new THREE.MeshStandardMaterial({ color: "#d8d8e0", roughness: 0.08, metalness: 1, flatShading: true }));
  mirrorBall.position.set(MIRROR_BALL_M.x, MIRROR_BALL_M.y, MIRROR_BALL_M.z);
  const mirrorWire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, CEILING_M - MIRROR_BALL_M.y), materials.chrome);
  mirrorWire.position.set(MIRROR_BALL_M.x, (CEILING_M + MIRROR_BALL_M.y) / 2 + 0.11, MIRROR_BALL_M.z);
  level.add(mirrorBall, mirrorWire);
  const spotMaterial = new THREE.MeshStandardMaterial({ color: "#000", emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0, transparent: true, opacity: 0.9, depthWrite: false });
  const spots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 10), spotMaterial, MIRROR_SPOT_COUNT);
  spots.frustumCulled = false;
  spots.userData.canCastShadow = false;
  const spotWays = Array.from({ length: MIRROR_SPOT_COUNT }, () => {
    const upM = random() * 2 - 1;
    const turnRad = random() * Math.PI * 2;
    const flatM = Math.sqrt(1 - upM * upM);
    return new THREE.Vector3(Math.cos(turnRad) * flatM, upM * 0.8, Math.sin(turnRad) * flatM).normalize();
  });
  level.add(spots);

  level.traverse((part) => {
    if (part.isMesh) part.receiveShadow = true;
  });
  scene.add(level);
  // The room's even tube light, given to its surfaces as a faint light of their own: a lamp that reached the whole
  // room would cost every pixel, this costs nothing. Surfaces that glow on their own already keep their glow.
  /** How far into the cosmic session the lights are, 0 to 1 (-1 before the first setNight). */
  let nightShareNumber = -1;
  const roomLitMaterials = new Set();
  /** Gives object's surfaces the room's even light (people, held balls: anything the game adds to the room). */
  function giveRoomLight(object) {
    object.traverse((objectPart) => {
      for (const material of [objectPart.material].flat()) {
        // A surface coloured per corner (people's clothes and hair) can't take it: its glow would ignore the colours.
        if (!material?.isMeshStandardMaterial || material.vertexColors || material.emissive.getHex() !== 0 || material.transparent || roomLitMaterials.has(material)) continue;
        material.emissive.copy(material.color).multiply(ROOM_LIGHT_TINT);
        material.emissiveMap = material.map;
        material.emissiveIntensity = ROOM_LIGHT_SHARE_NUMBER * (nightShareNumber > 0 ? 0.04 + (1 - nightShareNumber) * 0.96 : 1);
        material.needsUpdate = true;
        roomLitMaterials.add(material);
      }
    });
  }
  giveRoomLight(level);
  lighting.giveShadows(level);

  // Racked pins on the lanes either side, never touched.
  const look = pinLook();
  const sidePinCount = SIDE_LANE_COUNT * 2 * PIN_SPOTS.length;
  const sidePins = new THREE.InstancedMesh(pinGeometry({ stepCount: 12, sideCount: 10 }), look.material, sidePinCount);
  const placing = new THREE.Matrix4();
  let pinNumber = 0;
  for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) {
    if (laneIndex === 0) continue;
    for (const spot of PIN_SPOTS) {
      placing.makeTranslation(laneIndex * LANE_PITCH_M + spot.xM, 0, spot.zM);
      sidePins.setMatrixAt(pinNumber, placing);
      pinNumber += 1;
    }
  }
  scene.add(sidePins);
  lighting.giveShadows(sidePins);

  // The lights. House lights: one lamp under each lane's tubes every few metres, a warm one over the settees, and the
  // deck lights under the masking unit that make the pins shine at the end of the lane. The player's approach light
  // and deck light cast shadows.
  const houseLamps = [];
  // Each lamp costs every pixel it reaches, so lamps are kept for where light pools; the room's even light is its
  // surfaces' own (below).
  houseLamps.push({ lamp: lighting.lights.add({ kind: "spot", positionM: { x: OWN_SETTEE_X_M, y: CEILING_M - 0.12, z: SETTEE_Z_M - 0.6 }, towardM: { x: OWN_SETTEE_X_M, y: 0, z: SETTEE_Z_M - 0.6 }, coneDeg: 110, color: "#ffd7a8", strengthLux: 14, rangeM: 5, haloPct: 0 }), baseLux: 14 });
  const approachLamp = lighting.lights.add({ kind: "spot", positionM: { x: 0.9, y: CEILING_M - 0.2, z: 3.4 }, towardM: { x: 0, y: 0, z: -0.6 }, coneDeg: 70, color: "#fff2dc", strengthLux: 20, rangeM: 9, isShadowCaster: true, haloPct: 0 });
  houseLamps.push({ lamp: approachLamp, baseLux: 20 });
  const deckLamps = [];
  for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) {
    const isOwn = laneIndex === 0;
    const lamp = lighting.lights.add({ kind: "spot", positionM: { x: laneIndex * LANE_PITCH_M, y: MASKING_BOTTOM_M + 0.05, z: MASKING_Z_M - 0.2 }, towardM: { x: laneIndex * LANE_PITCH_M, y: 0, z: -LANE.lengthM - 0.4 }, coneDeg: 64, color: "#fff6ea", strengthLux: 44, rangeM: 5.5, isShadowCaster: isOwn, haloPct: 0 });
    deckLamps.push({ lamp, baseLux: 44, nightLux: 22, nightColor: "#b48cff", dayColor: "#fff6ea" });
  }
  // A low light behind the player's pins, up the lane, so they read from the deck as the ball comes in.
  houseLamps.push({ lamp: lighting.lights.add({ kind: "spot", positionM: { x: 0, y: 0.9, z: -LANE.lengthM - 1.3 }, towardM: { x: 0, y: 0.2, z: -LANE.lengthM + 1 }, coneDeg: 60, color: "#ffe2c0", strengthLux: 10, rangeM: 4, haloPct: 0 }), baseLux: 10 });
  // The cosmic session's lights: blacklight tubes down the room, and coloured washes at the sides. They're only in the
  // world while the lights are down, so the league night pays nothing for them.
  const blackLampPlaces = [];
  for (const zM of [2, -8]) for (const xM of [-3.6, 3.6]) blackLampPlaces.push({ positionM: { x: xM, y: CEILING_M - 0.3, z: zM }, color: "#6a3cff", rangeM: 7, nightLux: 10 });
  for (const [xM, zM, color] of [[-ROOM_HALF_WIDTH_M + 0.6, 5, PALETTE.uvPink], [ROOM_HALF_WIDTH_M - 0.6, -5, "#3ad8ff"]]) blackLampPlaces.push({ positionM: { x: xM, y: 2.2, z: zM }, color, rangeM: 9, nightLux: 14 });
  let blackLamps = [];

  /** Mixes the league night (0) into the cosmic session (1). */
  function setNight(share) {
    const clampedShareNumber = Math.max(0, Math.min(1, share));
    if (Math.abs(clampedShareNumber - nightShareNumber) < 0.002) return;
    nightShareNumber = clampedShareNumber;
    const dimShareNumber = 1 - clampedShareNumber;
    for (const each of houseLamps) each.lamp.set({ strengthLux: each.baseLux * (0.03 + dimShareNumber * 0.97) });
    for (const each of deckLamps) each.lamp.set({ strengthLux: mix(each.baseLux, each.nightLux, clampedShareNumber), color: `#${new THREE.Color(each.dayColor).lerp(new THREE.Color(each.nightColor), clampedShareNumber).getHexString()}` });
    if (clampedShareNumber > 0 && !blackLamps.length) blackLamps = blackLampPlaces.map((place) => ({ lamp: lighting.lights.add({ positionM: place.positionM, color: place.color, strengthLux: 0, rangeM: place.rangeM, haloPct: 0 }), nightLux: place.nightLux }));
    if (clampedShareNumber === 0 && blackLamps.length) {
      for (const each of blackLamps) each.lamp.remove();
      blackLamps = [];
    }
    for (const each of blackLamps) each.lamp.set({ strengthLux: each.nightLux * clampedShareNumber });
    tubeMaterial.emissiveIntensity = 1.0 * (0.02 + dimShareNumber * 0.98);
    for (const material of roomLitMaterials) material.emissiveIntensity = ROOM_LIGHT_SHARE_NUMBER * (0.04 + dimShareNumber * 0.96);
    materials.carpet.emissiveIntensity = clampedShareNumber * 1.1;
    materials.marks.emissiveIntensity = clampedShareNumber * 2.4;
    materials.masking.emissiveIntensity = 0.55 + clampedShareNumber * 0.5;
    // The pins and balls glow under the blacklight, and take the room's even light by day like everything else.
    look.material.emissiveIntensity = Math.max(clampedShareNumber * 0.9, ROOM_LIGHT_SHARE_NUMBER * 0.8 * dimShareNumber);
    ballGlowNumber = Math.max(clampedShareNumber * 0.55, ROOM_LIGHT_SHARE_NUMBER * dimShareNumber);
    for (const material of ballMaterials) material.emissiveIntensity = ballGlowNumber;
    spotMaterial.emissiveIntensity = clampedShareNumber * 2.4;
    signMaterial.emissiveIntensity = 1.6 + clampedShareNumber * 1.4;
    const finish = {};
    for (const [name, nightNumber] of Object.entries(NIGHT_FINISH)) finish[name] = Math.round(mix(ALLEY_LIGHTING[name], nightNumber, clampedShareNumber));
    finish.bloomLevel = clampedShareNumber > NIGHT_BLOOM_FROM_SHARE_NUMBER ? "low" : "off";
    lighting.settings.set(finish);
  }
  setNight(0);

  // The mirror ball's spots: each a ray from the ball, turned with it, landing where it meets the room's box.
  const turned = new THREE.Vector3();
  const spotPlace = new THREE.Matrix4();
  const spotTurn = new THREE.Quaternion();
  const spotScale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 0, 1);
  const facing = new THREE.Vector3();
  const roomBox = { minX: -ROOM_HALF_WIDTH_M + 0.02, maxX: ROOM_HALF_WIDTH_M - 0.02, minY: 0.01, maxY: CEILING_M - 0.02, minZ: MASKING_Z_M + 0.02, maxZ: BACK_WALL_Z_M - 0.03 };
  let ballTurnRad = 0;
  let arcadeSec = 0;
  let arcadeRedrawSec = 0;
  function update(deltaSec) {
    arcadeSec += deltaSec;
    arcadeRedrawSec -= deltaSec;
    if (arcadeRedrawSec <= 0) {
      arcadePicture(arcadeCanvas, arcadeSec);
      arcadeTexture.needsUpdate = true;
      arcadeRedrawSec = 0.12;
    }
    if (nightShareNumber <= 0.01) {
      if (spots.visible) spots.visible = false;
      return;
    }
    spots.visible = true;
    ballTurnRad += deltaSec * MIRROR_TURNS_PER_SEC * Math.PI * 2;
    mirrorBall.rotation.y = ballTurnRad;
    const cosTurnNumber = Math.cos(ballTurnRad);
    const sinTurnNumber = Math.sin(ballTurnRad);
    for (let spotIndex = 0; spotIndex < MIRROR_SPOT_COUNT; spotIndex += 1) {
      const way = spotWays[spotIndex];
      turned.set(way.x * cosTurnNumber - way.z * sinTurnNumber, way.y, way.x * sinTurnNumber + way.z * cosTurnNumber);
      // How far along the ray each of the box's faces is; the nearest ahead is where the spot lands.
      let nearestM = Infinity;
      for (const [axis, low, high] of [["x", roomBox.minX, roomBox.maxX], ["y", roomBox.minY, roomBox.maxY], ["z", roomBox.minZ, roomBox.maxZ]]) {
        const along = turned[axis];
        if (Math.abs(along) < 1e-4) continue;
        const distanceM = ((along > 0 ? high : low) - MIRROR_BALL_M[axis]) / along;
        if (distanceM > 0 && distanceM < nearestM) {
          nearestM = distanceM;
          facing.set(axis === "x" ? -Math.sign(along) : 0, axis === "y" ? -Math.sign(along) : 0, axis === "z" ? -Math.sign(along) : 0);
        }
      }
      spotTurn.setFromUnitVectors(up, facing);
      const sizeNumber = 0.6 + nearestM * 0.12;
      spotScale.set(sizeNumber, sizeNumber, sizeNumber);
      spotPlace.compose(turned.multiplyScalar(nearestM).add(mirrorBall.position), spotTurn, spotScale);
      spots.setMatrixAt(spotIndex, spotPlace);
    }
    spots.instanceMatrix.needsUpdate = true;
  }

  return { pinLook: look, monitor: monitorScreen, setNight, update, giveRoomLight, nightShare: () => nightShareNumber };
}
