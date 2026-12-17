// The look, part two: the karts and who drives them. Each kart is built here from plain shapes in its driver's colours
// (a low tray, side pods, a nose with its number, fat tyres, the engine and its pipe at the back); each driver is the
// default body (@zaisma/body), sitting, hands on the wheel, in clothes from @zaisma/wardrobe. The race never sees any of it.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { HAIR_PART_URLS, createBody, eyesSettings } from "../pieces/@zaisma/body/index.js";

const wardrobe = (folder) => new URL(`../pieces/@zaisma/wardrobe/parts/${folder}/part.json`, import.meta.url).href;

/**
 * Who drives: the player's look, then the five rivals'. Each has a name for the standings, a colour for the kart and the
 * map, the kart's number, and how they look.
 */
export const DRIVERS = [
  { title: "You", color: "#2f7bff", trimColor: "#f4f4f0", number: 7, eyesName: "boy_confident", settings: { hairColor: "#2a211c", mouthName: "side_grin", skinColor: "#e0a982" }, hairName: "crop_hair", jacket: { mainColor: "#2f7bff", accentColor: "#f4f4f0" } },
];
export const RIVAL_DRIVERS = [
  { title: "Max", color: "#ffb21f", trimColor: "#1a1a22", number: 3, eyesName: "scheming", settings: { hairColor: "#b8892f", mouthName: "clenched", skinColor: "#d7a07a" }, hairName: "fighter_hair", jacket: { mainColor: "#ffb21f", accentColor: "#1a1a22" }, kit: ["round-sunglasses"] },
  { title: "Sofia", color: "#1fc28a", trimColor: "#f4f4f0", number: 11, eyesName: "heroic", settings: { hairColor: "#16151a", mouthName: "side_grin", skinColor: "#8d5a3c", shapeGirlPct: 100 }, hairName: "bob_hair", jacket: { mainColor: "#1fc28a", accentColor: "#f4f4f0" } },
  { title: "Leo", color: "#e8352e", trimColor: "#f4f4f0", number: 5, eyesName: "boy_wary", settings: { hairColor: "#7a4a22", mouthName: "unsure", skinColor: "#f0c4a0" }, hairName: "crop_hair", jacket: { mainColor: "#e8352e", accentColor: "#f4f4f0" }, kit: ["street-cap"] },
  { title: "Emma", color: "#9b5cff", trimColor: "#f4f4f0", number: 9, eyesName: "heroic", settings: { hairColor: "#c25a2a", mouthName: "smirk", skinColor: "#f2c9a6", shapeGirlPct: 100 }, hairName: "ponytail_hair", jacket: { mainColor: "#9b5cff", accentColor: "#f4f4f0" } },
  { title: "Lucas", color: "#f4f4f0", trimColor: "#e8352e", number: 1, eyesName: "boy_confident", settings: { hairColor: "#16151a", mouthName: "clenched", skinColor: "#b97a52" }, hairName: "fighter_hair", jacket: { mainColor: "#f4f4f0", accentColor: "#1a1a22" }, kit: ["round-sunglasses"] },
  { title: "Aria", color: "#ff5c8a", trimColor: "#f4f4f0", number: 14, eyesName: "heroic", settings: { hairColor: "#262030", mouthName: "side_grin", skinColor: "#e6b48e", shapeGirlPct: 100 }, hairName: "bob_hair", jacket: { mainColor: "#ff5c8a", accentColor: "#f4f4f0" } },
  { title: "Kenji", color: "#19b5c9", trimColor: "#ffcf3a", number: 8, eyesName: "boy_confident", settings: { hairColor: "#1a1a22", mouthName: "smirk", skinColor: "#e8be9c" }, hairName: "crop_hair", jacket: { mainColor: "#19b5c9", accentColor: "#ffcf3a" }, kit: ["street-cap"] },
];

/** The kart's measures, metres: from the ground, along it (+z forward), across it. */
export const KART_LOOK = {
  lengthM: 1.95,
  widthM: 1.36,
  /** The driver's seat: its top, and how far back of the kart's middle. */
  seatHeightM: 0.2,
  seatBackM: -0.18,
  /** The steering wheel's middle: how high, how far forward, its radius and how far it leans back. */
  wheelHeightM: 0.62,
  wheelForwardM: 0.34,
  wheelRadiusM: 0.15,
  wheelLeanRad: 1.0,
  frontTyreRadiusM: 0.14,
  rearTyreRadiusM: 0.16,
  /** How much the default body is grown to sit a grown-up in the seat. */
  bodyScale: 1.32,
};

/** The number on the nose: a white disc with the number big in the kart's colour. */
function numberPicture(number, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const canvasContext = canvas.getContext("2d");
  canvasContext.fillStyle = "#f7f5ef";
  canvasContext.beginPath();
  canvasContext.arc(64, 64, 60, 0, Math.PI * 2);
  canvasContext.fill();
  canvasContext.fillStyle = color === "#f4f4f0" ? "#1a1a22" : color;
  canvasContext.font = "italic 900 74px system-ui, sans-serif";
  canvasContext.textAlign = "center";
  canvasContext.textBaseline = "middle";
  canvasContext.fillText(String(number), 64, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const shared = {
  tyre: new THREE.MeshStandardMaterial({ color: "#17171a", roughness: 0.82 }),
  rim: new THREE.MeshStandardMaterial({ color: "#c9ccd2", roughness: 0.3, metalness: 0.8 }),
  frame: new THREE.MeshStandardMaterial({ color: "#2a2b30", roughness: 0.45, metalness: 0.6 }),
  seat: new THREE.MeshStandardMaterial({ color: "#1b1c21", roughness: 0.7 }),
  chrome: new THREE.MeshStandardMaterial({ color: "#d8dade", roughness: 0.2, metalness: 1 }),
};

/** One tyre on its rim, its axle along x; the rim's face shows outward on the side given (-1 left, 1 right). */
function tyre(radiusM, widthM, sideNumber) {
  const group = new THREE.Group();
  const rubber = new THREE.Mesh(new THREE.CylinderGeometry(radiusM, radiusM, widthM, 22), shared.tyre);
  rubber.rotation.z = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radiusM * 0.62, radiusM * 0.62, widthM + 0.006, 14), shared.rim);
  rim.rotation.z = Math.PI / 2;
  rim.position.x = sideNumber * 0.003;
  // A mark on the tyre's wall, so a turning wheel shows it turning.
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.01, radiusM * 0.3, 0.03), shared.frame);
  mark.position.set(sideNumber * (widthM / 2 + 0.002), radiusM * 0.78, 0);
  group.add(rubber, rim, mark);
  return group;
}

/**
 * A kart in a driver's colours: { object, frontWheels, rearWheels, steeringWheel, exhaustAt, flame, gripAt(side) }.
 * Its middle at the ground, facing +z.
 */
export function createKartLook(driver, lighting) {
  const object = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: driver.color, roughness: 0.32, metalness: 0.15 });
  const trim = new THREE.MeshStandardMaterial({ color: driver.trimColor, roughness: 0.4 });
  const { lengthM, widthM } = KART_LOOK;
  // The tray the driver sits in, and the frame's tubes.
  const tray = new THREE.Mesh(new RoundedBoxGeometry(0.72, 0.06, 1.5, 2, 0.03), shared.frame);
  tray.position.set(0, 0.1, -0.05);
  object.add(tray);
  // The side pods, in colour, with a stripe of trim.
  for (const sideNumber of [-1, 1]) {
    const pod = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.2, 0.86, 3, 0.07), paint);
    pod.position.set(sideNumber * 0.49, 0.2, -0.1);
    pod.rotation.y = sideNumber * -0.05;
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.06, 0.7, 1, 0.01), trim);
    stripe.position.set(sideNumber * 0.62, 0.22, -0.1);
    object.add(pod, stripe);
  }
  // The nose: a wedge rising toward the driver's knees, the number on its front.
  const noseShape = new THREE.Shape();
  noseShape.moveTo(-0.62, 0);
  noseShape.lineTo(0.62, 0);
  noseShape.lineTo(0.42, 0.2);
  noseShape.lineTo(-0.42, 0.2);
  noseShape.closePath();
  const nose = new THREE.Mesh(new THREE.ExtrudeGeometry(noseShape, { depth: 0.36, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), paint);
  nose.position.set(0, 0.1, lengthM / 2 - 0.42);
  object.add(nose);
  const fairing = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.36, 3, 0.08), paint);
  fairing.position.set(0, 0.3, 0.46);
  fairing.rotation.x = -0.35;
  object.add(fairing);
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.12, 24), new THREE.MeshStandardMaterial({ map: numberPicture(driver.number, driver.color), roughness: 0.5 }));
  plate.position.set(0, 0.34, lengthM / 2 + 0.015);
  plate.rotation.x = -0.25;
  object.add(plate);
  // The bumpers, front and back: chrome tubes.
  const frontBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.9, 4, 8), shared.chrome);
  frontBar.rotation.z = Math.PI / 2;
  frontBar.position.set(0, 0.14, lengthM / 2 + 0.04);
  const rearBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, widthM - 0.1, 4, 8), trim);
  rearBar.rotation.z = Math.PI / 2;
  rearBar.position.set(0, 0.22, -lengthM / 2);
  object.add(frontBar, rearBar);
  // The seat, its back up behind the driver.
  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.5, 0.12, 3, 0.05), shared.seat);
  seat.position.set(0, 0.36, KART_LOOK.seatBackM - 0.3);
  seat.rotation.x = -0.32;
  object.add(seat);
  // The engine beside the seat, its pipe out the back.
  const engine = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.24, 0.3, 2, 0.04), shared.frame);
  engine.position.set(0.34, 0.3, -0.62);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10), shared.chrome);
  head.position.set(0.34, 0.48, -0.62);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 10), shared.chrome);
  pipe.rotation.x = Math.PI / 2;
  pipe.position.set(-0.3, 0.3, -0.82);
  object.add(engine, head, pipe);
  const exhaustAt = new THREE.Object3D();
  exhaustAt.position.set(-0.3, 0.3, -1.04);
  object.add(exhaustAt);
  // The boost's flame out of the pipe: a glowing cone, hidden until a boost.
  const flameMaterial = lighting.surfaces.glow({ color: "#6ad4ff", strengthPct: 600 });
  flameMaterial.transparent = true;
  flameMaterial.depthWrite = false;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 10, 1, true), flameMaterial);
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0, -0.24);
  flame.visible = false;
  exhaustAt.add(flame);
  // The steering column and wheel, leaning back toward the driver.
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), shared.frame);
  column.position.set(0, 0.42, KART_LOOK.wheelForwardM + 0.16);
  column.rotation.x = -KART_LOOK.wheelLeanRad + 0.1;
  object.add(column);
  const steeringMount = new THREE.Group();
  steeringMount.position.set(0, KART_LOOK.wheelHeightM, KART_LOOK.wheelForwardM);
  steeringMount.rotation.x = -(Math.PI / 2 - KART_LOOK.wheelLeanRad);
  const steeringWheel = new THREE.Group();
  const rimMesh = new THREE.Mesh(new THREE.TorusGeometry(KART_LOOK.wheelRadiusM, 0.018, 8, 26), shared.seat);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), trim);
  hub.rotation.x = Math.PI / 2;
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(KART_LOOK.wheelRadiusM * 2, 0.024, 0.012), shared.seat);
  steeringWheel.add(rimMesh, hub, spoke);
  steeringMount.add(steeringWheel);
  object.add(steeringMount);
  // The tyres: thin in front on stub axles that steer, fat at the back on one axle.
  const frontWheels = [];
  const rearWheels = [];
  for (const sideNumber of [-1, 1]) {
    const knuckle = new THREE.Group();
    knuckle.position.set(sideNumber * (widthM / 2 - 0.1), KART_LOOK.frontTyreRadiusM, lengthM / 2 - 0.34);
    const front = tyre(KART_LOOK.frontTyreRadiusM, 0.14, sideNumber);
    knuckle.add(front);
    object.add(knuckle);
    frontWheels.push({ knuckle, spin: front });
    const rear = tyre(KART_LOOK.rearTyreRadiusM, 0.22, sideNumber);
    rear.position.set(sideNumber * (widthM / 2 - 0.12), KART_LOOK.rearTyreRadiusM, -lengthM / 2 + 0.3);
    object.add(rear);
    rearWheels.push({ spin: rear });
  }
  // The drift's sparks: a spray of short-lived hot specks thrown back and up off each rear tyre while a drift charges,
  // each a tapered streak along its own flight, falling as it goes, with a glow where the tyre meets the road. Thrown at
  // different moments, they sit at different heights and distances, so a still frame reads as sparks, never as a fan of
  // sticks from one point. They ride on the kart (an effect's particles stay where they're thrown, and a kart at speed
  // leaves them at once). One batch for all of them, plus the two glows: three draws while drifting, none otherwise.
  // Plain colour, past the picture's tone curve and added to what's behind, so a spark glows blue or orange.
  const sparkColors = [
    ["#1a86ff", "#3aa8ff", "#3aa8ff", "#8fd0ff"].map((color) => new THREE.Color(color)),
    ["#ff6a00", "#ff8a1a", "#ff8a1a", "#ffc46a"].map((color) => new THREE.Color(color)),
  ];
  const sparkGeometry = new THREE.OctahedronGeometry(1, 0);
  // A diamond one unit long along +z from its back tip, so scaling z sets its length and it tapers at both ends.
  sparkGeometry.scale(1, 1, 0.5).translate(0, 0, 0.5);
  const sparkMaterial = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparkCount = 48;
  const sparkBatch = new THREE.InstancedMesh(sparkGeometry, sparkMaterial, sparkCount);
  sparkBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkBatch.setColorAt(0, sparkColors[0][0]);
  sparkBatch.count = 0;
  sparkBatch.frustumCulled = false;
  object.add(sparkBatch);
  const sparkTyreZ = -lengthM / 2 + 0.3 - KART_LOOK.rearTyreRadiusM * 0.75;
  const glowTexture = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const paint = canvas.getContext("2d");
    const gradient = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.25, "rgba(255,255,255,0.55)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  })();
  const glows = [-1, 1].map((sideNumber) => {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(sideNumber * (widthM / 2 - 0.12), 0.05, sparkTyreZ);
    glow.visible = false;
    object.add(glow);
    return glow;
  });
  /** Each spark in flight: where it is and how it moves (on the kart, metres), its age and life, seconds, its colour. */
  const flying = [];
  let sparksOwedCount = 0;
  let sparksThrownCount = 0;
  const sparkMatrix = new THREE.Matrix4();
  const sparkAt = new THREE.Vector3();
  const sparkTurn = new THREE.Quaternion();
  const sparkSize = new THREE.Vector3();
  const sparkWay = new THREE.Vector3();
  const along = new THREE.Vector3(0, 0, 1);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, widthM - 0.2, 8), shared.chrome);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, KART_LOOK.rearTyreRadiusM, -lengthM / 2 + 0.3);
  object.add(axle);
  /** Where each hand grips the wheel, in the world: side -1 left, 1 right. */
  const gripAt = (sideNumber, target) => {
    target.set(sideNumber * KART_LOOK.wheelRadiusM * 0.96, 0, 0);
    return steeringWheel.localToWorld(target);
  };
  /** Throws and moves the drift's sparks for a charge (0 none, 1 blue, 2 orange); those in flight land after it ends. */
  const showSparks = (charge, deltaSec = 1 / 60) => {
    // Thrown: about 90 a second off each tyre, 120 on the orange charge.
    if (charge > 0) sparksOwedCount += deltaSec * (charge === 2 ? 240 : 180);
    while (charge > 0 && sparksOwedCount >= 1 && flying.length < sparkCount) {
      sparksOwedCount -= 1;
      sparksThrownCount += 1;
      const sideNumber = sparksThrownCount % 2 === 0 ? -1 : 1;
      const colors = sparkColors[charge - 1];
      const speedMPerSec = 2.5 + Math.random() * 3.5;
      flying.push({
        at: new THREE.Vector3(sideNumber * (widthM / 2 - 0.08) + (Math.random() - 0.5) * 0.14, 0.03, sparkTyreZ + (Math.random() - 0.5) * 0.08),
        velocity: new THREE.Vector3(sideNumber * (0.3 + Math.random() * 1.2), 1 + Math.random() * 2.6, -speedMPerSec),
        ageSec: 0,
        lifeSec: 0.12 + Math.random() * 0.2,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    sparksOwedCount = charge > 0 ? Math.min(sparksOwedCount, 1) : 0;
    // Flying: each falls as it goes and is gone at the end of its life or on the road.
    let shownCount = 0;
    for (let index = flying.length - 1; index >= 0; index -= 1) {
      const spark = flying[index];
      spark.ageSec += deltaSec;
      spark.velocity.y -= 9.8 * deltaSec;
      spark.at.addScaledVector(spark.velocity, deltaSec);
      if (spark.ageSec >= spark.lifeSec || spark.at.y < 0) {
        flying.splice(index, 1);
        continue;
      }
      // A streak from where it is back along where it came from, as long as its last few hundredths of a second, thinning out as it dies.
      const speedMPerSec = spark.velocity.length();
      const lengthM = Math.min(0.42, Math.max(0.07, speedMPerSec * 0.045));
      const thicknessM = 0.034 * (1 - (spark.ageSec / spark.lifeSec) * 0.6);
      sparkWay.copy(spark.velocity).divideScalar(speedMPerSec);
      sparkTurn.setFromUnitVectors(along, sparkWay);
      sparkAt.copy(spark.at).addScaledVector(sparkWay, -lengthM);
      sparkSize.set(thicknessM, thicknessM, lengthM);
      sparkMatrix.compose(sparkAt, sparkTurn, sparkSize);
      sparkBatch.setMatrixAt(shownCount, sparkMatrix);
      sparkBatch.setColorAt(shownCount, spark.color);
      shownCount += 1;
    }
    sparkBatch.count = shownCount;
    sparkBatch.instanceMatrix.needsUpdate = true;
    if (sparkBatch.instanceColor) sparkBatch.instanceColor.needsUpdate = true;
    // The glow where each tyre scrapes, flickering.
    for (const glow of glows) {
      glow.visible = charge > 0;
      if (!glow.visible) continue;
      glow.material.color.copy(sparkColors[charge - 1][0]);
      glow.scale.setScalar((charge === 2 ? 0.62 : 0.5) * (0.8 + Math.random() * 0.4));
    }
  };
  return { object, frontWheels, rearWheels, steeringWheel, exhaustAt, flame, gripAt, showSparks };
}

/** A driver, dressed and sitting: { body }. */
export async function createDriverLook(driver) {
  const body = await createBody({
    settings: { ...eyesSettings(driver.eyesName), ...driver.settings },
    hairPartUrl: HAIR_PART_URLS[driver.hairName],
    outfitPartUrls: ["streak-windbreaker", "joggers", "running-shoes", ...(driver.kit ?? [])].map(wardrobe),
  });
  body.setPartColors("streak_windbreaker", driver.jacket);
  body.setPartColors("joggers", { mainColor: "#22232a" });
  body.setPartColors("running_shoes", { mainColor: "#f4f4f0", accentColor: driver.color });
  body.object.scale.setScalar(KART_LOOK.bodyScale);
  body.object.traverse((mesh) => {
    if (mesh.isMesh) mesh.castShadow = true;
  });
  body.playMovement({ speedMPerSec: 0, isOnGround: true, movementMode: "sit", isLeftHandHolding: true, isRightHandHolding: true }, { isCut: true });
  return { body };
}
