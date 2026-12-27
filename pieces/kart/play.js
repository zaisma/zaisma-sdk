// The race on screen: the circuit (look/track.js), each kart and its driver (look/karts.js) where the race has them,
// drawn smoothly between its steps, wheels turning and steering, the driver's hands on the wheel; drift sparks blue then
// orange, a flame for a boost, dust off the grass; and the camera, low behind the player's kart, swinging wide into a
// drift and pulling back as the speed builds. Before a race it circles the circuit; after, it turns round the winner.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createEffects } from "./pieces/@zaisma/effects/index.js";
import { CIRCUIT_LIGHTING, buildCircuit } from "./look/track.js";
import { KART_LOOK, createDriverLook, createKartLook } from "./look/karts.js";
import { chargeOf } from "./kart.js";
import { pointAt } from "./track.js";

const EFFECT_NAMES = ["sparks_burst", "slide_dust", "exhaust_puff", "dash_burst", "confetti", "firework_burst"];
/** The chase camera: behind and above the kart, looking at a point ahead of it, wider as the speed builds. */
const CHASE = { backM: 3.3, upM: 1.42, aheadM: 3.2, lookUpM: 0.75, fieldDeg: 60, fastFieldDeg: 72, fastMPerSec: 30, swingPerSec: 5, driftSwingShare: 0.55 };
/** A kart nearer the camera than this, metres, isn't drawn. */
const NEAR_CAMERA_HIDDEN_M = 1.9;
/** A tall screen pulls further back and wider to keep the road ahead. */
const TALL_CHASE = { backM: 4.4, upM: 2.6, aheadM: 2, fieldDeg: 76, fastFieldDeg: 86 };

const turn = { from: new THREE.Vector3(), to: new THREE.Vector3(), way: new THREE.Vector3(), quaternion: new THREE.Quaternion(), parent: new THREE.Quaternion(), bone: new THREE.Quaternion() };
/** Turns bone so the way from it to its child points along way (in the world). */
function pointBone(bone, child, way) {
  bone.updateMatrixWorld(true);
  bone.getWorldPosition(turn.from);
  child.getWorldPosition(turn.to);
  turn.way.subVectors(turn.to, turn.from).normalize();
  turn.quaternion.setFromUnitVectors(turn.way, way);
  bone.parent.getWorldQuaternion(turn.parent);
  bone.getWorldQuaternion(turn.bone);
  bone.quaternion.copy(turn.parent.invert().multiply(turn.bone.premultiply(turn.quaternion)));
  bone.updateMatrixWorld(true);
}
function boneNamed(object, name) {
  let found = null;
  object.traverse((part) => {
    if (part.isBone && part.name === name && !found) found = part;
  });
  return found;
}

/** Opens the circuit in mount: { showRace(race, drivers, followIndexes), tour(), celebrate(kartIndex), whenSmooth, camera }. */
export async function startCircuit({ mount }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const scene = new THREE.Scene();
  // Light that bounces, and the mirroring it brings: off by default since lighting 7.1.
  const lighting = await createLighting({ canvas, scene, settings: { bounceEnabled: true } });
  lighting.settings.set(CIRCUIT_LIGHTING);
  const engine = lighting.engine;
  const camera = new THREE.PerspectiveCamera(CHASE.fieldDeg, 1, 0.25, 1600);
  const circuit = buildCircuit({ scene, lighting });
  const effects = createEffects({ scene, lighting, settings: { look: "glowing" } });
  await effects.load(EFFECT_NAMES);
  let isTall = false;

  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    lighting.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    isTall = camera.aspect < 0.9;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  /** Each driver's kart and body, built once and kept, by title. */
  const built = new Map();
  async function buildFor(driver) {
    if (built.has(driver.title)) return built.get(driver.title);
    const kart = createKartLook(driver, lighting);
    const { body } = await createDriverLook(driver);
    kart.object.add(body.object);
    body.object.position.set(0, KART_LOOK.seatHeightM, KART_LOOK.seatBackM);
    const bones = Object.fromEntries(["left", "right"].flatMap((side) => ["upper_arm", "lower_arm", "hand"].map((name) => [`${side}_${name}`, boneNamed(body.object, `${side}_${name}`)])));
    // The soft shadow under it hangs from a bare point at its middle: from the kart itself it'd be placed by the
    // kart's size as it stood when given, and the driver's bones throw that off.
    const shadowSpot = new THREE.Object3D();
    kart.object.add(shadowSpot);
    lighting.giveContactShadow(shadowSpot, { radiusM: 0.8 });
    const drawn = { driver, kart, body, bones, shadowSpot, dust: null, wheelSpinRad: 0, leanRad: 0, wheelTurnRad: 0 };
    kart.object.visible = false;
    scene.add(kart.object);
    lighting.giveShadows(kart.object, { canMove: true });
    built.set(driver.title, drawn);
    return drawn;
  }

  /** The race shown: { race, drawn: [...] by kart, followIndex }. */
  let shown = null;
  let mode = "tour";
  let celebratedIndex = null;
  let clockSec = 0;
  const cameraAt = new THREE.Vector3(0, 30, 60);
  const lookAt = new THREE.Vector3();
  let cameraHeadingRad = Math.PI;
  let fieldDeg = CHASE.fieldDeg;
  const gripWorld = new THREE.Vector3();
  const shoulderWorld = new THREE.Vector3();
  const elbowWay = new THREE.Vector3();
  const handWay = new THREE.Vector3();
  const kartUp = new THREE.Vector3();
  const bodyQuat = new THREE.Quaternion();
  const leanQuat = new THREE.Quaternion();
  const leanEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const bottomOffset = new THREE.Vector3();

  /** One kart this frame: full 3D pose from @zaisma/physics drawnBody, wheels, suspension lean, driver hands. */
  function drawKart(kart, drawn, deltaSec, controls) {
    const object = drawn.kart.object;
    object.visible = true;
    const speedMPerSec = Math.hypot(kart.forwardMPerSec, kart.sidewaysMPerSec);
    const wantedLeanRad = Math.max(-0.08, Math.min(0.08, -kart.turnRadPerSec * speedMPerSec * 0.004));
    drawn.leanRad += (wantedLeanRad - drawn.leanRad) * (1 - Math.exp(-deltaSec * 8));
    if (kart.rotation) {
      bodyQuat.set(kart.rotation.x, kart.rotation.y, kart.rotation.z, kart.rotation.w);
    } else {
      bodyQuat.setFromAxisAngle(kartUp.set(0, 1, 0), kart.headingRad);
    }
    leanEuler.set(kart.boostLeftSec > 0 ? -0.025 : 0, 0, drawn.leanRad);
    leanQuat.setFromEuler(leanEuler);
    object.quaternion.copy(bodyQuat).multiply(leanQuat);
    // Align visual ground-origin kart mesh to physics chassis centre (~0.39 m above tyre contact).
    bottomOffset.set(0, -0.39, 0).applyQuaternion(bodyQuat);
    object.position.set(kart.x + bottomOffset.x, (kart.y ?? 0.42) + bottomOffset.y, kart.z + bottomOffset.z);
    // Wheels: rolling with the speed (or physics spin), front knuckles steered, steering wheel turned.
    drawn.wheelSpinRad += (kart.forwardMPerSec / KART_LOOK.rearTyreRadiusM) * deltaSec;
    const wheelTurnRad = controls?.wheelTurnRad ?? kart.steerShare * 0.9;
    drawn.wheelTurnRad += (wheelTurnRad - drawn.wheelTurnRad) * (1 - Math.exp(-deltaSec * 18));
    for (const front of drawn.kart.frontWheels) {
      front.knuckle.rotation.y = -kart.steerShare * 0.42;
      front.spin.rotation.x = drawn.wheelSpinRad * (KART_LOOK.rearTyreRadiusM / KART_LOOK.frontTyreRadiusM);
    }
    for (const rear of drawn.kart.rearWheels) rear.spin.rotation.x = drawn.wheelSpinRad;
    drawn.kart.steeringWheel.rotation.z = drawn.wheelTurnRad * 1.4;
    // The flame while a boost lasts, flickering.
    drawn.kart.flame.visible = kart.boostLeftSec > 0;
    if (drawn.kart.flame.visible) drawn.kart.flame.scale.set(1, 0.8 + Math.random() * 0.6, 1);
    // The driver: sitting, then the arms pointed so each hand is on its grip.
    drawn.body.update(deltaSec);
    object.updateMatrixWorld(true);
    kartUp.set(0, 1, 0).applyQuaternion(object.quaternion);
    for (const side of ["left", "right"]) {
      const upper = drawn.bones[`${side}_upper_arm`];
      const lower = drawn.bones[`${side}_lower_arm`];
      const hand = drawn.bones[`${side}_hand`];
      if (!upper || !lower || !hand) continue;
      // The body's left is the kart's left: -1 across it.
      drawn.kart.gripAt(side === "left" ? 1 : -1, gripWorld);
      upper.getWorldPosition(shoulderWorld);
      const reachM = shoulderWorld.distanceTo(gripWorld);
      upper.updateMatrixWorld(true);
      const upperLengthM = turn.from.copy(shoulderWorld).distanceTo(lower.getWorldPosition(turn.to));
      const lowerLengthM = lower.getWorldPosition(turn.from).distanceTo(hand.getWorldPosition(turn.to));
      // The elbow: out and down from the line to the grip, by how much the arm has to bend to reach it.
      const straightM = Math.min(reachM, upperLengthM + lowerLengthM - 0.001);
      const alongM = (upperLengthM ** 2 - lowerLengthM ** 2 + straightM ** 2) / (2 * straightM);
      const outM = Math.sqrt(Math.max(0, upperLengthM ** 2 - alongM ** 2));
      handWay.subVectors(gripWorld, shoulderWorld).normalize();
      const sideWay = new THREE.Vector3().crossVectors(handWay, kartUp).normalize().multiplyScalar(side === "left" ? -1 : 1);
      const bendWay = sideWay.multiplyScalar(0.7).addScaledVector(kartUp, -0.7).normalize();
      const elbow = shoulderWorld.clone().addScaledVector(handWay, alongM).addScaledVector(bendWay, outM);
      elbowWay.subVectors(elbow, shoulderWorld).normalize();
      pointBone(upper, lower, elbowWay);
      handWay.subVectors(gripWorld, lower.getWorldPosition(turn.from)).normalize();
      pointBone(lower, hand, handWay);
    }
    // Sparks off the back tyres while a drift charges; dust off the grass while grounded.
    drawn.kart.showSparks(kart.isAirborne ? 0 : chargeOf(kart), deltaSec);
    const isDusty = !kart.isAirborne && kart.isOnGrass && speedMPerSec > 4;
    if (isDusty && !drawn.dust) drawn.dust = effects.play("slide_dust", { follow: object, positionM: { x: 0, y: 0.1, z: -0.8 }, color: "#a89a6a", scalePct: 80 });
    if (!isDusty && drawn.dust) {
      drawn.dust.stop();
      drawn.dust = null;
    }
  }

  /** The chase camera behind kart, swinging toward where it slides. */
  function chase(kart, deltaSec) {
    const setting = isTall ? { ...CHASE, ...TALL_CHASE } : CHASE;
    const speedMPerSec = Math.hypot(kart.forwardMPerSec, kart.sidewaysMPerSec);
    // The way it's going: the heading, swung part way toward its slide in a drift.
    const slideRad = Math.atan2(kart.sidewaysMPerSec, Math.max(1, kart.forwardMPerSec));
    const wantedRad = kart.headingRad - slideRad * setting.driftSwingShare;
    let stepRad = wantedRad - cameraHeadingRad;
    stepRad = Math.atan2(Math.sin(stepRad), Math.cos(stepRad));
    cameraHeadingRad += stepRad * (1 - Math.exp(-deltaSec * setting.swingPerSec));
    const fastShareNumber = Math.min(1, speedMPerSec / setting.fastMPerSec);
    const backM = setting.backM + fastShareNumber * 0.6;
    const aheadX = Math.sin(cameraHeadingRad);
    const aheadZ = Math.cos(cameraHeadingRad);
    // Held to the kart (drawn between steps, as the kart is), its swing the only lag, so the kart never shakes in it.
    const kartObject = shown.drawn[shown.followIndex].kart.object;
    const baseY = Math.max(0, kartObject.position.y);
    cameraAt.set(kartObject.position.x - aheadX * backM, baseY + setting.upM, kartObject.position.z - aheadZ * backM);
    lookAt.set(kartObject.position.x + aheadX * setting.aheadM, baseY + setting.lookUpM, kartObject.position.z + aheadZ * setting.aheadM);
    const boostDeg = kart.boostLeftSec > 0 ? 5 : 0;
    const wantedFieldDeg = setting.fieldDeg + (setting.fastFieldDeg - setting.fieldDeg) * fastShareNumber + boostDeg;
    fieldDeg += (wantedFieldDeg - fieldDeg) * (1 - Math.exp(-deltaSec * 4));
    camera.fov = fieldDeg;
    camera.updateProjectionMatrix();
    camera.position.copy(cameraAt);
    camera.lookAt(lookAt);
  }

  /** Before a race: a slow flight round the circuit, high, looking down at the road ahead. */
  function tourCamera(deltaSec) {
    const distanceM = clockSec * 9;
    const point = pointAt(distanceM);
    const ahead = pointAt(distanceM + 40);
    const wanted = new THREE.Vector3(point.x + point.tangentZ * 22, 16 + Math.sin(clockSec * 0.2) * 4, point.z - point.tangentX * 22);
    cameraAt.lerp(wanted, 1 - Math.exp(-deltaSec * 1.5));
    lookAt.lerp(new THREE.Vector3(ahead.x, 1, ahead.z), 1 - Math.exp(-deltaSec * 2));
    camera.fov = isTall ? 75 : 55;
    camera.updateProjectionMatrix();
    camera.position.copy(cameraAt);
    camera.lookAt(lookAt);
  }

  /** After the race: round the winner's kart, slowly. */
  function celebrateCamera(kart, deltaSec) {
    const angleRad = clockSec * 0.35;
    const wanted = new THREE.Vector3(kart.x + Math.sin(angleRad) * 5.5, 2.2, kart.z + Math.cos(angleRad) * 5.5);
    cameraAt.lerp(wanted, 1 - Math.exp(-deltaSec * 2.5));
    lookAt.lerp(new THREE.Vector3(kart.x, 0.7, kart.z), 1 - Math.exp(-deltaSec * 4));
    camera.fov = isTall ? 70 : 50;
    camera.updateProjectionMatrix();
    camera.position.copy(cameraAt);
    camera.lookAt(lookAt);
  }

  /** What each person's controls were this frame, for their kart's steering wheel. */
  let controlsByPerson = [];
  let crowdPct = 30;
  /** The game's own step, run each frame before anything's drawn (main.js moves the race on in it). */
  let beforeFrame = null;
  let lastMs = performance.now();
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    clockSec += deltaSec;
    beforeFrame?.(deltaSec);
    if (shown) {
      const karts = typeof shown.race.karts === "function" ? shown.race.karts() : shown.race.karts;
      karts.forEach((kart, kartIndex) => drawKart(kart, shown.drawn[kartIndex], deltaSec, kartIndex === shown.followIndex ? controlsByPerson[0] : null));
      circuit.lights.show(shown.race.stage() === "lights" ? shown.race.lightsOn() : shown.race.clockSec() < 3 ? 4 : 0);
    }
    const activeKarts = shown ? (typeof shown.race.karts === "function" ? shown.race.karts() : shown.race.karts) : null;
    if (mode === "chase" && activeKarts) chase(activeKarts[shown.followIndex], deltaSec);
    else if (mode === "celebrate" && activeKarts) celebrateCamera(activeKarts[celebratedIndex], deltaSec);
    else tourCamera(deltaSec);
    // A rival between the camera and the player's kart, or right at the camera, isn't drawn while it's there, so the
    // screen never fills with its driver.
    if (shown && mode === "chase") {
      const followed = shown.drawn[shown.followIndex].kart.object.position;
      const wayX = followed.x - camera.position.x;
      const wayZ = followed.z - camera.position.z;
      const wayM = Math.hypot(wayX, wayZ) || 1;
      shown.drawn.forEach((drawn, kartIndex) => {
        if (kartIndex === shown.followIndex) return;
        const object = drawn.kart.object;
        const offX = object.position.x - camera.position.x;
        const offZ = object.position.z - camera.position.z;
        const alongM = (offX * wayX + offZ * wayZ) / wayM;
        const acrossM = Math.abs(offX * wayZ - offZ * wayX) / wayM;
        const isBetween = alongM > -1 && alongM < wayM - 0.6 && acrossM < 1.5;
        object.visible = !isBetween && Math.hypot(offX, offZ) > NEAR_CAMERA_HIDDEN_M;
      });
    }
    // A hidden kart leaves no shadow behind: its shadow's point is a thing of its own to the lighting.
    for (const each of built.values()) each.shadowSpot.visible = each.kart.object.visible;
    circuit.update(deltaSec, clockSec, crowdPct);
    effects.update(camera, nowMs);
    lighting.render(camera, nowMs);
  }
  requestAnimationFrame(frame);

  return {
    camera,
    engine,
    /** The effects piece's, for checks: its stats say what's playing. */
    effects,
    /** A kart's drawn parts by its index in the race shown, for checks. */
    drawnOf: (kartIndex) => shown?.drawn[kartIndex] ?? null,
    whenSmooth: () => engine.whenSmooth(),
    /** Dresses a driver and builds their kart, before it's needed. */
    prepare: (driver) => buildFor(driver),
    /**
     * Shows a race: race.js's, drivers each kart's look (look/karts.js DRIVERS), followIndex the kart the camera chases
     * (null circles the circuit). Hides every kart not in it.
     */
    async showRace(race, drivers, followIndex) {
      const drawn = await Promise.all(drivers.map(buildFor));
      for (const each of built.values()) {
        each.kart.object.visible = drawn.includes(each);
        each.dust?.stop();
        each.dust = null;
      }
      shown = { race, drawn, followIndex };
      mode = followIndex === null ? "tour" : "chase";
      celebratedIndex = null;
      if (followIndex !== null) {
        const karts = typeof race.karts === "function" ? race.karts() : race.karts;
        const kart = karts[followIndex];
        cameraHeadingRad = kart.headingRad;
        cameraAt.set(kart.x - Math.sin(kart.headingRad) * 9, 4, kart.z - Math.cos(kart.headingRad) * 9);
      }
    },
    /** The race's own moments, shown: a boost, a bump, the barrier. */
    onEvent(kind, kart) {
      if (!shown) return;
      const karts = typeof shown.race.karts === "function" ? shown.race.karts() : shown.race.karts;
      const drawn = shown.drawn[karts.indexOf(kart)];
      if (!drawn) return;
      if (kind === "boost") {
        // The pipe's blue breath for as long as the boost lasts.
        drawn.exhaust?.stop();
        const exhaust = effects.play("exhaust_puff", { follow: drawn.kart.exhaustAt, positionM: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0.1, z: -1 }, color: "#6ad4ff", scalePct: 45, strengthPct: 120 });
        drawn.exhaust = exhaust;
        setTimeout(() => {
          exhaust.stop();
          if (drawn.exhaust === exhaust) drawn.exhaust = null;
        }, kart.boostLeftSec * 1000);
        effects.play("dash_burst", { positionM: { x: kart.x, y: 0.3, z: kart.z }, direction: { x: -Math.sin(kart.headingRad), y: 0, z: -Math.cos(kart.headingRad) }, scalePct: 50 });
      }
      if (kind === "barrier" || kind === "bump") effects.play("sparks_burst", { positionM: { x: kart.x, y: 0.4, z: kart.z }, scalePct: 50, strengthPct: 120 });
    },
    onFrame(step) {
      beforeFrame = step;
    },
    setControls(controls) {
      controlsByPerson = controls;
    },
    setCrowd(pct) {
      crowdPct = pct;
    },
    /** Back to circling the circuit, no race. */
    tour() {
      mode = "tour";
      shown = shown && { ...shown, followIndex: null };
    },
    /** Turns round the winner, with confetti and fireworks over the line. */
    celebrate(kartIndex) {
      if (!shown) return;
      mode = "celebrate";
      celebratedIndex = kartIndex;
      const karts = typeof shown.race.karts === "function" ? shown.race.karts() : shown.race.karts;
      const kart = karts[kartIndex];
      const color = shown.drawn[kartIndex].driver.color;
      effects.play("confetti", { positionM: { x: kart.x, y: 4, z: kart.z }, scalePct: 140 });
      const start = pointAt(0);
      for (const [index, sideM] of [-14, 14].entries()) setTimeout(() => effects.play("firework_burst", { positionM: { x: start.x - start.tangentZ * sideM, y: 20, z: start.z + start.tangentX * sideM }, color, scalePct: 180 }), index * 500);
    },
  };
}
