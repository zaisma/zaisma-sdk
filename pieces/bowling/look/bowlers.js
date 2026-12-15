// The look, part two: who bowls, and who watches. Each bowler is the default body (@zaisma/body) in 1980s clothes from
// @zaisma/wardrobe, with a ball in their colours; up to four, and the ones waiting sit on the settee. Two regulars
// keep a solo bowler company there. The rules never see any of it.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";
import { ballObject } from "./alley.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/** How much the default body is grown, to stand a grown-up's height at the lane. */
export const BODY_SCALE_NUMBER = 1.55;

/**
 * Each bowler's look, by seat: a name to call them, their colour on the sheet, their 1980s clothes and their ball.
 * outfit lists wardrobe parts by folder, each with the colours its roles take.
 */
export const BOWLERS = [
  { title: "Blue", color: "#5b8cff", eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", outfit: [["streak-windbreaker", { mainColor: "#2f5fb3", accentColor: "#e3a63a" }], ["joggers", { mainColor: "#1d1e2e" }], ["chunky-sneakers", { mainColor: "#f2ede2", accentColor: "#2f5fb3" }]], ball: ["#1d3a9e", "#8fb4ff"] },
  { title: "Coral", color: "#ff6f61", eyesName: "heroic", settings: { hairColor: "#5a2a18", mouthName: "smirk", skinColor: "#c98e66", shapeGirlPct: 100 }, hairName: "bob_hair", outfit: [["tee-overshirt", { mainColor: "#d8503f", accentColor: "#f2e3c2" }], ["straight-trousers", { mainColor: "#3a5a8a" }], ["canvas-sneakers", { mainColor: "#f2ede2", accentColor: "#d8503f" }]], ball: ["#9e1d3a", "#ffb0a0"] },
  { title: "Teal", color: "#34d4c8", eyesName: "boy_wary", settings: { hairColor: "#16151a", mouthName: "unsure", skinColor: "#8d5a3c" }, hairName: "fighter_hair", outfit: [["streak-windbreaker", { mainColor: "#1f8a8a", accentColor: "#7a3cff" }], ["straight-trousers", { mainColor: "#2a3550" }], ["chunky-sneakers", { mainColor: "#f2ede2", accentColor: "#1f8a8a" }], ["round-sunglasses", { mainColor: "#111111", accentColor: "#3a2a1a" }]], ball: ["#0f5f56", "#8ff0d8"] },
  { title: "Gold", color: "#f2b84b", eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#f0c4a0", shapeGirlPct: 100 }, hairName: "ponytail_hair", outfit: [["tee-overshirt", { mainColor: "#e3a63a", accentColor: "#5a2a14" }], ["joggers", { mainColor: "#7a2a4a" }], ["canvas-sneakers", { mainColor: "#f2ede2", accentColor: "#e3a63a" }]], ball: ["#b36b12", "#ffe0a0"] },
];

/**
 * The regulars: the house's own bowlers, Dana and Mike. They keep a solo bowler company on the settee, or step up and
 * bowl against them; each has a bowler's look, a colour and a ball, and a way of bowling (throw.js's house hand): how
 * fast, how much hook, how true their release and their feet are.
 */
export const REGULARS = [
  { title: "Dana", color: "#b07cff", ball: ["#4a1d9e", "#d6b8ff"], style: { speedMPerSec: 7.6, speedSpreadMPerSec: 0.45, spinPct: -55, releaseSpreadDeg: 12, spotSpreadM: 0.06, learnShare: 0.6 }, eyesName: "heroic", settings: { hairColor: "#3a1a10", mouthName: "side_grin", skinColor: "#e8b896", shapeGirlPct: 100 }, hairName: "ponytail_hair", outfit: [["streak-windbreaker", { mainColor: "#7a3cff", accentColor: "#34d4c8" }], ["joggers", { mainColor: "#2a1d3a" }], ["chunky-sneakers", { mainColor: "#f2ede2", accentColor: "#7a3cff" }]] },
  { title: "Mike", color: "#ff8a3d", ball: ["#8a3a12", "#ffc08a"], style: { speedMPerSec: 9.2, speedSpreadMPerSec: 0.7, spinPct: -78, releaseSpreadDeg: 15, spotSpreadM: 0.08, learnShare: 0.5 }, eyesName: "boy_confident", settings: { hairColor: "#6a4020", mouthName: "smirk", skinColor: "#c98e66" }, hairName: "crop_hair", outfit: [["tee-overshirt", { mainColor: "#1f8a8a", accentColor: "#e8742a" }], ["straight-trousers", { mainColor: "#3a5a8a" }], ["canvas-sneakers", { mainColor: "#f2ede2", accentColor: "#1f8a8a" }]] },
];

/** The seat numbers the regulars bowl from, after the four players' own. */
export const HOUSE_SEAT_NUMBERS = REGULARS.map((_, regularIndex) => BOWLERS.length + regularIndex);
/** The look of whoever bowls from seatNumber: a player's, or a regular's. */
export function lookOf(seatNumber) {
  return seatNumber < BOWLERS.length ? BOWLERS[seatNumber] : REGULARS[(seatNumber - BOWLERS.length) % REGULARS.length];
}
/** A body in one of the looks above, grown to a grown-up's height. */
export async function createDressedBody(look) {
  const body = await createBody({
    settings: { ...eyesSettings(look.eyesName), ...look.settings },
    hairPartUrl: HAIR_PART_URLS[look.hairName],
    outfitPartUrls: look.outfit.map(([folder]) => wardrobe(folder)),
  });
  for (const [folder, colors] of look.outfit) body.setPartColors(folder.replaceAll("-", "_"), colors);
  body.object.scale.setScalar(BODY_SCALE_NUMBER);
  return body;
}

/** A bowler, dressed: { body, ball }. The ball is in no hand yet: play.js holds it where the fit says. */
export async function createBowlerLook(seatNumber) {
  const look = lookOf(seatNumber);
  const body = await createDressedBody(look);
  return { body, ball: ballObject(...look.ball) };
}

/** The spot the bowler aims from, drawn on the approach: a soft glowing mark. */
export function spotMarker(color) {
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.004;
  return marker;
}
