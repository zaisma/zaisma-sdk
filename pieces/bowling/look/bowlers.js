// The look, part two: who bowls. Each bowler is the default body (@zaisma/body) in a bowling shirt from
// @zaisma/wardrobe, with a ball in their colours. Up to four, one a phone; the rules never see any of it.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";
import { ballObject } from "./alley.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/** Each bowler's look, by seat: a name to call them, their colour on the scoreboard, their shirt and their ball. */
export const BOWLERS = [
  { title: "Blue", color: "#5b8cff", eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", shirt: { mainColor: "#2f5fb3", accentColor: "#f0e6d2" }, ball: ["#1d3a9e", "#8fb4ff"] },
  { title: "Coral", color: "#ff6f61", eyesName: "heroic", settings: { hairColor: "#5a2a18", mouthName: "smirk", skinColor: "#c98e66", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#c8433a", accentColor: "#1b1b22" }, ball: ["#9e1d3a", "#ffb0a0"] },
  { title: "Teal", color: "#34d4c8", eyesName: "boy_wary", settings: { hairColor: "#16151a", mouthName: "unsure", skinColor: "#8d5a3c" }, hairName: "fighter_hair", shirt: { mainColor: "#16867c", accentColor: "#f2f0e8" }, ball: ["#0f5f56", "#8ff0d8"] },
  { title: "Gold", color: "#f2b84b", eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#f0c4a0", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#d8962a", accentColor: "#2a1d0e" }, ball: ["#b36b12", "#ffe0a0"] },
];

/** A bowler, dressed: { body, ball }. The ball is in no hand yet: play.js holds it where the fit says. */
export async function createBowlerLook(seatNumber) {
  const look = BOWLERS[seatNumber % BOWLERS.length];
  const body = await createBody({
    settings: { ...eyesSettings(look.eyesName), ...look.settings },
    hairPartUrl: HAIR_PART_URLS[look.hairName],
    outfitPartUrls: ["tee-overshirt", "straight-trousers", "canvas-sneakers"].map(wardrobe),
  });
  body.setPartColors("tee_overshirt", look.shirt);
  body.setPartColors("straight_trousers", { mainColor: "#1d1e26" });
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return { body, ball: ballObject(...look.ball) };
}

/** The spot the bowler aims from, drawn on the approach: a soft glowing mark. */
export function spotMarker(color) {
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.004;
  return marker;
}
