// The look, part one: where the fight happens. A temple courtyard at night in the rain: wet flagstones, stone
// lanterns, the temple's steps behind the rival. Everything about how the game looks is in this folder; the fight,
// the rivals and the online play never read it, so a game made from this template swaps the folder for its own.
//
// The fight's line runs along x through the middle: the player's fighter on the -x side, the camera behind it, the
// rival on the +x side with the temple beyond.
import * as THREE from "three";

/** The night: the hour, the weather and how the picture's finished. Read by play.js once the lighting is made. */
export const ARENA_LIGHTING = {
  timeOfDayHours: 23.2,
  weather: "rain",
  weatherChangeDurationSec: 0,
  nightBrightnessPct: 150,
  eyeAdaptationEnabled: false,
  lampHalosPct: 35,
  airThicknessPct: 60,
  saturationPct: 112,
  contrastPct: 108,
  vignettePct: 40,
};
/** Where the rival stands is near +x; the camera looks that way. The courtyard's size, metres. */
const YARD_HALF_LENGTH_M = 7.5;
const YARD_HALF_WIDTH_M = 6.5;

/** A picture of flagstones, drawn once: uneven slabs in rows with dark joints. */
function flagstonePicture() {
  const sizePx = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = sizePx;
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  canvasContext.fillStyle = "#24262a";
  canvasContext.fillRect(0, 0, sizePx, sizePx);
  let seedNumber = 7;
  const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);
  const rowHeightPx = sizePx / 6;
  for (let rowIndex = 0; rowIndex < 6; rowIndex += 1) {
    let xPx = -random() * 120;
    while (xPx < sizePx) {
      const widthPx = 110 + random() * 170;
      const shadeNumber = 88 + Math.floor(random() * 34);
      const tintNumber = Math.floor(random() * 8);
      canvasContext.fillStyle = `rgb(${shadeNumber - 4 + tintNumber}, ${shadeNumber - 2}, ${shadeNumber + 6 - tintNumber})`;
      const gapPx = 7;
      canvasContext.beginPath();
      canvasContext.roundRect(xPx + gapPx / 2, rowIndex * rowHeightPx + gapPx / 2, widthPx - gapPx, rowHeightPx - gapPx, 10);
      canvasContext.fill();
      // Wear on the slab: a few soft darker patches.
      for (let patchIndex = 0; patchIndex < 3; patchIndex += 1) {
        canvasContext.fillStyle = `rgba(20, 24, 30, ${0.05 + random() * 0.08})`;
        canvasContext.beginPath();
        canvasContext.ellipse(xPx + random() * widthPx, rowIndex * rowHeightPx + random() * rowHeightPx, 20 + random() * 40, 10 + random() * 24, random() * 3, 0, Math.PI * 2);
        canvasContext.fill();
      }
      xPx += widthPx;
    }
  }
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.anisotropy = 8;
  return picture;
}

/** A stone lantern: a base, a post, a lit box and a cap. Answers the lantern and where its light sits. */
function stoneLantern(materials) {
  const lantern = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.22, 6), materials.stone);
  base.position.y = 0.11;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.9, 6), materials.stone);
  post.position.y = 0.67;
  const shelf = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.28, 0.12, 6), materials.stone);
  shelf.position.y = 1.18;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), materials.lanternLight);
  box.position.y = 1.42;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), materials.stone);
  frame.position.y = 1.62;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.36, 4), materials.stone);
  cap.position.y = 1.83;
  cap.rotation.y = Math.PI / 4;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), materials.stone);
  knob.position.y = 2.05;
  lantern.add(base, post, shelf, box, frame, cap, knob);
  return lantern;
}

/** A pine: a dark trunk and tiers of needles. */
function pine(materials, heightM) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, heightM * 0.45, 5), materials.bark);
  trunk.position.y = heightM * 0.22;
  tree.add(trunk);
  for (let tierIndex = 0; tierIndex < 3; tierIndex += 1) {
    const shareNumber = tierIndex / 3;
    const tier = new THREE.Mesh(new THREE.ConeGeometry(heightM * (0.32 - shareNumber * 0.08), heightM * 0.42, 6), materials.needles);
    tier.position.y = heightM * (0.38 + shareNumber * 0.24);
    tier.rotation.y = tierIndex;
    tree.add(tier);
  }
  return tree;
}

/** The temple across the courtyard: a stone platform, steps, red posts, a lit door and a sweeping two-tier roof. */
function temple(materials) {
  const building = new THREE.Group();
  const platform = new THREE.Mesh(new THREE.BoxGeometry(5, 0.9, 11), materials.stoneDark);
  platform.position.set(2.5, 0.45, 0);
  building.add(platform);
  for (let stepIndex = 0; stepIndex < 3; stepIndex += 1) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3 * (stepIndex + 1), 4.2), materials.stoneDark);
    step.position.set(-0.2 - (2 - stepIndex) * 0.4 + 0.4, 0.15 * (stepIndex + 1), 0);
    building.add(step);
  }
  const hall = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3, 9), materials.plaster);
  hall.position.set(3, 2.4, 0);
  building.add(hall);
  for (const zM of [-4.3, -2.6, -0.9, 0.9, 2.6, 4.3]) {
    const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.1, 8), materials.lacquer);
    postMesh.position.set(0.85, 2.45, zM);
    building.add(postMesh);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 9.6), materials.lacquer);
  beam.position.set(0.85, 3.95, 0);
  building.add(beam);
  for (const [zM, widthM] of [[0, 1.6], [-3.4, 1.1], [3.4, 1.1]]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.9, widthM), materials.paperLight);
    door.position.set(1.18, 1.85, zM);
    building.add(door);
  }
  for (const [heightM, widthM, depthM, yM] of [[1.5, 7, 13, 4.6], [1.2, 4.4, 8.4, 6.1]]) {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1, heightM, 4, 1), materials.roof);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(widthM * 0.72, 1, depthM * 0.72);
    roof.position.set(3, yM, 0);
    building.add(roof);
  }
  const upper = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 6.2), materials.plaster);
  upper.position.set(3, 5.5, 0);
  building.add(upper);
  return building;
}

/**
 * Builds the courtyard into scene with the lighting's lamps (lighting from @zaisma/lighting). Answers { level,
 * floorHeightM }: level is what casts and takes shadows.
 */
export function buildArena({ scene, lighting }) {
  const flagstones = flagstonePicture();
  flagstones.repeat.set(4, 4);
  const materials = {
    floor: new THREE.MeshStandardMaterial({ map: flagstones, roughness: 0.55, metalness: 0 }),
    stone: new THREE.MeshStandardMaterial({ color: "#7c7f83", roughness: 0.85, flatShading: true }),
    stoneDark: new THREE.MeshStandardMaterial({ color: "#4d5156", roughness: 0.85, flatShading: true }),
    wall: new THREE.MeshStandardMaterial({ color: "#5d6066", roughness: 0.9, flatShading: true }),
    wallCap: new THREE.MeshStandardMaterial({ color: "#2b3135", roughness: 0.7, flatShading: true }),
    plaster: new THREE.MeshStandardMaterial({ color: "#8a8172", roughness: 0.9, flatShading: true }),
    lacquer: new THREE.MeshStandardMaterial({ color: "#8e2a1c", roughness: 0.55, flatShading: true }),
    roof: new THREE.MeshStandardMaterial({ color: "#2c3436", roughness: 0.6, flatShading: true }),
    bark: new THREE.MeshStandardMaterial({ color: "#3a2c24", roughness: 0.95, flatShading: true }),
    needles: lighting.surfaces.foliage({ color: "#1f3a2e", heightM: 6, swayPct: 60 }),
    lanternLight: lighting.surfaces.glow({ color: "#ffb45e", strengthPct: 220 }),
    paperLight: lighting.surfaces.glow({ color: "#f5b36a", strengthPct: 70 }),
  };
  const level = new THREE.Group();
  level.name = "arena";

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(YARD_HALF_LENGTH_M * 2 + 8, YARD_HALF_WIDTH_M * 2 + 4), materials.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.x = 2;
  level.add(floor);

  // The walls on either side and behind the camera, capped with dark tiles.
  for (const [xM, zM, lengthM, isAlongX] of [[0.5, YARD_HALF_WIDTH_M, 17, true], [0.5, -YARD_HALF_WIDTH_M, 17, true], [-YARD_HALF_LENGTH_M, 0, YARD_HALF_WIDTH_M * 2, false]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(isAlongX ? lengthM : 0.5, 1.7, isAlongX ? 0.5 : lengthM), materials.wall);
    wall.position.set(xM, 0.85, zM);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(isAlongX ? lengthM + 0.2 : 0.9, 0.22, isAlongX ? 0.9 : lengthM + 0.2), materials.wallCap);
    cap.position.set(xM, 1.8, zM);
    level.add(wall, cap);
  }

  const building = temple(materials);
  building.position.x = 8.4;
  level.add(building);

  // Lanterns down both sides; each lights the stones round it and flickers a little.
  const lanternPlaces = [[-5.6, -2.9], [-5.6, 2.9], [-1.2, -3.6], [-1.2, 3.6], [3.4, -3.4], [3.4, 3.4]];
  lanternPlaces.forEach(([xM, zM], lanternIndex) => {
    const lantern = stoneLantern(materials);
    lantern.position.set(xM, 0, zM);
    lantern.rotation.y = lanternIndex * 0.3;
    level.add(lantern);
    lighting.lights.add({ positionM: { x: xM, y: 1.42, z: zM }, color: "#ffa64d", strengthLux: 70, rangeM: 5.5, flickerPct: 18, isShadowCaster: lanternIndex >= 2 && lanternIndex < 4 });
    // The two behind the camera light the near fighter's back a little more, so it never stands in the dark.
    if (lanternIndex < 2) lighting.lights.add({ positionM: { x: xM + 1.2, y: 2.2, z: zM * 0.5 }, color: "#ffc890", strengthLux: 35, rangeM: 5, haloPct: 0 });
  });
  // The temple's door light spilling onto the steps.
  lighting.lights.add({ positionM: { x: 9.2, y: 1.6, z: 0 }, color: "#ffbe73", strengthLux: 60, rangeM: 5 });

  // Pines past the walls, dark against the sky.
  let seedNumber = 3;
  const random = () => ((seedNumber = (seedNumber * 16807) % 2147483647) / 2147483647);
  for (let treeIndex = 0; treeIndex < 16; treeIndex += 1) {
    const sideNumber = treeIndex % 2 === 0 ? 1 : -1;
    const tree = pine(materials, 4.5 + random() * 3);
    tree.position.set(-6 + random() * 18, 0, sideNumber * (YARD_HALF_WIDTH_M + 1.4 + random() * 3.5));
    level.add(tree);
  }
  for (let treeIndex = 0; treeIndex < 6; treeIndex += 1) {
    const tree = pine(materials, 6 + random() * 3);
    tree.position.set(12 + random() * 4, 0, -7 + treeIndex * 2.8);
    level.add(tree);
  }
  scene.add(level);
  return { level, floorHeightM: 0 };
}
