// The look, part two: who plays. Each player is the default body (@zaisma/body), grown to a grown-up's height, in
// sports clothes from @zaisma/wardrobe, with a paddle in their colours. The near player is the first phone; the far one the second phone
// or the rival. The rally never sees any of it.
import * as THREE from "three";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";
import { PADDLE } from "../paddle.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/** Each player's look, by seat: a name to call them, their colour on the scoreboard, their clothes and paddle. */
export const PLAYERS = [
  { title: "Blue", color: "#5b8cff", eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#2f5fb3" }, shoes: { mainColor: "#2f5fb3", accentColor: "#f4f1ea" }, paddle: "#4da3ff" },
  { title: "Coral", color: "#ff6f61", eyesName: "heroic", settings: { hairColor: "#5a2a18", mouthName: "smirk", skinColor: "#c98e66", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#d8463b" }, shoes: { mainColor: "#d8463b", accentColor: "#f4f1ea" }, paddle: "#e0453a" },
  // Online doubles: Blue's partner and Coral's, in their team's colours.
  { title: "Sky", color: "#8fb6ff", eyesName: "heroic", settings: { hairColor: "#c9a26a", mouthName: "side_grin", skinColor: "#f0c4a0", shapeGirlPct: 100 }, hairName: "bob_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#2f5fb3" }, shoes: { mainColor: "#2f5fb3", accentColor: "#f4f1ea" }, paddle: "#4da3ff" },
  { title: "Rose", color: "#ff9d8f", eyesName: "boy_confident", settings: { hairColor: "#16151a", mouthName: "smirk", skinColor: "#8d5a3c" }, hairName: "crop_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#d8463b" }, shoes: { mainColor: "#d8463b", accentColor: "#f4f1ea" }, paddle: "#e0453a" },
];

/** The rivals' looks, by level: each its own player across the net. */
export const RIVAL_LOOKS = {
  easy: { title: "Sam", color: "#8fd16a", eyesName: "boy_wary", settings: { hairColor: "#7a4a22", mouthName: "unsure", skinColor: "#f0c4a0" }, hairName: "bob_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#5aa63a" }, shoes: { mainColor: "#5aa63a", accentColor: "#f4f1ea" }, paddle: "#4f9e2e" },
  club: { title: "Riley", color: "#f2b84b", eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#d7a07a", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#1d1e26", accentColor: "#f2b84b" }, shoes: { mainColor: "#f2b84b", accentColor: "#1d1e26" }, paddle: "#f2a62b" },
  pro: { title: "Morgan", color: "#c48bff", eyesName: "heroic", settings: { hairColor: "#16151a", mouthName: "side_grin", skinColor: "#8d5a3c" }, hairName: "fighter_hair", shirt: { mainColor: "#2a1d44", accentColor: "#c48bff" }, shoes: { mainColor: "#f4f4f0", accentColor: "#7d4bd6" }, paddle: "#9b5cff" },
};

/** Your partner in doubles, a computer player on your side of the net. */
export const PARTNER_LOOK = { title: "Jo", color: "#6fd3c4", eyesName: "heroic", settings: { hairColor: "#3a2516", mouthName: "side_grin", skinColor: "#b9825c", shapeGirlPct: 100 }, hairName: "bob_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#2a9d8f" }, shoes: { mainColor: "#2a9d8f", accentColor: "#f4f1ea" }, paddle: "#2a9d8f" };

/** Each rival's partner in doubles, by level, dressed to match them. */
export const RIVAL_PARTNER_LOOKS = {
  easy: { title: "Alex", color: "#b7e08f", eyesName: "boy_confident", settings: { hairColor: "#c9a26a", mouthName: "smirk", skinColor: "#e8b48c" }, hairName: "crop_hair", shirt: { mainColor: "#f4f4f0", accentColor: "#5aa63a" }, shoes: { mainColor: "#5aa63a", accentColor: "#f4f1ea" }, paddle: "#4f9e2e" },
  club: { title: "Jamie", color: "#f5cf7d", eyesName: "boy_wary", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#a8714f" }, hairName: "crop_hair", shirt: { mainColor: "#1d1e26", accentColor: "#f2b84b" }, shoes: { mainColor: "#f2b84b", accentColor: "#1d1e26" }, paddle: "#f2a62b" },
  pro: { title: "Taylor", color: "#d9b3ff", eyesName: "scheming", settings: { hairColor: "#5a2a18", mouthName: "clenched", skinColor: "#f0c4a0", shapeGirlPct: 100 }, hairName: "ponytail_hair", shirt: { mainColor: "#2a1d44", accentColor: "#c48bff" }, shoes: { mainColor: "#f4f4f0", accentColor: "#7d4bd6" }, paddle: "#9b5cff" },
};

/** How much the default body is grown, to stand a grown-up's height on the court. */
export const BODY_SCALE_NUMBER = 1.55;

/** A player, dressed: { body, paddle }. The paddle is in no hand yet: play.js holds it where the rally says it is. */
export async function createPlayerLook(look) {
  const body = await createBody({
    settings: { ...eyesSettings(look.eyesName), ...look.settings },
    hairPartUrl: look.hairName === null ? null : HAIR_PART_URLS[look.hairName],
    outfitPartUrls: look.worn ? [] : ["tee-overshirt", "joggers", "running-shoes"].map(wardrobe),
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
    body.setPartColors("tee_overshirt", look.shirt);
    body.setPartColors("joggers", { mainColor: "#22232a" });
    body.setPartColors("running_shoes", look.shoes);
  }
  body.object.scale.setScalar(BODY_SCALE_NUMBER);
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return { body, paddle: paddleLook(look.paddle, faceSize) };
}

/** The paddle's face, metres: the rally's own (paddle.js), so what's drawn is what hits. */
const faceSize = { lengthM: PADDLE.faceLengthM, widthM: PADDLE.faceWidthM };

/** A rounded rectangle, widthM across and lengthM long, centred on the origin. */
function roundedShape(widthM, lengthM, cornerM) {
  const shape = new THREE.Shape();
  const halfWidthM = widthM / 2;
  const halfLengthM = lengthM / 2;
  shape.moveTo(-halfWidthM + cornerM, -halfLengthM);
  shape.lineTo(halfWidthM - cornerM, -halfLengthM);
  shape.quadraticCurveTo(halfWidthM, -halfLengthM, halfWidthM, -halfLengthM + cornerM);
  shape.lineTo(halfWidthM, halfLengthM - cornerM);
  shape.quadraticCurveTo(halfWidthM, halfLengthM, halfWidthM - cornerM, halfLengthM);
  shape.lineTo(-halfWidthM + cornerM, halfLengthM);
  shape.quadraticCurveTo(-halfWidthM, halfLengthM, -halfWidthM, halfLengthM - cornerM);
  shape.lineTo(-halfWidthM, -halfLengthM + cornerM);
  shape.quadraticCurveTo(-halfWidthM, -halfLengthM, -halfWidthM + cornerM, -halfLengthM);
  return shape;
}

/**
 * A paddle, its face's middle at the object's origin, the face's length up the object's -z and the handle out the
 * other end, the face itself looking along the object's x: a coloured face with a pale edge guard, so it stands out from a court of its own colour, and a wrapped grip.
 */
function paddleLook(color, faceMeasures = faceSize) {
  const paddle = new THREE.Group();
  const faceShape = roundedShape(faceMeasures.widthM, faceMeasures.lengthM, 0.07);
  // Thicker than the guard, so the player's colour is what's seen of the face from either side.
  const face = new THREE.ExtrudeGeometry(faceShape, { depth: 0.024, bevelEnabled: false, curveSegments: 6 });
  face.translate(0, 0, -0.012);
  // Width along y, length along -z, the face looking along x.
  face.rotateX(-Math.PI / 2);
  face.rotateZ(-Math.PI / 2);
  paddle.add(new THREE.Mesh(face, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.45, metalness: 0.1 })));
  const guard = new THREE.ExtrudeGeometry(roundedShape(faceMeasures.widthM + 0.016, faceMeasures.lengthM + 0.016, 0.075), { depth: 0.02, bevelEnabled: false, curveSegments: 6 });
  guard.translate(0, 0, -0.01);
  guard.rotateX(-Math.PI / 2);
  guard.rotateZ(-Math.PI / 2);
  const guardMesh = new THREE.Mesh(guard, new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.6 }));
  guardMesh.scale.set(0.9, 1, 1);
  paddle.add(guardMesh);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.14, 10), new THREE.MeshStandardMaterial({ color: "#1b1b20", roughness: 0.9 }));
  grip.rotation.x = Math.PI / 2;
  // The hand holds the grip's middle, gripToFaceM from the face's.
  grip.position.z = PADDLE.gripToFaceM;
  paddle.add(grip);
  paddle.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  return paddle;
}
