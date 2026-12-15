// The Crystal Cavern, for dubstep and heavy bass: a rock tunnel streaming past over black water, its walls grown with
// amethyst and teal crystals that throb on every beat and flare white-hot when the drop lands. Its targets are geodes:
// rough dark stone that splits along the cut to show glowing crystal inside, in the colour of the blade that's due.
import * as THREE from "three";

/** The two blades' colours here: left and right. */
const BLADE_COLORS = { left: "#3ff5d8", right: "#ffb43a" };
const TUNNEL_RADIUS_M = 11;
const SEGMENT_LENGTH_M = 70;

/** How the light sits in the cavern: a night with no sky, thick violet air, strong bloom. */
const LIGHTING = {
  timeOfDayHours: 0,
  dayLengthMin: 0,
  weather: "clear",
  weatherChangeDurationSec: 0,
  season: "none",
  cloudsPct: 0,
  windStrengthPct: 0,
  starsEnabled: false,
  skyStrengthPct: 0,
  sunStrengthPct: 0,
  nightBrightnessPct: 12,
  exposurePct: 90,
  airEnabled: true,
  airThicknessPct: 25,
  airTintColor: "#140a26",
  fogEnabled: true,
  fogStartM: 14,
  fogEndM: 90,
  groundFogPct: 0,
  groundFogHeightM: 0.7,
  groundFogFloorM: 0,
  bloomLevel: "high",
  bloomStrengthPct: 50,
  bloomThresholdPct: 86,
  saturationPct: 106,
  contrastPct: 110,
  vignettePct: 34,
  lightShaftsLevel: "off",
  shadowsEnabled: false,
  lampHalosPct: 0,
};

/** A geode's half: rough stone outside, a glowing crystal face where it splits, made once and shared. */
/** The cracks a geode's light shows through: jagged bright lines on black, wrapped round its shell. */
function makeVeinTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, 512, 256);
  pen.strokeStyle = "#fff";
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.shadowColor = "#fff";
  for (let veinIndex = 0; veinIndex < 22; veinIndex += 1) {
    let x = Math.random() * 512;
    let y = 30 + Math.random() * 196;
    let headingRad = Math.random() * Math.PI * 2;
    pen.lineWidth = 1.5 + Math.random() * 3.5;
    pen.shadowBlur = 6 + Math.random() * 6;
    pen.globalAlpha = 0.55 + Math.random() * 0.45;
    pen.beginPath();
    pen.moveTo(x, y);
    for (let stepIndex = 0; stepIndex < 6 + Math.random() * 8; stepIndex += 1) {
      headingRad += (Math.random() - 0.5) * 1.6;
      x += Math.cos(headingRad) * (10 + Math.random() * 18);
      y += Math.sin(headingRad) * (8 + Math.random() * 14);
      pen.lineTo(x, y);
    }
    pen.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

function makeHalfGeometries() {
  const shell = new THREE.SphereGeometry(1, 9, 7, 0, Math.PI);
  shell.rotateY(Math.PI / 2);
  // Rough the stone: each corner pushed in or out a little, the same for corners that meet.
  const position = shell.attributes.position;
  const bumps = new Map();
  for (let i = 0; i < position.count; i += 1) {
    const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
    if (!bumps.has(key)) bumps.set(key, 0.86 + Math.random() * 0.2);
    const bump = Math.abs(position.getX(i)) < 0.02 ? 1 : bumps.get(key);
    position.setXYZ(i, position.getX(i) * bump, position.getY(i) * bump, position.getZ(i) * bump);
  }
  shell.computeVertexNormals();
  const face = new THREE.CircleGeometry(0.93, 9);
  face.rotateY(-Math.PI / 2);
  const core = new THREE.CircleGeometry(0.62, 7);
  core.rotateY(-Math.PI / 2);
  core.translate(-0.005, 0, 0);
  return { shell, face, core };
}

export function buildCavern({ scene, lighting }) {
  const root = new THREE.Group();
  scene.add(root);

  // ---- The tunnel: two segments of rough rock leapfrogging past ----
  const rock = new THREE.MeshStandardMaterial({ color: "#241a30", emissive: "#160c24", emissiveIntensity: 1, roughness: 0.92, metalness: 0.05, flatShading: true, side: THREE.BackSide });
  const segments = [];
  const crystalMaterials = {
    violet: new THREE.MeshStandardMaterial({ color: "#5b2aa8", emissive: "#8f4dff", emissiveIntensity: 1.2, roughness: 0.25, metalness: 0.1, flatShading: true }),
    teal: new THREE.MeshStandardMaterial({ color: "#145f63", emissive: "#2fe6d2", emissiveIntensity: 1, roughness: 0.25, metalness: 0.1, flatShading: true }),
    violetShaft: new THREE.MeshStandardMaterial({ color: "#3a1c6e", emissive: "#5a2ab0", emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.2, flatShading: true }),
    tealShaft: new THREE.MeshStandardMaterial({ color: "#0f3f45", emissive: "#1a8f86", emissiveIntensity: 0.3, roughness: 0.3, metalness: 0.2, flatShading: true }),
  };
  // A crystal column: a six-sided shaft and its pointed tip, one unit long.
  const columnShape = { shaft: new THREE.CylinderGeometry(0.5, 0.56, 0.72, 6, 1), tip: new THREE.CylinderGeometry(0, 0.5, 0.28, 6, 1) };
  columnShape.shaft.translate(0, 0.36, 0);
  columnShape.tip.translate(0, 0.86, 0);
  for (let segmentIndex = 0; segmentIndex < 2; segmentIndex += 1) {
    const segment = new THREE.Group();
    const tube = new THREE.CylinderGeometry(TUNNEL_RADIUS_M, TUNNEL_RADIUS_M, SEGMENT_LENGTH_M, 14, 12, true);
    tube.rotateX(Math.PI / 2);
    const position = tube.attributes.position;
    const shoveOf = new Map();
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      // The ends' rings meet the other segment's: left as they are.
      const isEnd = Math.abs(Math.abs(z) - SEGMENT_LENGTH_M / 2) < 0.01;
      const key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
      if (!shoveOf.has(key)) shoveOf.set(key, isEnd ? 1 : 0.78 + Math.random() * 0.4);
      const shove = shoveOf.get(key);
      position.setXYZ(i, x * shove, Math.max(-1.6, y * shove), z);
    }
    tube.computeVertexNormals();
    segment.add(new THREE.Mesh(tube, rock));
    // Crystals in clusters along the walls and roof: each cluster a few hexagonal columns fanning out from one root in
    // the rock, dark at the base and glowing toward their points.
    for (const [colorName, clusterCount] of [["violet", 26], ["teal", 14]]) {
      const columnCount = clusterCount * 5;
      const shafts = new THREE.InstancedMesh(columnShape.shaft, crystalMaterials[`${colorName}Shaft`], columnCount);
      const tips = new THREE.InstancedMesh(columnShape.tip, crystalMaterials[colorName], columnCount);
      const matrix = new THREE.Matrix4();
      const quaternion = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      let columnIndex = 0;
      for (let clusterIndex = 0; clusterIndex < clusterCount; clusterIndex += 1) {
        // Round the tunnel's wall, never in the water or straight ahead of the player.
        const angleRad = -0.2 + Math.random() * (Math.PI + 0.4);
        const alongM = (Math.random() - 0.5) * SEGMENT_LENGTH_M;
        const reachM = TUNNEL_RADIUS_M * 0.95;
        const root = new THREE.Vector3(Math.cos(angleRad) * reachM, Math.max(-0.2, Math.sin(angleRad) * reachM), alongM);
        const inward = new THREE.Vector3(-Math.cos(angleRad), -Math.sin(angleRad), 0).normalize();
        const sizeShareNumber = 0.45 + Math.random() ** 1.5 * 1.05;
        for (let clusterColumnIndex = 0; clusterColumnIndex < 5; clusterColumnIndex += 1, columnIndex += 1) {
          const lean = new THREE.Vector3((Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 1.1);
          const direction = inward.clone().add(lean).normalize();
          quaternion.setFromUnitVectors(up, direction);
          const lengthM = sizeShareNumber * (clusterColumnIndex === 0 ? 3.2 : 1 + Math.random() * 1.8);
          const widthM = sizeShareNumber * (clusterColumnIndex === 0 ? 0.55 : 0.25 + Math.random() * 0.3);
          matrix.compose(root, quaternion, new THREE.Vector3(widthM, lengthM, widthM));
          shafts.setMatrixAt(columnIndex, matrix);
          tips.setMatrixAt(columnIndex, matrix);
        }
      }
      segment.add(shafts, tips);
    }
    segment.position.z = -SEGMENT_LENGTH_M * (segmentIndex + 0.5) + 10;
    root.add(segment);
    segments.push(segment);
  }

    // Still black water: it shows only the crystals' glow, never a sky.
  const water = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL_RADIUS_M * 2.4, SEGMENT_LENGTH_M * 2.4), new THREE.MeshStandardMaterial({ color: "#05030a", roughness: 0.32, metalness: 0.2 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.05, -SEGMENT_LENGTH_M + 10);
  root.add(water);

  // ---- Light from the crystals: lamps down the tunnel that beat with the music ----
  const lamps = [];
  for (let i = 0; i < 6; i += 1) {
    const color = i % 2 ? "#2fe6d2" : "#9a5cff";
    const lamp = lighting.lights.add({ positionM: { x: (i % 2 ? 1 : -1) * 6, y: 7.5, z: -10 - i * 14 }, color, strengthLux: 45, rangeM: 18, haloPct: 0 });
    lamps.push({ lamp, color, baseLux: 45 });
  }

  // ---- Dust of crystal drifting in the air ----
  const motes = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: 900 }, (_, i) => (i % 3 === 0 ? (Math.random() - 0.5) * 18 : i % 3 === 1 ? 0.3 + Math.random() * 9 : -Math.random() * 90)), 3)),
    new THREE.PointsMaterial({ color: "#c9a8ff", size: 0.06, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  root.add(motes);

  // ---- The targets: geodes ----
  const halves = makeHalfGeometries();
  const veins = makeVeinTexture();
  const stoneOf = {};
  const ringOf = {};
  const insideOf = {};
  const coreOf = {};
  const arrowOf = {};
  for (const [hand, color] of Object.entries(BLADE_COLORS)) {
    insideOf[hand] = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.9, roughness: 0.3, flatShading: true, side: THREE.DoubleSide });
    coreOf[hand] = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.6), side: THREE.DoubleSide });
    arrowOf[hand] = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.7), toneMapped: false });
    // Dark stone with the blade's colour glowing up through its cracks, so a target says whose it is from afar.
    // Only its veins glow: dark rock elsewhere, so up close it reads as stone, not a ball of light.
    stoneOf[hand] = new THREE.MeshStandardMaterial({ color: "#3d3548", emissive: color, emissiveMap: veins, emissiveIntensity: 1, roughness: 0.85, metalness: 0.08, flatShading: true });
    ringOf[hand] = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false });
  }
  // The arrow on a geode's face: which way to cut, a bright chevron of crystal.
  const arrowShape = new THREE.Shape();
  // Broad and thick, so it reads from a couple of metres back on a laptop's screen.
  arrowShape.moveTo(0, 0.5);
  arrowShape.lineTo(0.54, -0.08);
  arrowShape.lineTo(0.22, -0.08);
  arrowShape.lineTo(0, 0.16);
  arrowShape.lineTo(-0.22, -0.08);
  arrowShape.lineTo(-0.54, -0.08);
  arrowShape.closePath();
  const arrowGeometry = new THREE.ShapeGeometry(arrowShape);
  // Where any way cuts (easy): a round mark in place of the arrow.
  const dotGeometry = new THREE.CircleGeometry(0.2, 24);
  // Where a stab goes in: a bullseye, a bright point inside a ring.
  const stabRing = new THREE.Shape().absarc(0, 0, 0.42, 0, Math.PI * 2, false);
  stabRing.holes.push(new THREE.Path().absarc(0, 0, 0.32, 0, Math.PI * 2, true));
  const stabPoint = new THREE.Shape().absarc(0, 0, 0.13, 0, Math.PI * 2, false);
  const stabGeometry = new THREE.ShapeGeometry([stabRing, stabPoint], 24);
  const ringGeometry = new THREE.RingGeometry(1.12, 1.2, 40);
  // A seam down the middle, where it splits.
  const seamGeometry = new THREE.PlaneGeometry(0.06, 1.7);

  /**
   * A geode for this hand: { object, halves: [first, second], arrow, ring, seam, glow, setMark }; its local +y is the way to cut.
   * glow({ stoneShare, insideShare, isDead }) lights it: its cracks, its open face (bright as it splits), or dark when missed.
   */
  function makeTarget(hand) {
    const object = new THREE.Group();
    const parts = [];
    // Its own materials, so one geode can flare or die without the rest.
    const stone = stoneOf[hand].clone();
    // Its own turn of the veins, so no two geodes crack alike.
    stone.emissiveMap = veins.clone();
    stone.emissiveMap.offset.set(Math.random(), (Math.random() - 0.5) * 0.3);
    stone.emissiveMap.rotation = (Math.random() - 0.5) * 0.6;
    stone.emissiveMap.needsUpdate = true;
    const inside = insideOf[hand].clone();
    const arrowMaterial = arrowOf[hand].clone();
    const ringMaterial = ringOf[hand].clone();
    const deadStone = new THREE.Color("#1c1822");
    const liveStone = stone.color.clone();
    for (const sideNumber of [1, -1]) {
      const half = new THREE.Group();
      half.add(new THREE.Mesh(halves.shell, stone));
      half.add(new THREE.Mesh(halves.face, inside));
      half.add(new THREE.Mesh(halves.core, coreOf[hand]));
      half.rotation.y = sideNumber === 1 ? 0 : Math.PI;
      object.add(half);
      parts.push(half);
    }
    const arrow = new THREE.Mesh(arrowGeometry, arrowMaterial);
    arrow.position.z = 1.04;
    arrow.scale.setScalar(1.75);
    object.add(arrow);
    // A thin ring round it in the blade's colour.
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.position.z = 0.2;
    arrow.add(ring);
    ring.scale.setScalar(1 / 1.75);
    const seam = new THREE.Mesh(seamGeometry, arrowMaterial);
    seam.position.z = 0.99;
    object.add(seam);
    function glow({ stoneShare: stoneShareNumber = 1, insideShare: insideShareNumber = 1, isDead = false } = {}) {
      stone.emissiveIntensity = isDead ? 0 : 0.9 * stoneShareNumber;
      stone.color.copy(isDead ? deadStone : liveStone);
      inside.emissiveIntensity = isDead ? 0.05 : 0.9 * insideShareNumber;
      arrowMaterial.opacity = isDead ? 0.15 : 1;
      arrowMaterial.transparent = isDead;
      ringMaterial.opacity = isDead ? 0.1 : 0.9;
    }
    /** The mark on its face: "arrow" for the way to cut, "dot" where any way cuts, "stab" where a stab goes in. */
    function setMark(markKind) {
      arrow.geometry = markKind === "dot" ? dotGeometry : markKind === "stab" ? stabGeometry : arrowGeometry;
      seam.visible = markKind === "arrow";
    }
    return { object, halves: parts, arrow, ring, seam, glow, setMark };
  }

  /** A cut geode's burst: crystal shards in the blade's colour. */
  const shardEffects = Object.fromEntries(
    Object.entries(BLADE_COLORS).map(([hand, color]) => [
      hand,
      {
        effect_format_version_number: 1,
        name: `geode_shards_${hand}`,
        summary: "A geode split open: glowing crystal shards fly out.",
        family: "debris",
        elements: [
          {
            element_kind: "particles",
            material: "magic",
            shape: "shard",
            emit: { burst_count: 26, from_kind: "sphere", from_radius_m: 0.18 },
            move: { direction_kind: "outward", spread_deg: 180, speed_m_per_sec: 5.5, speed_variation_pct: 60, gravity_pct: 40, drag_per_sec: 2 },
            fade: { life_sec: 0.8, size_over_life_m: [0.05, 0.02], size_variation_pct: 60, colors_over_life: ["#ffffff", color, color], opacity_over_life_pct: [100, 90, 0], spin_deg_per_sec: 500 },
          },
          {
            element_kind: "particles",
            material: "magic",
            emit: { burst_count: 10, from_kind: "sphere", from_radius_m: 0.08 },
            move: { direction_kind: "outward", spread_deg: 180, speed_m_per_sec: 2.4, speed_variation_pct: 40, gravity_pct: 0, drag_per_sec: 3 },
            fade: { life_sec: 0.4, size_over_life_m: [0.11, 0.03], size_variation_pct: 30, colors_over_life: [color, "#ffffff"], opacity_over_life_pct: [100, 0] },
          },
        ],
      },
    ]),
  );

  // ---- Following the music ----
  // Asleep the cavern glows violet and teal; through a build its crystals dim and flicker faster, holding their breath;
  // at the drop it wakes: the crystals burn magenta and white, the rock's veins light, the dust races. It stays awake
  // while the song stays loud, and settles back as it quietens.
  let scrollM = 0;
  let flareShareNumber = 0;
  let awakeShareNumber = 0;
  let lastBeatIndex = -1;
  let lastHalfBeatIndex = -1;
  let pulseShareNumber = 0;
  const asleep = { violet: new THREE.Color("#8f4dff"), teal: new THREE.Color("#2fe6d2"), rock: new THREE.Color("#160c24") };
  const awake = { violet: new THREE.Color("#ff3fb4"), teal: new THREE.Color("#7dfff0"), rock: new THREE.Color("#3a0f3a") };
  const white = new THREE.Color("#ffffff");
  return {
    name: "cavern",
    lighting: LIGHTING,
    bladeColors: BLADE_COLORS,
    // A target is drawn as big as the reach that cuts it (game.js's targetRadiusM); the title's geodes keep their own size.
    targetSizeM: 0.19,
    choiceSizeM: 0.2,
    shardEffects,
    makeTarget,
    /** Each frame: music is musicAt's answer (or null on the title, when the cavern idles on its own). */
    update(deltaSec, music, flowMPerSec) {
      // The tunnel streams past: faster as the song gets louder.
      scrollM += deltaSec * flowMPerSec * (1 + awakeShareNumber * 0.6);
      for (const [index, segment] of segments.entries()) {
        const z = ((scrollM + index * SEGMENT_LENGTH_M) % (SEGMENT_LENGTH_M * 2)) - SEGMENT_LENGTH_M * 1.5 + 10;
        segment.position.z = z;
      }
      const positions = motes.geometry.attributes.position;
      for (let i = 0; i < positions.count; i += 1) {
        let z = positions.getZ(i) + deltaSec * flowMPerSec * (1.3 + awakeShareNumber * 2);
        if (z > 3) z -= 93;
        positions.setZ(i, z);
      }
      positions.needsUpdate = true;
      const buildShare = music?.buildShare ?? 0;
      // Every beat a throb through the crystals; in a build, every half beat, smaller and smaller.
      if (music) {
        const halfBeatIndex = Math.floor((music.beatIndex + music.beatShare) * 2);
        if (music.beatIndex !== lastBeatIndex) {
          lastBeatIndex = music.beatIndex;
          pulseShareNumber = music.beatIndex % 4 === 0 ? 1 : 0.65;
        } else if (buildShare > 0.5 && halfBeatIndex !== lastHalfBeatIndex) pulseShareNumber = 0.5;
        lastHalfBeatIndex = halfBeatIndex;
      }
      pulseShareNumber = Math.max(0, pulseShareNumber - deltaSec * (3.2 + buildShare * 4));
      flareShareNumber = Math.max(music?.dropShare ?? 0, flareShareNumber - deltaSec * 0.8);
      const energyShareNumber = music ? music.energyLevel / 3 : 0.25;
      const awakeGoalNumber = music && music.energyLevel >= 2 && (awakeShareNumber > 0.05 || music.dropShare > 0) ? 1 : 0;
      awakeShareNumber += (awakeGoalNumber - awakeShareNumber) * Math.min(1, deltaSec * (awakeGoalNumber ? 6 : 0.25));
      const holdShareNumber = 1 - buildShare * 0.75;
      const glowIntensityNumber = ((0.35 + energyShareNumber * 0.6 + awakeShareNumber * 0.5) * holdShareNumber + pulseShareNumber * (0.35 + energyShareNumber * 0.8) + flareShareNumber * 1.1) * 0.65;
      crystalMaterials.violet.emissiveIntensity = glowIntensityNumber;
      crystalMaterials.teal.emissiveIntensity = glowIntensityNumber * 0.85;
      crystalMaterials.violetShaft.emissiveIntensity = 0.25 * holdShareNumber + glowIntensityNumber * 0.18;
      crystalMaterials.tealShaft.emissiveIntensity = 0.2 * holdShareNumber + glowIntensityNumber * 0.16;
      crystalMaterials.violet.emissive.copy(asleep.violet).lerp(awake.violet, awakeShareNumber).lerp(white, flareShareNumber * 0.35);
      crystalMaterials.violetShaft.emissive.copy(asleep.violet).lerp(awake.violet, awakeShareNumber).multiplyScalar(0.6);
      crystalMaterials.teal.emissive.copy(asleep.teal).lerp(awake.teal, awakeShareNumber);
      rock.emissive.copy(asleep.rock).lerp(awake.rock, awakeShareNumber).multiplyScalar(1 + pulseShareNumber * awakeShareNumber * 0.8);
      motes.material.size = 0.06 + awakeShareNumber * 0.05;
      motes.material.color.set("#c9a8ff").lerp(awake.violet, awakeShareNumber * 0.6);
      for (const [index, each] of lamps.entries()) {
        each.lamp.set({ strengthLux: each.baseLux * ((0.6 + energyShareNumber * 0.8) * holdShareNumber + pulseShareNumber * 0.6 + flareShareNumber * 1.5 + awakeShareNumber * 0.4), color: index % 2 ? each.color : `#${asleep.violet.clone().lerp(awake.violet, awakeShareNumber).getHexString()}` });
      }
    },
    /** The drop's moment: a flash down the tunnel. */
    drop() {
      flareShareNumber = 1;
      awakeShareNumber = Math.max(awakeShareNumber, 0.6);
      lighting.lights.flash({ positionM: { x: 0, y: 4, z: -12 }, color: "#e8d8ff", strengthLux: 80, rangeM: 30, durationSec: 0.4 });
    },
    remove() {
      root.removeFromParent();
      for (const each of lamps) each.lamp.remove();
    },
  };
}
