// The look, part one: the marsh at dawn. Still water out to a far treeline, beds of reeds and cattails the birds rise
// from, mud banks, an old boathouse on stilts and a dead tree, decoys bobbing in front, and the hunters' wooden blind
// along the bottom of the picture. The sun comes up through the mist over the hunt's five waves. The hunt never sees any
// of it.
import * as THREE from "three";
import { createBirdLook } from "./birds.js";

/** A misty autumn dawn, the sun low ahead and to the left; each wave the sun is a little higher and the mist thinner. */
export function marshLightingFor(waveIndex) {
  const shareNumber = waveIndex / 4;
  return {
    timeOfDayHours: 6.05 + shareNumber * 1.3,
    dayLengthMin: 0,
    sunPeakElevationDeg: 40,
    sunPathTurnDeg: 118,
    weather: "clear",
    weatherChangeDurationSec: 0,
    season: "autumn",
    cloudsPct: 34,
    windStrengthPct: 22,
    windTurnDeg: 80,
    saturationPct: 118,
    contrastPct: 106,
    warmthPct: 14,
    vignettePct: 14,
    shadeFloorPct: 18,
    groundFogPct: Math.round(50 - shareNumber * 30),
    groundFogHeightM: 2,
    groundFogFloorM: 0,
    airThicknessPct: Math.round(105 - shareNumber * 35),
    sunDiscSizePct: 160,
    lightShaftsLevel: "auto",
    lightShaftsStrengthPct: 90,
    contactShadowsPct: 0,
  };
}

/** Where the hunters stand and look: just behind the blind's rail, eyes a little over it. */
export const HUNTER_VIEW = { positionM: { x: 0, y: 1.75, z: 0.6 }, lookAtM: { x: 0, y: 5.2, z: -60 }, fieldDeg: 56, tallFieldDeg: 74 };

/** Numbers from a seed, the same every time, so the marsh is always the same marsh. */
function seeded(seed) {
  let stateNumber = seed >>> 0;
  return () => {
    stateNumber = (Math.imul(stateNumber, 1664525) + 1013904223) >>> 0;
    return stateNumber / 4294967296;
  };
}

/** A canvas made into a texture. */
function picture(widthPx, heightPx, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  draw(canvas.getContext("2d"), widthPx, heightPx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** One reed: a thin, tapering, gently bent blade, heightM tall, its root at the origin. */
function reedGeometry(heightM, widthM, bendM) {
  const segmentCount = 5;
  const positions = [];
  const indices = [];
  for (let index = 0; index <= segmentCount; index++) {
    const shareNumber = index / segmentCount;
    const halfWidthM = (widthM / 2) * (1 - shareNumber * 0.85);
    const leanM = bendM * shareNumber * shareNumber;
    positions.push(-halfWidthM, shareNumber * heightM, leanM, halfWidthM, shareNumber * heightM, leanM);
    if (index < segmentCount) {
      const baseIndex = index * 2;
      indices.push(baseIndex, baseIndex + 1, baseIndex + 2, baseIndex + 1, baseIndex + 3, baseIndex + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Builds the marsh into scene: { update(deltaSec, clockSec), decoys }. */
export function buildMarsh({ scene, lighting }) {
  const random = seeded(41);
  const between = (low, high) => low + random() * (high - low);
  const root = new THREE.Group();
  scene.add(root);

  // The water: out to the far shore, in cells about two metres across so its waves move the surface.
  const water = new THREE.Mesh(new THREE.PlaneGeometry(520, 300, 260, 150), lighting.surfaces.water({ color: "#3d5a52", deepColor: "#16261f", waveStrengthPct: 22, waveSizeM: 1.4, clarityPct: 25 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, -140);
  root.add(water);

  // Mud and grass banks: low islands the reeds stand on, and the far shore.
  const bankMaterial = new THREE.MeshStandardMaterial({ color: "#4a4a2c", roughness: 0.95 });
  const grassMaterial = new THREE.MeshStandardMaterial({ color: "#7c7440", roughness: 0.95 });
  const bankGeometry = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const islands = [];
  for (let index = 0; index < 11; index++) {
    const island = { x: between(-55, 55), z: -between(24, 85), radiusM: between(4, 9) };
    if (Math.abs(island.x) < 10 && island.z > -45) continue;
    islands.push(island);
    const mound = new THREE.Mesh(bankGeometry, bankMaterial);
    mound.scale.set(island.radiusM, 0.55, island.radiusM * between(0.5, 0.9));
    mound.position.set(island.x, -0.32, island.z);
    root.add(mound);
  }
  const farShore = new THREE.Mesh(new THREE.BoxGeometry(600, 2, 60), grassMaterial);
  farShore.position.set(0, -0.6, -235);
  root.add(farShore);
  const nearShoreLeft = new THREE.Mesh(bankGeometry, grassMaterial);
  nearShoreLeft.scale.set(30, 1.2, 16);
  nearShoreLeft.position.set(-46, -0.7, -12);
  root.add(nearShoreLeft);

  // Reeds: tall pale-gold blades in beds, swaying in the morning air, with brown cattail heads among them.
  const reedMaterial = lighting.surfaces.foliage({ color: "#b39a5c", swayPct: 90, heightM: 2.4 });
  reedMaterial.side = THREE.DoubleSide;
  const darkReedMaterial = lighting.surfaces.foliage({ color: "#6f7a3a", swayPct: 80, heightM: 2 });
  darkReedMaterial.side = THREE.DoubleSide;
  const reedShapes = [reedGeometry(2.4, 0.07, 0.35), reedGeometry(1.8, 0.06, -0.25), reedGeometry(2.9, 0.05, 0.5)];
  const cattailGeometry = new THREE.CapsuleGeometry(0.035, 0.22, 3, 6);
  const cattailMaterial = new THREE.MeshStandardMaterial({ color: "#5a3a20", roughness: 0.9 });
  const beds = [];
  /** A bed of reeds round x, z: count blades over radiusM, heightShare for its size. */
  const addBed = (x, z, radiusM, bladeCount, heightShareNumber = 1, isDark = false) => beds.push({ x, z, radiusM, count: bladeCount, heightShare: heightShareNumber, isDark });
  for (const island of islands) addBed(island.x, island.z, island.radiusM * 0.9, Math.round(island.radiusM * 26), between(0.9, 1.25), random() < 0.3);
  // The far reed belt, and the beds framing the near corners.
  for (let x = -150; x <= 150; x += 9) addBed(x + between(-3, 3), -between(108, 128), 7, 70, between(1.1, 1.6), random() < 0.4);
  // The near beds frame the picture's sides, leaving the middle open water.
  addBed(-6.5, -8, 2.6, 150, 1.05);
  addBed(-9, -13, 3.5, 170, 1.25, true);
  addBed(-14, -21, 5, 150, 1.3);
  addBed(7, -9, 2.8, 150, 1.1, true);
  addBed(10, -15, 4, 170, 1.3);
  addBed(17, -25, 5.5, 150, 1.25, true);
  for (const [shapeIndex, shape] of reedShapes.entries()) {
    for (const isDark of [false, true]) {
      const placements = [];
      for (const bed of beds) {
        if (bed.isDark !== isDark) continue;
        const bladeCountPerShape = Math.round(bed.count / reedShapes.length);
        for (let index = 0; index < bladeCountPerShape; index++) {
          const angleRad = random() * Math.PI * 2;
          const distanceM = Math.sqrt(random()) * bed.radiusM;
          placements.push({ x: bed.x + Math.cos(angleRad) * distanceM, z: bed.z + Math.sin(angleRad) * distanceM * 0.7, scale: bed.heightShare * between(0.7, 1.15) * (1 - (distanceM / bed.radiusM) * 0.35), turn: random() * Math.PI * 2 });
        }
      }
      const reeds = new THREE.InstancedMesh(shape, isDark ? darkReedMaterial : reedMaterial, placements.length);
      const matrix = new THREE.Matrix4();
      const rotation = new THREE.Quaternion();
      placements.forEach((placement, index) => {
        rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), placement.turn);
        matrix.compose(new THREE.Vector3(placement.x, -0.1, placement.z), rotation, new THREE.Vector3(placement.scale, placement.scale, placement.scale));
        reeds.setMatrixAt(index, matrix);
      });
      root.add(reeds);
      // Cattails on some of the first shape's blades.
      if (shapeIndex === 0 && !isDark) {
        const heads = new THREE.InstancedMesh(cattailGeometry, cattailMaterial, Math.ceil(placements.length / 5));
        for (let index = 0; index < heads.count; index++) {
          const placement = placements[index * 5];
          matrix.compose(new THREE.Vector3(placement.x, 2.05 * placement.scale, placement.z + 0.2 * placement.scale), rotation.identity(), new THREE.Vector3(placement.scale, placement.scale, placement.scale));
          heads.setMatrixAt(index, matrix);
        }
        root.add(heads);
      }
    }
  }

  // The far treeline: dark, soft, layered into the mist, taller toward the edges, and low hills behind.
  const treeMaterial = lighting.surfaces.foliage({ color: "#3b4a30", swayPct: 15, heightM: 18 });
  const treeGeometry = new THREE.ConeGeometry(1, 1, 7);
  treeGeometry.translate(0, 0.5, 0);
  const crownGeometry = new THREE.SphereGeometry(1, 9, 7);
  const trees = [];
  for (let x = -300; x <= 300; x += between(4, 8)) {
    const heightM = between(10, 22) + Math.abs(x) * 0.02;
    trees.push({ x, z: -between(205, 240), heightM, isRound: random() < 0.45 });
  }
  const conifers = new THREE.InstancedMesh(treeGeometry, treeMaterial, trees.filter((tree) => !tree.isRound).length);
  const crowns = new THREE.InstancedMesh(crownGeometry, treeMaterial, trees.filter((tree) => tree.isRound).length);
  let coniferIndex = 0;
  let crownIndex = 0;
  const matrix = new THREE.Matrix4();
  for (const tree of trees) {
    if (tree.isRound) {
      matrix.compose(new THREE.Vector3(tree.x, tree.heightM * 0.55, tree.z), new THREE.Quaternion(), new THREE.Vector3(tree.heightM * 0.45, tree.heightM * 0.55, tree.heightM * 0.45));
      crowns.setMatrixAt(crownIndex++, matrix);
    } else {
      matrix.compose(new THREE.Vector3(tree.x, 0, tree.z), new THREE.Quaternion(), new THREE.Vector3(tree.heightM * 0.28, tree.heightM, tree.heightM * 0.28));
      conifers.setMatrixAt(coniferIndex++, matrix);
    }
  }
  root.add(conifers, crowns);
  const hillMaterial = new THREE.MeshStandardMaterial({ color: "#4f5a52", roughness: 1 });
  for (let index = 0; index < 6; index++) {
    const hill = new THREE.Mesh(bankGeometry, hillMaterial);
    hill.scale.set(between(110, 170), between(14, 26), 40);
    hill.position.set(-260 + index * 105 + between(-20, 20), -2, -320);
    root.add(hill);
  }

  // A dead tree standing in the water on the left, and an old boathouse on stilts on the right.
  const woodMaterial = new THREE.MeshStandardMaterial({ color: "#5c5046", roughness: 0.9 });
  const darkWoodMaterial = new THREE.MeshStandardMaterial({ color: "#3e352e", roughness: 0.95 });
  const snag = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 9, 7), darkWoodMaterial);
  trunk.position.y = 4.5;
  snag.add(trunk);
  for (const [heightM, turnRad, lengthM] of [[5.5, 0.9, 3.4], [6.8, -1.1, 2.6], [7.9, 0.6, 2], [4.2, -0.7, 2.2]]) {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, lengthM, 5), darkWoodMaterial);
    branch.position.set(Math.sin(turnRad) * lengthM * 0.45, heightM + lengthM * 0.35, 0);
    branch.rotation.z = -turnRad;
    snag.add(branch);
  }
  snag.position.set(-38, -0.3, -66);
  snag.rotation.y = 0.4;
  root.add(snag);
  const boathouse = new THREE.Group();
  const shed = new THREE.Mesh(new THREE.BoxGeometry(9, 4, 7), woodMaterial);
  shed.position.y = 3.6;
  boathouse.add(shed);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 6.6, 3, 4, 1), new THREE.MeshStandardMaterial({ color: "#6b3b2b", roughness: 0.85 }));
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 0.8);
  roof.position.y = 7;
  boathouse.add(roof);
  for (const [x, z] of [[-4, -3], [4, -3], [-4, 3], [4, 3], [0, 3], [0, -3]]) {
    const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.4, 6), darkWoodMaterial);
    stilt.position.set(x, 0.6, z);
    boathouse.add(stilt);
  }
  const boathouseWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1), lighting.surfaces.glow({ color: "#ffb45a", strengthPct: 140 }));
  boathouseWindow.position.set(-2, 3.8, 3.51);
  boathouse.add(boathouseWindow);
  const jetty = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 14), woodMaterial);
  jetty.position.set(0, 1.2, 10);
  boathouse.add(jetty);
  boathouse.position.set(62, 0, -150);
  boathouse.rotation.y = -0.5;
  root.add(boathouse);
  // A line of old posts out across the water.
  for (let index = 0; index < 9; index++) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, between(1.2, 2.2), 6), darkWoodMaterial);
    post.position.set(22 + index * 4.5, 0.3, -36 - index * 6.5);
    post.rotation.z = between(-0.12, 0.12);
    root.add(post);
  }

  // Lily pads near the blind.
  const padMaterial = new THREE.MeshStandardMaterial({ color: "#6f8f3e", roughness: 0.6 });
  const padGeometry = new THREE.CircleGeometry(0.22, 12, 0.3, Math.PI * 2 - 0.6);
  padGeometry.rotateX(-Math.PI / 2);
  const pads = new THREE.InstancedMesh(padGeometry, padMaterial, 28);
  for (let index = 0; index < pads.count; index++) {
    const scale = between(0.6, 1.4);
    matrix.compose(new THREE.Vector3(between(-5, 5), 0.03, -between(5, 14)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * 6.3), new THREE.Vector3(scale, 1, scale));
    pads.setMatrixAt(index, matrix);
  }
  root.add(pads);

  // Decoys bobbing on the water in front of the blind: mallards, wings folded.
  const decoys = [];
  for (const [x, z, turnRad] of [[-4, -11, 0.4], [-1.5, -13, -0.6], [2.5, -10, 2.4], [5, -14.5, 1.2], [0.5, -17, -2.2], [-6.5, -16, 1.7]]) {
    const decoy = createBirdLook("mallard");
    decoy.setFlap(0, 0);
    decoy.object.position.set(x, 0.06, z);
    decoy.object.rotation.y = turnRad;
    decoy.object.scale.setScalar(1.15);
    root.add(decoy.object);
    decoys.push({ decoy, x, z, phaseRad: random() * 6 });
  }

  // The blind: a weathered plank rail along the bottom of the picture, with bundles of dry reeds lashed to it.
  const blind = new THREE.Group();
  const plankMaterial = new THREE.MeshStandardMaterial({
    color: "#7d6a55",
    roughness: 0.9,
    map: picture(512, 64, (canvasContext, width, height) => {
      canvasContext.fillStyle = "#8a765f";
      canvasContext.fillRect(0, 0, width, height);
      for (let index = 0; index < 70; index++) {
        canvasContext.strokeStyle = `rgba(40, 30, 22, ${0.15 + Math.random() * 0.25})`;
        canvasContext.lineWidth = 1 + Math.random() * 2;
        const y = Math.random() * height;
        canvasContext.beginPath();
        canvasContext.moveTo(0, y);
        canvasContext.bezierCurveTo(width * 0.3, y + (Math.random() - 0.5) * 8, width * 0.7, y + (Math.random() - 0.5) * 8, width, y + (Math.random() - 0.5) * 6);
        canvasContext.stroke();
      }
    }),
  });
  const rail = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.12, 0.36), plankMaterial);
  rail.position.set(0, 1.16, -0.82);
  blind.add(rail);
  const board = new THREE.Mesh(new THREE.BoxGeometry(7.5, 1.1, 0.08), plankMaterial);
  board.position.set(0, 0.58, -0.68);
  blind.add(board);
  for (const x of [-3.4, 3.4]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.5, 0.18), darkWoodMaterial);
    post.position.set(x, 0.55, -0.7);
    blind.add(post);
  }
  const bundleMaterial = lighting.surfaces.foliage({ color: "#c2a870", swayPct: 25, heightM: 1.6 });
  bundleMaterial.side = THREE.DoubleSide;
  const bundleShape = reedGeometry(1.5, 0.05, -0.12);
  const bundle = new THREE.InstancedMesh(bundleShape, bundleMaterial, 340);
  for (let index = 0; index < bundle.count; index++) {
    // Low along the rail and rising into the corners, so the middle of the view stays open.
    const sideShareNumber = Math.pow(random(), 0.7);
    const x = (random() < 0.5 ? -1 : 1) * (0.15 + sideShareNumber * 1.6);
    const scaleNumber = between(0.75, 1.0) * (0.78 + sideShareNumber * sideShareNumber * 0.62);
    matrix.compose(new THREE.Vector3(x, 0.25, -0.92 + between(-0.08, 0.04)), new THREE.Quaternion().setFromEuler(new THREE.Euler(between(-0.15, 0.1), random() * 3, between(-0.2, 0.2))), new THREE.Vector3(scaleNumber, scaleNumber, scaleNumber));
    bundle.setMatrixAt(index, matrix);
  }
  blind.add(bundle);
  root.add(blind);

  for (const part of [root]) lighting.giveShadows(part, { isCasting: true, isReceiving: true });

  return {
    decoys,
    /** Each frame: the decoys bob and turn a little on the water. */
    update(deltaSec, clockSec) {
      for (const each of decoys) {
        each.decoy.object.position.y = 0.06 + Math.sin(clockSec * 1.3 + each.phaseRad) * 0.025;
        each.decoy.object.rotation.z = Math.sin(clockSec * 1.1 + each.phaseRad) * 0.06;
        each.decoy.object.rotation.x = Math.sin(clockSec * 0.9 + each.phaseRad * 2) * 0.05;
      }
      void deltaSec;
    },
  };
}
