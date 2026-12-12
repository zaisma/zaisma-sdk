// The look, part two: who fights. Each look is the default body (@zaisma/body) in clothes from @zaisma/wardrobe and
// a sword of its own. The rules never see any of it: every sword counts as the same blade (fight.js), whatever is
// drawn, so a game can dress its fighters any way it likes.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;
const KNIGHT = ["knight-padded-top", "knight-padded-trousers", "knight-cuirass", "knight-shoulder-plates", "knight-gauntlets", "knight-leg-plates"];

/**
 * Every look. eyesName is one of the body's EYES_NAMES and hairName one of its HAIR_PART_URLS; outfit is wardrobe folders; colors repaints a part that allows it (its name, then main and accent);
 * tints darken or warm a part that doesn't, by multiplying its colours; sword is a kind of SWORDS.
 */
export const LOOKS = {
  hero: { eyesName: "boy_fight", settings: { hairColor: "#2a211c", mouthName: "clenched", skinColor: "#e0a982" }, hairName: "fighter_hair", outfit: [...KNIGHT, "sash"], colors: { sash: { mainColor: "#2f5fb3" } }, tints: {}, sword: "longsword", plume: null },
  rival_friend: { eyesName: "boy_confident", settings: { hairColor: "#6b3a1f", mouthName: "smirk", skinColor: "#c98e66" }, hairName: "fighter_hair", outfit: [...KNIGHT, "sash"], colors: { sash: { mainColor: "#b3322f" } }, tints: {}, sword: "longsword", plume: null },
  recruit: { eyesName: "boy_wary", settings: { hairColor: "#5a3a22", mouthName: "worried", skinColor: "#e8b892" }, hairName: "crop_hair", outfit: ["tee-overshirt", "cargo-trousers", "adventurer-boots", "adventurer-bracers"], colors: { tee_overshirt: { mainColor: "#d9cbb0", accentColor: "#7a5a3a" }, cargo_trousers: { mainColor: "#5a4632" } }, tints: {}, sword: "wooden", plume: null },
  fencer: { eyesName: "scheming", settings: { hairColor: "#16151a", mouthName: "smirk", skinColor: "#d9a07a", shapeSlimPct: 60 }, hairName: "fighter_hair", outfit: ["adventurer-tunic", "straight-trousers", "adventurer-boots", "hooded-cape"], colors: { straight_trousers: { mainColor: "#1d1d22" }, hooded_cape: { mainColor: "#8f1d22", accentColor: "#c9a54a" } }, tints: { adventurer_tunic: "#3a2a2a" }, sword: "rapier", plume: null },
  brute: { eyesName: "stern", settings: { hairColor: "#1b1714", mouthName: "clenched", skinColor: "#c48a62", shapeBulkyPct: 100, shapeTallPct: 25 }, hairName: "crop_hair", outfit: [...KNIGHT], colors: {}, tints: { knight_cuirass: "#8a8c90", knight_shoulder_plates: "#8a8c90", knight_leg_plates: "#8a8c90", knight_gauntlets: "#8a8c90" }, sword: "greatsword", plume: null },
  counter: { eyesName: "cold", settings: { hairColor: "#141218", mouthName: "unsure", skinColor: "#e3b08c", shapeGirlPct: 100 }, hairName: "ponytail_hair", outfit: ["knight-padded-top", "knight-padded-trousers", "adventurer-boots", "adventurer-bracers", "hooded-cape"], colors: { hooded_cape: { mainColor: "#1c2440", accentColor: "#b08d3c" } }, tints: {}, sword: "curved", plume: null },
  champion: { eyesName: "heroic", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", outfit: [...KNIGHT, "knight-helmet", "sash"], colors: { sash: { mainColor: "#23356e" } }, tints: { knight_cuirass: "#ffe2a6", knight_shoulder_plates: "#ffd98c", knight_helmet: "#ffe2a6", knight_gauntlets: "#ffe2a6", knight_leg_plates: "#ffe2a6" }, sword: "champion", plume: "#2348a8" },
};

/** A blade with a diamond section and a point, length lengthM, widthM across its edges, thickM through its flat. */
function bladeGeometry({ lengthM, widthM, thickM, curveM = 0, taperPct = 70 }) {
  const pointM = Math.min(widthM * 2.4, lengthM * 0.2);
  const body = new THREE.CylinderGeometry(taperPct / 100, 1, lengthM - pointM, 4, 8);
  body.translate(0, (lengthM - pointM) / 2, 0);
  const tip = new THREE.ConeGeometry(taperPct / 100, pointM, 4, 1);
  tip.translate(0, lengthM - pointM / 2, 0);
  const geometries = [body, tip].map((geometry) => {
    const positions = geometry.attributes.position;
    for (let index = 0; index < positions.count; index += 1) {
      const yM = positions.getY(index);
      // Section: x through the flat, z across the edges; a curved blade sweeps its edge back toward the tip.
      positions.setXYZ(index, positions.getX(index) * thickM / 2, yM, positions.getZ(index) * widthM / 2 - curveM * (yM / lengthM) ** 2);
    }
    return geometry.toNonIndexed();
  });
  const merged = new THREE.BufferGeometry();
  const all = geometries.flatMap((geometry) => Array.from(geometry.attributes.position.array));
  merged.setAttribute("position", new THREE.Float32BufferAttribute(all, 3));
  merged.computeVertexNormals();
  return merged;
}

/** Every sword, in the frame the fit holds things in: +y up out of the fist, +z the leading edge, +x out of the flat. */
const SWORDS = {
  longsword: { lengthM: 0.66, widthM: 0.05, thickM: 0.012, steel: "#cfd6de", hilt: "#3b2a20", guard: "#8f8a80", guardM: 0.2, gripM: 0.16 },
  wooden: { lengthM: 0.64, widthM: 0.055, thickM: 0.03, steel: "#9a6a3e", hilt: "#5a3a22", guard: "#6e4a2a", guardM: 0.14, gripM: 0.15, isWood: true },
  rapier: { lengthM: 0.72, widthM: 0.022, thickM: 0.01, steel: "#e2e8ee", hilt: "#2a1c18", guard: "#c9a54a", guardM: 0.12, gripM: 0.12, hasCup: true },
  greatsword: { lengthM: 0.7, widthM: 0.085, thickM: 0.018, steel: "#a9b0b8", hilt: "#2a221d", guard: "#5c5a58", guardM: 0.3, gripM: 0.26 },
  curved: { lengthM: 0.66, widthM: 0.042, thickM: 0.012, steel: "#d9dfe6", hilt: "#1c2440", guard: "#b08d3c", guardM: 0.09, gripM: 0.2, curveM: 0.07 },
  champion: { lengthM: 0.68, widthM: 0.055, thickM: 0.013, steel: "#e4e9ef", hilt: "#23356e", guard: "#d7b25a", guardM: 0.24, gripM: 0.17 },
};

/** A sword held at its grip. Answers the sword, with userData.edgeMaterial: the edge that glints while a cut winds up. */
export function swordObject(swordName, bladeStartM) {
  const kind = SWORDS[swordName];
  const sword = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: kind.steel, metalness: kind.isWood ? 0 : 0.9, roughness: kind.isWood ? 0.8 : 0.22, flatShading: true });
  const edgeMaterial = new THREE.MeshStandardMaterial({ color: kind.steel, metalness: kind.isWood ? 0 : 0.9, roughness: 0.15, emissive: "#ffe6b0", emissiveIntensity: 0, flatShading: true });
  const hilt = new THREE.MeshStandardMaterial({ color: kind.hilt, roughness: 0.75 });
  const guardMaterial = new THREE.MeshStandardMaterial({ color: kind.guard, metalness: kind.isWood ? 0 : 0.8, roughness: 0.35, flatShading: true });
  const blade = new THREE.Mesh(bladeGeometry({ lengthM: kind.lengthM, widthM: kind.widthM, thickM: kind.thickM, curveM: kind.curveM ?? 0, taperPct: kind.isWood ? 92 : 70 }), steel);
  blade.position.y = bladeStartM;
  // A thin bright edge along the cutting side, lit up as a wind-up gathers.
  const edge = new THREE.Mesh(bladeGeometry({ lengthM: kind.lengthM * 0.96, widthM: kind.widthM * 1.04, thickM: kind.thickM * 0.35, curveM: kind.curveM ?? 0 }), edgeMaterial);
  edge.position.y = bladeStartM + kind.lengthM * 0.02;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, kind.guardM), guardMaterial);
  guard.position.y = bladeStartM - 0.012;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, kind.gripM, 8), hilt);
  grip.position.y = bladeStartM - 0.025 - kind.gripM / 2 + 0.06;
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), guardMaterial);
  pommel.position.y = grip.position.y - kind.gripM / 2 - 0.01;
  sword.add(blade, edge, guard, grip, pommel);
  if (kind.hasCup) {
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), guardMaterial);
    cup.position.y = bladeStartM - 0.02;
    sword.add(cup);
  }
  for (const mesh of sword.children) mesh.castShadow = true;
  sword.userData.edgeMaterial = edgeMaterial;
  return sword;
}

/** A plume on the helmet's crown: a fan of feathers. */
function plumeObject(color) {
  const plume = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true });
  for (let featherIndex = 0; featherIndex < 5; featherIndex += 1) {
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.24, 4), material);
    feather.position.set(0, 0.1, -0.05 - featherIndex * 0.03);
    feather.rotation.x = -0.5 - featherIndex * 0.22;
    plume.add(feather);
  }
  return plume;
}

/**
 * A fighter in a look: { body, sword }. The sword is in no hand yet: play.js holds it where the fit says. A part's
 * colours are repainted where it allows, and tinted where it doesn't.
 */
export async function createFighterLook(lookName, { bladeStartM }) {
  const look = LOOKS[lookName];
  const body = await createBody({ settings: { ...eyesSettings(look.eyesName), ...look.settings }, hairPartUrl: HAIR_PART_URLS[look.hairName], outfitPartUrls: look.outfit.map(wardrobe) });
  for (const [partName, colors] of Object.entries(look.colors)) body.setPartColors(partName, colors);
  if (Object.keys(look.tints).length) {
    body.object.traverse((mesh) => {
      const partName = mesh.userData?.partName ?? mesh.name;
      const tint = look.tints[partName];
      if (!tint || !mesh.material) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const tinted = materials.map((material) => {
        const copy = material.clone();
        copy.color?.multiply(new THREE.Color(tint));
        return copy;
      });
      mesh.material = Array.isArray(mesh.material) ? tinted : tinted[0];
    });
  }
  if (look.plume) body.landmarkObject("crown").add(plumeObject(look.plume));
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return { body, sword: swordObject(look.sword, bladeStartM) };
}
