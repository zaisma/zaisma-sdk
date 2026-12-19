// The look, part two: who plays. Each player is the default body (@zaisma/body), grown to a grown-up's height, in
// sports clothes from @zaisma/wardrobe, with a racket in their colours. The near player is the first phone; the far one the second phone
// or the rival. The rally never sees any of it.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";
import { RACKET } from "../racket.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/** Each player's look, by seat: a name to call them, their colour on the scoreboard, their clothes and racket, and any kit on top (wardrobe folders: a cap, sunglasses). */
export const PLAYERS = [
  { title: "Blue", color: "#5b8cff", eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#2f5fb3" }, shoes: { mainColor: "#2f5fb3", accentColor: "#f4f1ea" }, racket: "#2f6fe0" },
  { title: "Coral", color: "#ff6f61", eyesName: "heroic", settings: { hairColor: "#5a2a18", mouthName: "smirk", skinColor: "#c98e66", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#d8463b" }, shoes: { mainColor: "#d8463b", accentColor: "#f4f1ea" }, racket: "#e0453a", kit: [{ folder: "round-sunglasses" }] },
];

/** The rivals' looks, by level: each its own player across the net. */
export const RIVAL_LOOKS = {
  easy: { title: "Sam", color: "#8fd16a", eyesName: "boy_wary", settings: { hairColor: "#7a4a22", mouthName: "unsure", skinColor: "#f0c4a0" }, hairName: "bob_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#5aa63a" }, shoes: { mainColor: "#5aa63a", accentColor: "#f4f1ea" }, racket: "#4f9e2e" },
  club: { title: "Riley", color: "#f2b84b", eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#d7a07a", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#1d1e26", accentColor: "#f2b84b" }, shoes: { mainColor: "#f2b84b", accentColor: "#1d1e26" }, racket: "#f2a62b", kit: [{ folder: "street-cap" }] },
  pro: { title: "Morgan", color: "#c48bff", eyesName: "heroic", settings: { hairColor: "#16151a", mouthName: "side_grin", skinColor: "#8d5a3c" }, hairName: "fighter_hair", shirt: { mainColor: "#2a1d44", accentColor: "#c48bff" }, shoes: { mainColor: "#f4f4f0", accentColor: "#7d4bd6" }, racket: "#9b5cff", kit: [{ folder: "round-sunglasses" }] },
};

/** How much the default body is grown, to stand a grown-up's height on the court. */
export const BODY_SCALE_NUMBER = 1.55;

/** A player, dressed: { body, racket }. The racket is in no hand yet: play.js holds it where the rally says it is. */
export async function createPlayerLook(look) {
  const body = await createBody({
    settings: { ...eyesSettings(look.eyesName), ...look.settings },
    hairPartUrl: look.hairName === null ? null : HAIR_PART_URLS[look.hairName],
    outfitPartUrls: look.worn ? [] : ["tee-overshirt", "joggers", "running-shoes", ...(look.kit ?? []).map((part) => part.folder)].map(wardrobe),
  });
  if (look.worn) {
    // A player's own clothes (avatar.js); one that can't be had is left off.
    await Promise.all(look.worn.map(async ({ partName, partUrl, colors }) => {
      try {
        await body.addPart(partUrl);
        if (colors?.mainColor || colors?.accentColor) body.setPartColors(partName, { mainColor: colors.mainColor, accentColor: colors.accentColor });
      } catch (error) {
        console.warn(`${partName}: ${error.message}`);
      }
    }));
  } else {
    for (const part of look.kit ?? []) if (part.colors) body.setPartColors(part.folder.replaceAll("-", "_"), part.colors);
    body.setPartColors("tee_overshirt", look.shirt);
    body.setPartColors("joggers", { mainColor: "#22232a" });
    body.setPartColors("running_shoes", look.shoes);
  }
  body.object.scale.setScalar(BODY_SCALE_NUMBER);
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return { body, racket: racketLook(look.racket) };
}

/** The strings: sixteen mains and nineteen crosses, white, see-through between. */
function stringPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  canvasContext.strokeStyle = "rgba(248, 248, 238, 0.97)";
  canvasContext.lineWidth = 2.4;
  for (let index = 0; index < 16; index += 1) {
    const xPx = 8 + index * (240 / 15);
    canvasContext.beginPath();
    canvasContext.moveTo(xPx, 0);
    canvasContext.lineTo(xPx, 256);
    canvasContext.stroke();
  }
  for (let index = 0; index < 19; index += 1) {
    const yPx = 6 + index * (244 / 18);
    canvasContext.beginPath();
    canvasContext.moveTo(0, yPx);
    canvasContext.lineTo(256, yPx);
    canvasContext.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/** The overgrip: white tape wound round the handle, its edges showing as a spiral. */
function gripPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 128;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  canvasContext.fillStyle = "#f3f3ee";
  canvasContext.fillRect(0, 0, 32, 128);
  canvasContext.strokeStyle = "rgba(120, 120, 130, 0.55)";
  canvasContext.lineWidth = 2;
  for (let yPx = -32; yPx < 160; yPx += 14) {
    canvasContext.beginPath();
    canvasContext.moveTo(0, yPx);
    canvasContext.lineTo(32, yPx + 12);
    canvasContext.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The racket's head: the strings the rally hits with (RACKET), drawn a frame's width inside its edge. */
const HEAD_HALF_LENGTH_M = RACKET.faceLengthM / 2 - 0.015;
const HEAD_HALF_WIDTH_M = RACKET.faceWidthM / 2 - 0.015;
const HEAD_MIDDLE_M = RACKET.gripToFaceM;
/** Where the handle ends and the throat begins, from the grip, metres. */
const HANDLE_END_M = 0.19;

/** A point on the head's oval at angleRad (0 at the tip), in the racket's own space. */
function headPoint(angleRad, grownM = 0) {
  return new THREE.Vector3(0, Math.sin(angleRad) * (HEAD_HALF_WIDTH_M + grownM), -HEAD_MIDDLE_M - Math.cos(angleRad) * (HEAD_HALF_LENGTH_M + grownM));
}

/**
 * A racket, its grip at the object's origin and its head up the object's -z: a white overgrip with a butt cap, an
 * open throat, an oval frame of flattened beam in color with a dark bumper over its tip, strung, a dampener at the
 * throat. The strings face the object's x.
 */
function racketLook(color) {
  const racket = new THREE.Group();
  const frameMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.35 });
  const darkFrameMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.45), roughness: 0.3, metalness: 0.4 });
  const bumperMaterial = new THREE.MeshStandardMaterial({ color: "#1b1c22", roughness: 0.7 });
  // The frame: a tube round the oval, flattened across the strings like a real beam.
  const frameCurve = new THREE.CatmullRomCurve3(Array.from({ length: 32 }, (_, index) => headPoint((index / 32) * Math.PI * 2)), true);
  const frame = new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 96, 0.011, 8, true), frameMaterial);
  frame.scale.set(1.5, 1, 1);
  racket.add(frame);
  // The bumper over the tip.
  const bumperCurve = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, index) => headPoint(-0.9 + (index / 8) * 1.8, 0.008)));
  const bumper = new THREE.Mesh(new THREE.TubeGeometry(bumperCurve, 24, 0.008, 6, false), bumperMaterial);
  bumper.scale.set(1.8, 1, 1);
  racket.add(bumper);
  // The throat: two arms from the handle's end up to either side of the head's foot.
  for (const sideSignNumber of [-1, 1]) {
    const footM = headPoint(Math.PI - sideSignNumber * 0.62);
    const throatCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, sideSignNumber * 0.012, -HANDLE_END_M), new THREE.Vector3(0, sideSignNumber * 0.045, -(HANDLE_END_M + footM.z * -1) / 2 - 0.01), footM]);
    const arm = new THREE.Mesh(new THREE.TubeGeometry(throatCurve, 16, 0.0105, 8, false), darkFrameMaterial);
    arm.scale.set(1.4, 1, 1);
    racket.add(arm);
  }
  // The handle: eight-sided, wrapped, with a butt cap in the frame's colour.
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.016, HANDLE_END_M + 0.02, 8), new THREE.MeshStandardMaterial({ map: gripPicture(), roughness: 0.9 }));
  handle.rotation.x = Math.PI / 2;
  handle.position.z = -HANDLE_END_M / 2 + 0.01;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.019, 0.018, 8), darkFrameMaterial);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 0.02;
  racket.add(handle, cap);
  // The strings, and a dampener near the throat.
  const strings = new THREE.Mesh(new THREE.CircleGeometry(1, 36), new THREE.MeshStandardMaterial({ map: stringPicture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 }));
  strings.rotation.y = Math.PI / 2;
  strings.scale.set(HEAD_HALF_LENGTH_M - 0.004, HEAD_HALF_WIDTH_M - 0.004, 1);
  strings.rotation.order = "YXZ";
  strings.position.z = -HEAD_MIDDLE_M;
  const dampener = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshStandardMaterial({ color: "#d9f23a", roughness: 0.5 }));
  dampener.scale.set(0.6, 1.4, 1);
  dampener.position.set(0, 0, -HEAD_MIDDLE_M + HEAD_HALF_LENGTH_M - 0.03);
  racket.add(strings, dampener);
  racket.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  return racket;
}
