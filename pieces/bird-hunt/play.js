// The hunt on screen: the marsh (look/marsh.js), each bird (look/birds.js) where the hunt has it, drawn smoothly
// between its steps, wings beating, banking into its turns, tumbling when it's hit and floating once it's down; a
// puff of feathers and a splash; a shotgun for a hunter alone, kicking and pumping; and the view from the blind,
// with a small kick for each shot. Before a hunt the birds fly over the marsh on their own.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createEffects } from "./pieces/@zaisma/effects/index.js";
import { HUNTER_VIEW, buildMarsh, marshLightingFor } from "./look/marsh.js";
import { BIRD_LOOKS, createBirdLook } from "./look/birds.js";
import { createGunLook } from "./look/gun.js";
import { BIRD_KINDS, HUNT } from "./hunt.js";

const EFFECT_NAMES = ["splash_small", "water_ripple", "smoke_puff", "pickup_glow", "confetti", "firework_burst"];

/** A burst of feathers for a hit bird, in its own colours, drifting down slowly; and a quick red puff with them. */
function featherBurst(kindName, colors, isGolden) {
  return {
    effect_format_version_number: 1,
    name: `feathers_${kindName}`,
    summary: "A bird hit: feathers burst out, then drift and tumble down.",
    family: "debris",
    elements: [
      {
        element_kind: "particles",
        material: "leaf",
        emit: { burst_count: isGolden ? 34 : 22, from_kind: "sphere", from_radius_m: 0.25 },
        move: { direction_kind: "outward", spread_deg: 180, speed_m_per_sec: 3.2, speed_variation_pct: 60, gravity_pct: 12, drag_per_sec: 2.2 },
        fade: { life_sec: 2.6, size_over_life_m: [0.13, 0.11], size_variation_pct: 50, colors_over_life: colors, opacity_over_life_pct: [100, 100, 0], spin_deg_per_sec: 260 },
      },
      {
        element_kind: "particles",
        material: "mist",
        emit: { burst_count: 9, from_kind: "sphere", from_radius_m: 0.12 },
        move: { direction_kind: "outward", spread_deg: 180, speed_m_per_sec: 1.6, speed_variation_pct: 40, gravity_pct: 30, drag_per_sec: 4 },
        fade: { life_sec: 0.4, size_over_life_m: [0.18, 0.42], size_variation_pct: 40, colors_over_life: isGolden ? ["#fff2a8"] : ["#b3121f", "#7a0d16"], opacity_over_life_pct: [90, 50, 0] },
      },
    ],
  };
}

/** Opens the marsh in mount: { camera, aimRayAt, screenPointOf, showHunt, setWave, onEvent, setGun, kick, onFrame, whenSmooth }. */
export async function startMarsh({ mount }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const scene = new THREE.Scene();
  // Light that bounces, and the mirroring it brings: off by default since lighting 7.1.
  const lighting = await createLighting({ canvas, scene, settings: { bounceEnabled: true } });
  lighting.settings.set(marshLightingFor(0));
  const engine = lighting.engine;
  const camera = new THREE.PerspectiveCamera(HUNTER_VIEW.fieldDeg, 1, 0.1, 1400);
  const marsh = buildMarsh({ scene, lighting });
  const effects = createEffects({ scene, lighting, settings: { look: "glowing" } });
  await effects.load(EFFECT_NAMES);
  const burstNames = {};
  for (const [kindName, look] of Object.entries(BIRD_LOOKS)) burstNames[kindName] = effects.add(featherBurst(kindName, [look.colors.chest, look.colors.body, look.colors.wing, look.colors.back].slice(0, 4), kindName === "golden"));
  const gun = createGunLook();
  camera.add(gun.object);
  scene.add(camera);
  gun.object.visible = false;
  gun.setRaised(false);

  const lookAt = new THREE.Vector3(HUNTER_VIEW.lookAtM.x, HUNTER_VIEW.lookAtM.y, HUNTER_VIEW.lookAtM.z);
  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    lighting.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    // A tall screen sees more sky and water with a wider view up and down.
    camera.fov = camera.aspect < 1 ? HUNTER_VIEW.tallFieldDeg : HUNTER_VIEW.fieldDeg;
    camera.updateProjectionMatrix();
    gun.fit(camera);
  }
  addEventListener("resize", resize);
  resize();

  /** The birds' looks, kept and reused by kind: a bird gone hands its look back. */
  const idle = new Map(Object.keys(BIRD_LOOKS).map((kindName) => [kindName, []]));
  const drawnByBird = new Map();
  function lookFor(bird) {
    if (drawnByBird.has(bird.index)) return drawnByBird.get(bird.index);
    const look = idle.get(bird.kindName).pop() ?? createBirdLook(bird.kindName);
    look.kindName = bird.kindName;
    look.object.scale.setScalar(HUNT.birdSizeShare);
    if (!look.object.parent) {
      scene.add(look.object);
      lighting.giveShadows(look.object, { canMove: true });
    }
    look.object.visible = true;
    look.bank = 0;
    look.spinAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    look.glow?.stop();
    look.glow = bird.kindName === "golden" ? effects.play("pickup_glow", { follow: look.object, positionM: { x: 0, y: 0, z: 0 }, color: "#ffd75a", scalePct: 70 }) : null;
    drawnByBird.set(bird.index, look);
    return look;
  }
  function letGo(birdIndex) {
    const look = drawnByBird.get(birdIndex);
    if (!look) return;
    look.object.visible = false;
    look.glow?.stop();
    look.glow = null;
    drawnByBird.delete(birdIndex);
    idle.get(look.kindName).push(look);
  }

  let hunt = null;
  let beforeFrame = null;
  let clockSec = 0;
  let kickShareNumber = 0;
  let lastMs = performance.now();
  const target = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const spin = new THREE.Quaternion();

  function drawBird(bird, betweenShare, deltaSec) {
    const look = lookFor(bird);
    const object = look.object;
    object.position.set(bird.previousX + (bird.x - bird.previousX) * betweenShare, bird.previousY + (bird.y - bird.previousY) * betweenShare, bird.previousZ + (bird.z - bird.previousZ) * betweenShare);
    if (bird.status === "flying") {
      object.visible = bird.flightSec >= 0;
      // Facing where it flies, banking into its turns.
      ahead.set(bird.velocityX + bird.jinkX, bird.velocityY + bird.jinkY, bird.velocityZ);
      if (ahead.lengthSq() > 0.01) {
        const turnRadPerSec = look.lastHeadingRad === undefined ? 0 : Math.atan2(Math.sin(Math.atan2(ahead.x, ahead.z) - look.lastHeadingRad), Math.cos(Math.atan2(ahead.x, ahead.z) - look.lastHeadingRad)) / Math.max(deltaSec, 0.001);
        look.lastHeadingRad = Math.atan2(ahead.x, ahead.z);
        look.bank += (Math.max(-0.9, Math.min(0.9, -turnRadPerSec * 0.35)) - look.bank) * Math.min(1, deltaSec * 5);
        target.copy(object.position).add(ahead);
        object.lookAt(target);
        object.rotateZ(look.bank);
      }
      // Wings: a full beat climbing, a glide now and then once it's up and away.
      const gliding = bird.kindName !== "teal" && bird.flightSec > 2 && Math.sin(bird.flightSec * 0.9 + bird.weavePhaseRad) > 0.55;
      look.setFlap(bird.flapPhaseRad, gliding ? 0.85 : 1);
      if (gliding) for (const wing of look.wings) wing.shoulder.rotation.z = wing.side * 0.12;
    } else if (bird.status === "falling") {
      spin.setFromAxisAngle(look.spinAxis, bird.spinRadPerSec * deltaSec);
      object.quaternion.premultiply(spin);
      look.setFlap(bird.flapPhaseRad * 3, 0.55);
    } else if (bird.status === "floating") {
      // On its back or side on the water, settling, then slowly sinking from view.
      object.quaternion.slerp(look.restQuaternion ??= new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, Math.random() * 6, 2.6)), Math.min(1, deltaSec * 3));
      object.position.y = 0.04 + Math.sin(clockSec * 2 + bird.index) * 0.02 - Math.max(0, bird.statusSec - 3.5) * 0.12;
      look.setFlap(0, 0.15);
    } else letGo(bird.index);
  }

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.1, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    clockSec += deltaSec;
    beforeFrame?.(deltaSec);
    if (hunt) {
      const betweenShare = hunt.betweenShare();
      for (const bird of hunt.birds) {
        if (bird.status === "gone" || bird.status === "escaped") {
          if (drawnByBird.has(bird.index)) letGo(bird.index);
          continue;
        }
        drawBird(bird, betweenShare, deltaSec);
      }
    }
    // The view from the blind: still, but for a breath of sway and each shot's kick.
    kickShareNumber *= Math.exp(-deltaSec * 9);
    camera.position.set(HUNTER_VIEW.positionM.x + Math.sin(clockSec * 0.31) * 0.03, HUNTER_VIEW.positionM.y + Math.sin(clockSec * 0.47) * 0.02 + kickShareNumber * 0.04, HUNTER_VIEW.positionM.z + kickShareNumber * 0.05);
    camera.lookAt(lookAt);
    camera.rotateX(kickShareNumber * 0.012);
    camera.updateMatrixWorld(true);
    gun.update(deltaSec);
    marsh.update(deltaSec, clockSec);
    effects.update(camera, nowMs);
    lighting.render(camera, nowMs);
  }
  requestAnimationFrame(frame);

  const ray = new THREE.Raycaster();
  const point = new THREE.Vector2();
  const projected = new THREE.Vector3();
  return {
    camera,
    engine,
    effects,
    lighting,
    whenSmooth: () => engine.whenSmooth(),
    onFrame(step) {
      beforeFrame = step;
    },
    /**
     * The aim through a point of the picture, xShare and yShare from 0 to 1 across and down: { aimOrigin,
     * aimDirection } in the hunt's world. Aimed from the camera as it rests, not as a kick has it.
     */
    aimRayAt(xShare, yShare) {
      point.set(xShare * 2 - 1, 1 - yShare * 2);
      ray.setFromCamera(point, camera);
      const { origin, direction } = ray.ray;
      return { aimOrigin: { x: origin.x, y: origin.y, z: origin.z }, aimDirection: { x: direction.x, y: direction.y, z: direction.z } };
    },
    /** Where a place in the world is on the picture, shares from 0 to 1, or null behind the camera. */
    screenPointOf(place) {
      projected.set(place.x, place.y, place.z).project(camera);
      if (projected.z > 1) return null;
      return { xShare: (projected.x + 1) / 2, yShare: (1 - projected.y) / 2 };
    },
    /** Shows a hunt's birds: hunt.js's. */
    showHunt(nextHunt) {
      for (const birdIndex of [...drawnByBird.keys()]) letGo(birdIndex);
      hunt = nextHunt;
    },
    /** The dawn for a wave: the sun a little higher each wave, the mist thinning. */
    setWave(waveIndex) {
      lighting.settings.set(marshLightingFor(waveIndex));
    },
    /** The gun for a hunter alone (shown, and where it aims), or none. */
    setGun(isShown, aimShareX = 0.5, aimShareY = 0.5) {
      gun.setRaised(isShown);
      if (isShown) gun.aimAt(aimShareX, aimShareY);
    },
    /** A shot's kick: the view, and the gun's flash and recoil. */
    kick(isGunShot) {
      kickShareNumber = 1;
      if (isGunShot && gun.isRaised()) {
        gun.fire();
        const tip = gun.muzzleWorld();
        effects.play("smoke_puff", { positionM: { x: tip.x, y: tip.y, z: tip.z }, scalePct: 35, strengthPct: 70 });
      }
    },
    /** A reload on the gun: rolled over, a push per shell, then the pump. */
    startReload() {
      if (gun.isRaised()) gun.startReload();
    },
    loadShell() {
      if (gun.isRaised()) gun.loadShell();
    },
    pump() {
      if (gun.isRaised()) gun.pump();
    },
    /** The hunt's own moments, shown: feathers off a hit bird, a splash where one lands. */
    onEvent(event) {
      if (!hunt) return;
      const bird = event.birdIndex === undefined ? null : hunt.birds[event.birdIndex];
      if (!bird) return;
      if (event.kind === "hit" || event.kind === "protected_hit") {
        effects.play(burstNames[bird.kindName], { positionM: { x: bird.x, y: bird.y, z: bird.z }, scalePct: Math.max(80, (BIRD_KINDS[bird.kindName].wingspanM / 0.95) * 100 * HUNT.birdSizeShare) });
        if (bird.kindName === "golden") effects.play("firework_burst", { positionM: { x: bird.x, y: bird.y + 2, z: bird.z }, color: "#ffd75a", scalePct: 120 });
      }
      if (event.kind === "splash") {
        effects.play("splash_small", { positionM: { x: bird.x, y: 0.05, z: bird.z }, scalePct: 140 });
        effects.play("water_ripple", { positionM: { x: bird.x, y: 0.05, z: bird.z }, scalePct: 160 });
      }
    },
    /** The end of a hunt: fireworks over the marsh in the winner's colour. */
    celebrate(color) {
      for (const [index, x] of [-30, 0, 30].entries()) setTimeout(() => effects.play("firework_burst", { positionM: { x, y: 28, z: -90 }, color, scalePct: 260 }), index * 420);
    },
  };
}
