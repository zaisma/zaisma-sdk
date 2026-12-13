// The look, part one: the alley. A late-night bowling alley: glossy maple lanes with their arrows and dots, white
// pins with red necks under the masking panel's glow, the lanes either side racked and waiting, a dark room with
// strips of light along it. Everything about how the game looks is in this folder; the lane's physics and the rules
// never read it, so a game made from this template swaps the folder for its own.
//
// Coordinates are the lane's (lane.js): the foul line at z 0, the pins down -z, metres.
import * as THREE from "three";
import { BALL, LANE, PIN, PIN_SPOTS } from "../lane.js";

/** How the picture's finished, given to the engine once. */
export const ALLEY_LOOK = { toneKind: "aces", exposurePct: 92, bloomLevel: "low" };
/** How far apart the lanes stand, centre to centre, metres, and how many either side of the player's. */
const LANE_PITCH_M = 1.83;
const SIDE_LANE_COUNT = 2;
const ROOM_HALF_WIDTH_M = LANE_PITCH_M * (SIDE_LANE_COUNT + 0.5) + 0.8;
const CEILING_M = 3.4;

let seed = 11;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** The lane's boards, drawn once: 39 strips of maple, each its own shade, with the arrows and dots of a real lane. */
function lanePicture() {
  const widthPx = 512;
  const heightPx = 4096;
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const boardPx = widthPx / 39;
  for (let boardIndex = 0; boardIndex < 39; boardIndex += 1) {
    const shade = 0.85 + random() * 0.15;
    context.fillStyle = `rgb(${Math.round(222 * shade)}, ${Math.round(176 * shade)}, ${Math.round(118 * shade)})`;
    context.fillRect(boardIndex * boardPx, 0, boardPx + 1, heightPx);
    // The grain: faint long streaks down each board.
    for (let streakIndex = 0; streakIndex < 6; streakIndex += 1) {
      context.fillStyle = `rgba(120, 72, 30, ${0.04 + random() * 0.05})`;
      context.fillRect(boardIndex * boardPx + random() * boardPx, random() * heightPx, 1, 200 + random() * 900);
    }
    context.fillStyle = "rgba(90, 55, 25, 0.25)";
    context.fillRect(boardIndex * boardPx, 0, 1, heightPx);
  }
  return canvas;
}

/** Marks on the lane, as their own thin meshes so they stay crisp: the foul line, the dots and the arrows. */
function laneMarks() {
  const marks = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: "#3a1d10", roughness: 0.3 });
  const foul = new THREE.Mesh(new THREE.PlaneGeometry(LANE.halfWidthM * 2, 0.025), new THREE.MeshStandardMaterial({ color: "#121212", roughness: 0.4 }));
  foul.rotation.x = -Math.PI / 2;
  foul.position.set(0, 0.0015, 0);
  marks.add(foul);
  const boardM = (LANE.halfWidthM * 2) / 39;
  // Seven arrows 4.6 m out, the middle one farthest, each a slim triangle pointing down the lane.
  for (const boardFromRight of [5, 10, 15, 20, 25, 30, 35]) {
    const xM = LANE.halfWidthM - boardFromRight * boardM;
    const distanceM = 3.7 + (20 - Math.abs(boardFromRight - 20)) * 0.06;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.26);
    shape.lineTo(-0.022, 0);
    shape.lineTo(0.022, 0);
    const arrow = new THREE.Mesh(new THREE.ShapeGeometry(shape), dark);
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(xM, 0.0015, -distanceM);
    marks.add(arrow);
  }
  // Dots at 2.1 m.
  for (const boardFromRight of [3, 5, 8, 11, 14, 25, 28, 31, 34, 36]) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 10), dark);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(LANE.halfWidthM - boardFromRight * boardM, 0.0015, -2.1);
    marks.add(dot);
  }
  return marks;
}

/** A pin's shape, smooth, with its picture's v running up its height so the red necks sit where they should. */
export function pinGeometry() {
  const points = [];
  const profile = PIN.profileM;
  const stepCount = 48;
  for (let stepIndex = 0; stepIndex <= stepCount; stepIndex += 1) {
    const heightM = (stepIndex / stepCount) * PIN.heightM;
    let lowerIndex = 0;
    while (lowerIndex < profile.length - 2 && profile[lowerIndex + 1][1] < heightM) lowerIndex += 1;
    const [lowRadius, lowHeight] = profile[lowerIndex];
    const [highRadius, highHeight] = profile[lowerIndex + 1];
    const share = Math.max(0, Math.min(1, (heightM - lowHeight) / Math.max(1e-6, highHeight - lowHeight)));
    // Ease between profile points so the belly and the neck are round, not faceted.
    const eased = share * share * (3 - 2 * share);
    points.push(new THREE.Vector2(lowRadius + (highRadius - lowRadius) * eased, heightM));
  }
  points[points.length - 1].x = 0.0001;
  const geometry = new THREE.LatheGeometry(points, 28);
  geometry.computeVertexNormals();
  return geometry;
}

function pinPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 512;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#f6f3ee";
  context.fillRect(0, 0, 16, 512);
  // Two red stripes round the neck: v runs up the pin, the picture's top is v 1.
  const stripe = (fromM, toM) => context.fillRect(0, 512 * (1 - toM / PIN.heightM), 16, 512 * ((toM - fromM) / PIN.heightM));
  context.fillStyle = "#c4161c";
  stripe(0.252, 0.262);
  stripe(0.27, 0.28);
  return canvas;
}

/** The pins' material and shape, shared by every pin drawn (the player's and the lanes either side). */
export function pinLook() {
  const picture = new THREE.CanvasTexture(pinPicture());
  picture.colorSpace = THREE.SRGBColorSpace;
  return { geometry: pinGeometry(), material: new THREE.MeshStandardMaterial({ map: picture, roughness: 0.28, metalness: 0 }) };
}

/** A ball's picture: marbled swirls in its colours, and its three finger holes. */
function ballPicture(mainColor, swirlColor) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = mainColor;
  context.fillRect(0, 0, 512, 256);
  for (let swirlIndex = 0; swirlIndex < 70; swirlIndex += 1) {
    context.strokeStyle = swirlColor;
    context.globalAlpha = 0.12 + random() * 0.3;
    context.lineWidth = 2 + random() * 9;
    context.beginPath();
    let xPx = random() * 512;
    let yPx = random() * 256;
    context.moveTo(xPx, yPx);
    for (let stepIndex = 0; stepIndex < 6; stepIndex += 1) {
      const nextX = xPx + (random() - 0.5) * 140;
      const nextY = yPx + (random() - 0.5) * 70;
      context.quadraticCurveTo(xPx + (random() - 0.5) * 90, yPx + (random() - 0.5) * 60, nextX, nextY);
      xPx = nextX;
      yPx = nextY;
    }
    context.stroke();
  }
  context.globalAlpha = 1;
  context.fillStyle = "#07070a";
  for (const [xPx, yPx, radiusPx] of [[248, 70, 11], [272, 70, 11], [260, 118, 13]]) {
    context.beginPath();
    context.ellipse(xPx, yPx, radiusPx * 0.55, radiusPx, 0, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

/** A ball in a bowler's colours. */
export function ballObject(mainColor, swirlColor) {
  const picture = new THREE.CanvasTexture(ballPicture(mainColor, swirlColor));
  picture.colorSpace = THREE.SRGBColorSpace;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.radiusM, 40, 24), new THREE.MeshStandardMaterial({ map: picture, roughness: 0.14, metalness: 0.05 }));
  ball.castShadow = true;
  return ball;
}

/** One lane's wood, gutters and capping, at xM across the room. */
function laneObject(materials, xM) {
  const lane = new THREE.Group();
  lane.position.x = xM;
  const lengthM = LANE.lengthM + LANE.deckLengthM;
  const wood = new THREE.Mesh(new THREE.PlaneGeometry(LANE.halfWidthM * 2, lengthM + LANE.approachLengthM), materials.lane);
  wood.rotation.x = -Math.PI / 2;
  wood.position.z = (LANE.approachLengthM - lengthM) / 2;
  wood.receiveShadow = true;
  lane.add(wood);
  // The gutters: half pipes either side, from the foul line to the pit.
  for (const side of [-1, 1]) {
    const gutter = new THREE.Mesh(new THREE.CylinderGeometry(LANE.gutterWidthM / 2, LANE.gutterWidthM / 2, lengthM, 18, 1, true, -Math.PI / 2, Math.PI), materials.gutter);
    gutter.rotation.x = Math.PI / 2;
    gutter.position.set(side * (LANE.halfWidthM + LANE.gutterWidthM / 2), 0, -lengthM / 2);
    gutter.receiveShadow = true;
    lane.add(gutter);
    // The capping between this lane's gutter and the next.
    const capping = new THREE.Mesh(new THREE.BoxGeometry(LANE_PITCH_M - LANE.halfWidthM * 2 - LANE.gutterWidthM * 2, 0.06, lengthM + 0.4), materials.capping);
    capping.position.set(side * LANE_PITCH_M / 2, 0.01, -lengthM / 2 - 0.2);
    lane.add(capping);
  }
  // The pit behind the deck, and its dark curtain.
  const pit = new THREE.Mesh(new THREE.BoxGeometry(LANE.halfWidthM * 2 + LANE.gutterWidthM * 2, 0.02, 1.2), materials.pit);
  pit.position.set(0, -LANE.pitDepthM, -lengthM - 0.6);
  lane.add(pit);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(LANE_PITCH_M, 1.7), materials.curtain);
  curtain.position.set(0, 0.35, -lengthM - 1.25);
  lane.add(curtain);
  // The kickbacks: the dark side boards the pins fly off.
  for (const side of [-1, 1]) {
    const kickback = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.7, 2.4), materials.kickback);
    kickback.position.set(side * (LANE.halfWidthM + LANE.gutterWidthM + 0.04), 0.3, -LANE.lengthM - 0.4);
    lane.add(kickback);
  }
  return lane;
}

/** The masking panel over the deck: a dark hood with bands of light the pins sit under. */
function maskingObject(materials) {
  const masking = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HALF_WIDTH_M * 2, 1.25, 0.2), materials.hood);
  panel.position.set(0, 1.55, -LANE.lengthM + 1.3);
  masking.add(panel);
  // Its art: long slanted bands of colour across all the lanes, lit from within.
  const bandColors = ["#ff9d3a", "#ff4f6d", "#34d4c8"];
  bandColors.forEach((color, bandIndex) => {
    const band = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, 0.07), new THREE.MeshBasicMaterial({ color }));
    band.position.set(0, 1.25 + bandIndex * 0.16, -LANE.lengthM + 1.19);
    band.rotation.z = -0.035;
    masking.add(band);
  });
  return masking;
}

/**
 * Builds the alley into scene. Answers { pinLook, sidePins, lights }: the pins' shape for the lane's own pins, and the
 * lights a game may dim.
 */
export function buildAlley({ scene }) {
  scene.background = new THREE.Color("#07080d");
  scene.fog = new THREE.Fog("#07080d", 24, 46);
  const lanePictureTexture = new THREE.CanvasTexture(lanePicture());
  lanePictureTexture.colorSpace = THREE.SRGBColorSpace;
  lanePictureTexture.anisotropy = 16;
  const materials = {
    lane: new THREE.MeshStandardMaterial({ map: lanePictureTexture, roughness: 0.16, metalness: 0.02 }),
    gutter: new THREE.MeshStandardMaterial({ color: "#17191f", roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide }),
    capping: new THREE.MeshStandardMaterial({ color: "#1c1714", roughness: 0.4 }),
    pit: new THREE.MeshStandardMaterial({ color: "#050506", roughness: 1 }),
    curtain: new THREE.MeshStandardMaterial({ color: "#0b0a10", roughness: 1 }),
    kickback: new THREE.MeshStandardMaterial({ color: "#0d0b10", roughness: 0.85 }),
    hood: new THREE.MeshStandardMaterial({ color: "#0e0d14", roughness: 0.7 }),
    carpet: new THREE.MeshStandardMaterial({ color: "#1a1330", roughness: 0.95 }),
    wall: new THREE.MeshStandardMaterial({ color: "#100f17", roughness: 0.9 }),
    ceiling: new THREE.MeshStandardMaterial({ color: "#09090e", roughness: 0.9 }),
  };
  const level = new THREE.Group();
  for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) level.add(laneObject(materials, laneIndex * LANE_PITCH_M));
  level.add(laneMarks());
  level.add(maskingObject(materials));
  // The room: carpet behind the foul line, the walls and the ceiling, strips of light running down the walls.
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, 8), materials.carpet);
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, -0.002, LANE.approachLengthM + 4);
  level.add(carpet);
  const roomLengthM = LANE.lengthM + 12;
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(roomLengthM, CEILING_M + 1), materials.wall);
    wall.rotation.y = -side * Math.PI / 2;
    wall.position.set(side * ROOM_HALF_WIDTH_M, CEILING_M / 2 - 0.5, -roomLengthM / 2 + 8);
    level.add(wall);
    for (const [heightM, color] of [[0.35, "#34d4c8"], [2.6, "#ff4f6d"]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, roomLengthM - 10), new THREE.MeshBasicMaterial({ color }));
      strip.position.set(side * (ROOM_HALF_WIDTH_M - 0.03), heightM, -roomLengthM / 2 + 6);
      level.add(strip);
    }
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HALF_WIDTH_M * 2, roomLengthM), materials.ceiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, CEILING_M, -roomLengthM / 2 + 8);
  level.add(ceiling);
  // Rows of soft panels over the lanes, glowing.
  const glow = new THREE.MeshBasicMaterial({ color: "#ffe6c4" });
  for (let rowIndex = 0; rowIndex < 7; rowIndex += 1) {
    for (let laneIndex = -SIDE_LANE_COUNT; laneIndex <= SIDE_LANE_COUNT; laneIndex += 1) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), glow);
      panel.rotation.x = Math.PI / 2;
      panel.position.set(laneIndex * LANE_PITCH_M, CEILING_M - 0.01, 2 - rowIndex * 3);
      level.add(panel);
    }
  }
  // The ball return's hood between this lane and the next on the left, and a rack of house balls on it.
  const returnHood = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.9, 6, 16), new THREE.MeshStandardMaterial({ color: "#20243a", roughness: 0.35, metalness: 0.3 }));
  returnHood.rotation.x = Math.PI / 2;
  returnHood.position.set(-LANE_PITCH_M / 2 - 0.35, 0.42, LANE.approachLengthM + 1.4);
  level.add(returnHood);
  const rackColors = [["#1f3fae", "#8fb4ff"], ["#9e1d3a", "#ffb0c0"], ["#127a6a", "#8ff0d8"], ["#d9881a", "#ffe0a0"]];
  rackColors.forEach(([mainColor, swirlColor], rackIndex) => {
    const houseBall = ballObject(mainColor, swirlColor);
    houseBall.position.set(-LANE_PITCH_M / 2 - 0.1, 0.82, LANE.approachLengthM + 1.0 + rackIndex * 0.24);
    houseBall.rotation.y = rackIndex * 1.3;
    level.add(houseBall);
  });
  level.traverse((part) => {
    if (part.isMesh && part.material !== glow) part.receiveShadow = true;
  });
  scene.add(level);

  // Racked pins on the lanes either side, never touched: one shape and material for all of them.
  const look = pinLook();
  const sidePinCount = SIDE_LANE_COUNT * 2 * PIN_SPOTS.length;
  const sidePins = new THREE.InstancedMesh(look.geometry, look.material, sidePinCount);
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
  sidePins.castShadow = true;
  scene.add(sidePins);

  // The light: a warm fill over the room, a cool one from above, and the deck lights under the masking panel that
  // make the pins glow white at the end of the dark lane.
  scene.add(new THREE.HemisphereLight("#8ea0d8", "#3a2618", 0.9));
  const deckLight = new THREE.SpotLight("#fff4e2", 260, 8, 0.6, 0.6, 1.6);
  deckLight.position.set(0, 2.4, -LANE.lengthM + 1.6);
  deckLight.target.position.set(0, 0, -LANE.lengthM - 0.5);
  deckLight.castShadow = true;
  scene.add(deckLight, deckLight.target);
  const approachLight = new THREE.SpotLight("#ffd9b0", 220, 12, 0.9, 0.7, 1.4);
  approachLight.position.set(0.6, CEILING_M - 0.2, 2.2);
  approachLight.target.position.set(0, 0, -0.8);
  approachLight.castShadow = true;
  scene.add(approachLight, approachLight.target);
  for (let rowIndex = 0; rowIndex < 4; rowIndex += 1) {
    const laneLight = new THREE.PointLight("#ffe2bd", 30, 10, 1.6);
    laneLight.position.set(0, CEILING_M - 0.3, -2.5 - rowIndex * 4.2);
    scene.add(laneLight);
  }
  for (const side of [-1, 1]) {
    const sideGlow = new THREE.PointLight(side < 0 ? "#34d4c8" : "#ff4f6d", 40, 12, 1.8);
    sideGlow.position.set(side * (ROOM_HALF_WIDTH_M - 0.4), 1.2, -8);
    scene.add(sideGlow);
  }
  return { pinLook: look, sidePins };
}
