// The look, part two: who plays. Each player is the default body (@zaisma/body) in sports clothes from
// @zaisma/wardrobe, with a racket in their colours. The near player is the first phone; the far one the second phone
// or the rival. The rally never sees any of it.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/** Each player's look, by seat: a name to call them, their colour on the scoreboard, their clothes and racket. */
export const PLAYERS = [
  { title: "Blue", color: "#5b8cff", eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#2f5fb3" }, shoes: { mainColor: "#2f5fb3", accentColor: "#f4f1ea" }, racket: "#2f6fe0" },
  { title: "Coral", color: "#ff6f61", eyesName: "heroic", settings: { hairColor: "#5a2a18", mouthName: "smirk", skinColor: "#c98e66", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#d8463b" }, shoes: { mainColor: "#d8463b", accentColor: "#f4f1ea" }, racket: "#e0453a" },
];

/** The rivals' looks, by level: each its own player across the net. */
export const RIVAL_LOOKS = {
  easy: { title: "Sam", color: "#8fd16a", eyesName: "boy_wary", settings: { hairColor: "#7a4a22", mouthName: "unsure", skinColor: "#f0c4a0" }, hairName: "bob_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#5aa63a" }, shoes: { mainColor: "#5aa63a", accentColor: "#f4f1ea" }, racket: "#4f9e2e" },
  club: { title: "Riley", color: "#f2b84b", eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#d7a07a", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#1d1e26", accentColor: "#f2b84b" }, shoes: { mainColor: "#f2b84b", accentColor: "#1d1e26" }, racket: "#f2a62b" },
  pro: { title: "Morgan", color: "#c48bff", eyesName: "heroic", settings: { hairColor: "#16151a", mouthName: "side_grin", skinColor: "#8d5a3c" }, hairName: "fighter_hair", shirt: { mainColor: "#2a1d44", accentColor: "#c48bff" }, shoes: { mainColor: "#f4f4f0", accentColor: "#7d4bd6" }, racket: "#9b5cff" },
};

/** A player, dressed: { body, racket }. The racket is in no hand yet: play.js holds it where the arm says. */
export async function createPlayerLook(look) {
  const body = await createBody({
    settings: { ...eyesSettings(look.eyesName), ...look.settings },
    hairPartUrl: HAIR_PART_URLS[look.hairName],
    outfitPartUrls: ["tee-overshirt", "joggers", "running-shoes"].map(wardrobe),
  });
  body.setPartColors("tee_overshirt", look.shirt);
  body.setPartColors("joggers", { mainColor: "#22232a" });
  body.setPartColors("running_shoes", look.shoes);
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return { body, racket: racketLook(look.racket) };
}

/** The strings: a fine white weave, see-through between. */
function stringPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.strokeStyle = "rgba(245, 245, 235, 0.95)";
  context.lineWidth = 2;
  for (let index = 4; index < 128; index += 8) {
    context.beginPath();
    context.moveTo(index, 0);
    context.lineTo(index, 128);
    context.moveTo(0, index);
    context.lineTo(128, index);
    context.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * A racket, its grip at the object's origin and its head up the object's -z: a wrapped handle, an open throat and an
 * oval frame in color, strung. The strings face the object's x.
 */
export function racketLook(color) {
  const racket = new THREE.Group();
  const frameMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 });
  const gripMaterial = new THREE.MeshStandardMaterial({ color: "#1b1b20", roughness: 0.9 });
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.2, 8), gripMaterial);
  grip.rotation.x = Math.PI / 2;
  grip.position.z = -0.05;
  racket.add(grip);
  for (const side of [-1, 1]) {
    const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.17, 6), frameMaterial);
    throat.rotation.x = Math.PI / 2;
    throat.rotation.y = side * 0.32;
    throat.position.set(0, side * 0.03, -0.22);
    racket.add(throat);
  }
  const head = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.01, 8, 32), frameMaterial);
  // The head: a ring turned to stand in the y-z plane, its own x (long) becoming z.
  head.rotation.y = Math.PI / 2;
  head.scale.set(1.28, 0.8, 1);
  head.position.z = -0.45;
  racket.add(head);
  const strings = new THREE.Mesh(new THREE.CircleGeometry(0.125, 28), new THREE.MeshStandardMaterial({ map: stringPicture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 }));
  strings.rotation.y = Math.PI / 2;
  strings.scale.set(1.28, 0.8, 1);
  strings.position.z = -0.45;
  racket.add(strings);
  racket.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  return racket;
}
