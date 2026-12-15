// The song on screen: the world (worlds/), the targets coming down it to meet the blades on the beat, the two blades
// with the trails of their tips, and a cut target splitting along the line it was cut, its halves flying apart with a
// burst of shards. The view is from just behind the player's eyes; the hands are below it, the blades reaching out to
// the cut plane.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createEffects } from "./pieces/@zaisma/effects/index.js";
import { APPROACH_BY_DIFFICULTY, CUT_DIRECTIONS, RULES, targetPlaceAt, targetSizeShareAt } from "./game.js";
import { buildCavern } from "./worlds/cavern.js";

const WORLD_BUILDERS = { cavern: buildCavern };
/** The worlds built so far: their songs show on the title. */
export const WORLD_NAMES = Object.keys(WORLD_BUILDERS);
/** How long a target is in sight and how fast it comes, by the run's difficulty (game.js). */
const approachOf = (run) => APPROACH_BY_DIFFICULTY[run?.difficulty] ?? APPROACH_BY_DIFFICULTY.normal;
/** How much bigger than itself a target is drawn far off: 1 + this x the square root of its share of the way still to come. */


const PLANE_Z_M = -RULES.cutPlaneDistanceM;
/** The eyes, and where the blades rest before a hand is seen. */
const EYE_M = RULES.eyeM;
const HAND_M = { left: { x: -0.26, y: 1.2, z: -0.55 }, right: { x: 0.26, y: 1.2, z: -0.55 } };
/** How far in front of the eyes a hilt is held, metres, and the longest a blade is drawn to its tip. */
const HILT_DEPTH_M = 0.8;
const MAXIMUM_BLADE_M = 1.2;
/** How far a resting blade is tipped off the eyes' line to its tip: in toward the middle (x, for the left hand) and up. */
const BLADE_REST_WAY = { x: 0.1, y: 0.28 };
/** How far a hand driven toward the screen carries the hilt with it, for each metre it reaches past REST_REACH_M. */
const STAB_CARRY_SHARE_NUMBER = 1.6;
/** How far a blade reaches from its hand: just past the plane, toward its tip. */
const BLADE_PAST_PLANE_M = 0.45;
/** How far in front of the chest a hand rests: reaching past it drives the blade toward the plane (a stab). */
const REST_REACH_M = 0.3;
/**
 * A swung blade tilts with the swing, its tip trailing the hand: radians for each metre a second the tip moves, at most
 * MAXIMUM_LEAN_RAD, closing on it at LEAN_FOLLOW_PER_SEC.
 */
const SWING_LEAN_RAD_PER_M_PER_SEC = 0.05;
const MAXIMUM_LEAN_RAD = (28 * Math.PI) / 180;
const LEAN_FOLLOW_PER_SEC = 14;
const TRAIL_POINT_COUNT = 14;
const HALF_LIFE_SEC = 0.75;

/** Opens the stage in mount: { camera, planePointOf, showRun, onEvent, setBlades, update, onFrame, whenSmooth, drop }. */
export async function startStage({ mount, worldName = "cavern" }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const scene = new THREE.Scene();
  const lighting = await createLighting({ canvas, scene });
  const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 400);
  camera.position.set(EYE_M.x, EYE_M.y, EYE_M.z);
  camera.lookAt(0, RULES.middleHeightM - 0.05, PLANE_Z_M - 6);
  scene.add(camera);
  const world = WORLD_BUILDERS[worldName]({ scene, lighting });
  lighting.settings.set(world.lighting);
  const effects = createEffects({ scene, lighting, settings: { look: "glowing" } });
  const shardNames = {};
  for (const [hand, effect] of Object.entries(world.shardEffects)) shardNames[hand] = effects.add(effect);
  await effects.load(["sparks_burst", "debris_stone"]);

  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    lighting.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    // A tall screen keeps the cut plane's width in view.
    camera.fov = camera.aspect < 1 ? Math.min(100, (2 * Math.atan(Math.tan((29 * Math.PI) / 180) / camera.aspect) * 180) / Math.PI * 0.62) : 58;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  // ---- Blades ----
  const blades = {};
  for (const hand of ["left", "right"]) {
    const color = new THREE.Color(world.bladeColors[hand]);
    const object = new THREE.Group();
    // A blade of cut crystal: four-sided, tapering to its point, its edges catching the light; a dark grip at the hand.
    // A flat blade of cut crystal: wide at the guard, a long taper, a sharp point, its edges bevelled to catch light.
    const outline = new THREE.Shape();
    outline.moveTo(-0.024, 0);
    outline.lineTo(0.024, 0);
    outline.lineTo(0.02, 0.84);
    outline.lineTo(0, 1);
    outline.lineTo(-0.02, 0.84);
    outline.closePath();
    const bladeShape = new THREE.ExtrudeGeometry(outline, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1, curveSegments: 1 });
    bladeShape.translate(0, 0, -0.002);
    const blade = new THREE.Mesh(bladeShape, new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.1, roughness: 0.22, metalness: 0.7, flatShading: true, side: THREE.DoubleSide }));
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.2, 8), new THREE.MeshStandardMaterial({ color: "#1d1820", roughness: 0.6, metalness: 0.5 }));
    grip.position.y = -0.1;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.034), new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.25, roughness: 0.35, metalness: 0.8 }));
    const bladeHolder = new THREE.Group();
    bladeHolder.add(blade);
    object.add(bladeHolder, grip, guard);
    object.position.set(HAND_M[hand].x, HAND_M[hand].y, HAND_M[hand].z);
    scene.add(object);
    // Its tip on the plane: a small ring, so the player sees where it cuts.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.05, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false }));
    scene.add(ring);
    // The trail: a ribbon along the tip's last places, fading to nothing.
    const trailGeometry = new THREE.BufferGeometry();
    const trailPositions = new Float32Array(TRAIL_POINT_COUNT * 2 * 3);
    // Each point's colour is the blade's, dimmed by how faded it is: added onto the scene, dim is see-through.
    const trailColors = new Float32Array(TRAIL_POINT_COUNT * 2 * 3);
    const indices = [];
    for (let i = 0; i < TRAIL_POINT_COUNT - 1; i += 1) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    trailGeometry.setIndex(indices);
    trailGeometry.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
    trailGeometry.setAttribute("color", new THREE.BufferAttribute(trailColors, 3));
    // A plain material the scene's light knows how to draw; a shader of our own came out solid white under it.
    const trailMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const trail = new THREE.Mesh(trailGeometry, trailMaterial);
    trail.frustumCulled = false;
    scene.add(trail);
    blades[hand] = { object, bladeHolder, blade, ring, trail, trailPositions, trailColors, trailColor: new THREE.Color(color), history: [], tip: { x: HAND_M[hand].x * 1.4, y: RULES.middleHeightM - 0.3 }, handM: null, handPlace: null, leanWay: null, isOut: false, glowSec: 0, shudderSec: 0, speedShare: 0 };
  }

  const target = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const eye = new THREE.Vector3(EYE_M.x, EYE_M.y, EYE_M.z);
  function drawBlade(hand, deltaSec) {
    const each = blades[hand];
    each.object.visible = each.isOut;
    each.ring.visible = each.isOut && !each.sword;
    each.trail.visible = each.isOut;
    if (!each.isOut) return;
    if (each.sword) return drawSword(each, deltaSec);
    // The blade is a sword held in front of the eyes: it ends at its tip on the plane (where it cuts), its hilt is where the
    // player's hand shows on the screen, and it points ahead, a little up and in, tilting with the swing. Raising the
    // hand raises the whole sword.
    const handM = each.handM;
    each.shudderSec = Math.max(0, each.shudderSec - deltaSec);
    const shudderM = each.shudderSec * 0.12;
    target.set(each.tip.x + (Math.random() - 0.5) * shudderM, each.tip.y + (Math.random() - 0.5) * shudderM, PLANE_Z_M);
    // At rest it points along the eyes' line to its tip, tipped up and in a little, so its hilt shows just below and
    // beside where it cuts.
    const restWay = target.clone().sub(eye).normalize().add(new THREE.Vector3(hand === "left" ? BLADE_REST_WAY.x : -BLADE_REST_WAY.x, BLADE_REST_WAY.y, 0)).normalize();
    // The tip's speed across the plane, from the last frame: the blade's top trails it.
    const lastPoint = each.history[0];
    const speed = lastPoint && deltaSec > 0 ? { x: (each.tip.x - lastPoint.x) / deltaSec, y: (each.tip.y - lastPoint.y) / deltaSec } : { x: 0, y: 0 };
    const speedMPerSec = Math.hypot(speed.x, speed.y);
    const leanGoal = restWay.clone();
    if (speedMPerSec > 0.05) {
      const leanRad = Math.min(MAXIMUM_LEAN_RAD, speedMPerSec * SWING_LEAN_RAD_PER_M_PER_SEC);
      // Tilting about the axis across the swing turns the blade's top back along the way it came.
      const axis = new THREE.Vector3(speed.y, -speed.x, 0).normalize();
      leanGoal.applyAxisAngle(axis, -leanRad);
    }
    if (!each.leanWay) each.leanWay = leanGoal.clone();
    else each.leanWay.lerp(leanGoal, Math.min(1, deltaSec * LEAN_FOLLOW_PER_SEC)).normalize();
    // A hand driven toward the screen past its rest carries the hilt forward with it: a stab drives the blade through.
    const forwardM = handM ? Math.max(0, -handM.z - REST_REACH_M) * STAB_CARRY_SHARE_NUMBER : 0;
    const hiltZ = Math.max(PLANE_Z_M + 0.3, EYE_M.z - HILT_DEPTH_M - forwardM);
    const reachM = Math.min(MAXIMUM_BLADE_M, (hiltZ - PLANE_Z_M) / Math.max(0.3, -each.leanWay.z));
    const handPlace = target.clone().addScaledVector(each.leanWay, -reachM);
    each.handPlace = handPlace;
    each.object.position.copy(handPlace);
    each.object.quaternion.setFromUnitVectors(up, each.leanWay);
    const lengthM = reachM + BLADE_PAST_PLANE_M + forwardM;
    each.bladeHolder.scale.set(1, lengthM, 1);
    each.glowSec = Math.max(0, each.glowSec - deltaSec);
    each.blade.material.emissiveIntensity = 0.1 + each.glowSec * 1.5;
    each.ring.position.set(each.tip.x, each.tip.y, PLANE_Z_M + 0.01);
    // The trail: where the tip has been, a ribbon from the plane to a little short of it.
    // A jump too far for a swing (a phone waking, the mouse leaving) starts the trail again.

    const movedM = lastPoint ? Math.hypot(each.tip.x - lastPoint.x, each.tip.y - lastPoint.y) : 0;
    if (movedM > 0.4) each.history.length = 0;
    // The faster the swing, the brighter and wider its trail.
    const speedGoalShareNumber = Math.min(1, movedM / Math.max(0.001, deltaSec) / RULES.heavySwingMPerSec);
    each.speedShare += (speedGoalShareNumber - each.speedShare) * Math.min(1, deltaSec * (speedGoalShareNumber > each.speedShare ? 30 : 8));
    each.history.unshift({ x: each.tip.x, y: each.tip.y, handX: handPlace.x, handY: handPlace.y, handZ: handPlace.z });
    each.history.length = Math.min(each.history.length, TRAIL_POINT_COUNT);
    for (let i = 0; i < TRAIL_POINT_COUNT; i += 1) {
      const point = each.history[Math.min(i, each.history.length - 1)];
      const innerShareNumber = 0.78 - each.speedShare * 0.12;
      const innerX = point.handX + (point.x - point.handX) * innerShareNumber;
      const innerY = point.handY + (point.y - point.handY) * innerShareNumber;
      each.trailPositions.set([point.x, point.y, PLANE_Z_M + 0.02, innerX, innerY, point.handZ + (PLANE_Z_M - point.handZ) * innerShareNumber], i * 6);
      const fadeShareNumber = (1 - i / (TRAIL_POINT_COUNT - 1)) ** 1.6;
      const strengthNumber = (0.14 + each.speedShare * 0.3) * fadeShareNumber;
      each.trailColors.set([each.trailColor.r * strengthNumber, each.trailColor.g * strengthNumber, each.trailColor.b * strengthNumber, 0, 0, 0], i * 6);
    }
    each.trail.geometry.attributes.position.needsUpdate = true;
    each.trail.geometry.attributes.color.needsUpdate = true;
  }

  /** A hand's sword in front of the camera, from its hilt along its way, and its trail between its tip and its middle. */
  const swordWay = new THREE.Vector3();
  function drawSword(each, deltaSec) {
    const { hilt, tip, way } = each.sword;
    each.shudderSec = Math.max(0, each.shudderSec - deltaSec);
    const shudderM = each.shudderSec * 0.06;
    each.object.position.set(hilt.x + (Math.random() - 0.5) * shudderM, hilt.y + (Math.random() - 0.5) * shudderM, hilt.z);
    each.object.quaternion.setFromUnitVectors(up, swordWay.set(way.x, way.y, way.z));
    each.bladeHolder.scale.set(1, RULES.swordLengthM, 1);
    each.handPlace = each.object.position;
    each.glowSec = Math.max(0, each.glowSec - deltaSec);
    each.blade.material.emissiveIntensity = 0.1 + each.glowSec * 1.5;
    const lastPoint = each.history[0];
    const movedM = lastPoint ? Math.hypot(tip.x - lastPoint.x, tip.y - lastPoint.y, tip.z - lastPoint.z) : 0;
    if (movedM > 0.4) each.history.length = 0;
    const speedGoalShareNumber = Math.min(1, (movedM * 2.4) / Math.max(0.001, deltaSec) / RULES.heavySwingMPerSec);
    each.speedShare += (speedGoalShareNumber - each.speedShare) * Math.min(1, deltaSec * (speedGoalShareNumber > each.speedShare ? 30 : 8));
    each.history.unshift({ x: tip.x, y: tip.y, z: tip.z, handX: hilt.x, handY: hilt.y, handZ: hilt.z });
    each.history.length = Math.min(each.history.length, TRAIL_POINT_COUNT);
    for (let i = 0; i < TRAIL_POINT_COUNT; i += 1) {
      const point = each.history[Math.min(i, each.history.length - 1)];
      const innerShareNumber = 0.45 - each.speedShare * 0.2;
      each.trailPositions.set([point.x, point.y, point.z, point.x + (point.handX - point.x) * (1 - innerShareNumber), point.y + (point.handY - point.y) * (1 - innerShareNumber), point.z + (point.handZ - point.z) * (1 - innerShareNumber)], i * 6);
      const fadeShareNumber = (1 - i / (TRAIL_POINT_COUNT - 1)) ** 1.6;
      const strengthNumber = (0.14 + each.speedShare * 0.3) * fadeShareNumber;
      each.trailColors.set([each.trailColor.r * strengthNumber, each.trailColor.g * strengthNumber, each.trailColor.b * strengthNumber, 0, 0, 0], i * 6);
    }
    each.trail.geometry.attributes.position.needsUpdate = true;
    each.trail.geometry.attributes.color.needsUpdate = true;
  }

  // ---- Targets ----
  // Each drawn geode is kept by a key: a note's index while a song plays, "choice:<name>" for the geodes on the title.
  let run = null;
  const drawnByKey = new Map();
  const idle = { left: [], right: [] };
  const flying = [];
  function lookFor(key, hand, sizeShareNumber = 1) {
    let drawn = drawnByKey.get(key);
    if (drawn) return drawn;
    drawn = idle[hand].pop() ?? { ...world.makeTarget(hand), hand };
    if (!drawn.object.parent) scene.add(drawn.object);
    drawn.object.visible = true;
    drawn.sizeShare = sizeShareNumber;
    drawn.object.scale.setScalar((typeof key === "string" ? world.choiceSizeM : world.targetSizeM) * sizeShareNumber);
    for (const half of drawn.halves) {
      half.position.set(0, 0, 0);
      half.quaternion.identity();
      half.scale.setScalar(1);
    }
    drawn.halves[1].rotation.y = Math.PI;
    drawn.arrow.visible = true;
    drawn.seam.visible = true;
    drawn.ring.visible = true;
    drawn.isDead = false;
    drawn.glow();
    drawn.spinRad = (Math.random() - 0.5) * 6;
    drawnByKey.set(key, drawn);
    return drawn;
  }
  function letGo(key) {
    const drawn = drawnByKey.get(key);
    if (!drawn) return;
    drawn.object.visible = false;
    drawnByKey.delete(key);
    idle[drawn.hand].push(drawn);
  }
  const placeOf = (note, songSec) => targetPlaceAt(note, songSec, run?.difficulty);
  function drawTargets(songSec, deltaSec) {
    drawFlying(deltaSec);
    drawRings(deltaSec);
    drawChoices(deltaSec);
    if (!run) return;
    for (const note of run.notes) {
      if (note.time_sec - songSec > approachOf(run).sec) break;
      if (note.status !== "coming") continue;
      if (songSec - note.time_sec > 0.6) {
        letGo(note.index);
        continue;
      }
      // One blade cuts every target, so every target wears its colour.
      const drawn = lookFor(note.index, run.isOneBlade ? "right" : note.hand);
      const isStab = note.cut_direction === "stab";
      drawn.setMark(isStab ? "stab" : run.isAnyWay ? "dot" : "arrow");
      const place = placeOf(note, songSec);
      drawn.object.position.set(place.x, place.y, place.z);
      const way = CUT_DIRECTIONS[note.cut_direction] ?? { x: 0, y: 1 };
      // It tumbles out of the dark and settles early, its arrow showing the way to cut for most of its way in.
      const settledRad = Math.atan2(-way.x, way.y);
      const tumbleShareNumber = Math.max(0, (place.share - 0.6) / 0.4) ** 2;
      drawn.object.rotation.set(tumbleShareNumber * 1.2, tumbleShareNumber * drawn.spinRad, settledRad + tumbleShareNumber * drawn.spinRad);
      // Its glow swells as its moment comes. Far off it's drawn bigger than it is, so its mark reads early from a couple of
      // metres back on a laptop; within a sword's reach of the plane it's its own size, so what's seen is what's cut.
      // Its size is game.js's, so a sword cuts it just where it shows.
      const nearShareNumber = Math.max(0, 1 - Math.abs(note.time_sec - songSec) / 0.5);
      drawn.object.scale.setScalar(world.targetSizeM * targetSizeShareAt(note, songSec, run.difficulty));
      // Its cracks stay low until its moment, so the arrow on its face reads from far off.
      drawn.glow({ stoneShare: 0.5 + nearShareNumber * 1.3, insideShare: 1 });
    }
    // Missed ones go dark and drift past, then go.
    for (const [key, drawn] of drawnByKey) {
      if (typeof key !== "number") continue;
      const note = run.notes[key];
      if (note.status === "missed") {
        if (!drawn.isDead) {
          drawn.isDead = true;
          drawn.glow({ isDead: true });
          drawn.arrow.visible = false;
          drawn.ring.visible = false;
        }
        const place = placeOf(note, songSec);
        drawn.object.position.set(place.x, place.y, place.z);
        drawn.object.rotation.x += deltaSec * 2;
        if (songSec - note.time_sec > 0.6) letGo(key);
      }
    }
  }

  // ---- Cuts ----
  /** Pieces flying off a cut or a knock: each holds still for its impact's moment, then flies, spins and shrinks away. */
  function drawFlying(deltaSec) {
    for (let i = flying.length - 1; i >= 0; i -= 1) {
      const piece = flying[i];
      if (piece.holdSec > 0) {
        piece.holdSec -= deltaSec;
        continue;
      }
      piece.ageSec += deltaSec;
      piece.object.position.addScaledVector(piece.velocity, deltaSec);
      piece.velocity.y -= 9 * deltaSec;
      piece.velocity.multiplyScalar(Math.exp(-deltaSec * 0.8));
      piece.object.rotateOnAxis(piece.spinAxis, piece.spinRadPerSec * deltaSec);
      const fadeShareNumber = Math.max(0, 1 - piece.ageSec / piece.lifeSec);
      // Nothing flies into the player's face: pieces shrink away as they near the eyes.
      const nearShareNumber = Math.max(0, Math.min(1, (-piece.object.position.z - 0.15) / 0.6));
      piece.object.scale.setScalar(piece.baseScale * fadeShareNumber ** 0.6 * nearShareNumber);
      piece.onAge?.(piece.ageSec);
      if (piece.ageSec >= piece.lifeSec) {
        piece.done();
        flying.splice(i, 1);
      }
    }
  }

  /** Shockwaves: a ring of light spreading from a hard or perfect cut. */
  const rings = [];
  const ringShape = new THREE.RingGeometry(0.93, 1, 56);
  function shockwave(placeM, color, sizeM, durationSec) {
    let ring = rings.find((each) => !each.mesh.visible);
    if (!ring) {
      ring = { mesh: new THREE.Mesh(ringShape, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })) };
      scene.add(ring.mesh);
      rings.push(ring);
    }
    ring.mesh.visible = true;
    ring.mesh.position.set(placeM.x, placeM.y, placeM.z + 0.02);
    ring.mesh.material.color.set(color);
    Object.assign(ring, { ageSec: 0, sizeM, durationSec });
  }
  function drawRings(deltaSec) {
    for (const ring of rings) {
      if (!ring.mesh.visible) continue;
      ring.ageSec += deltaSec;
      const ageShareNumber = Math.min(1, ring.ageSec / ring.durationSec);
      ring.mesh.scale.setScalar(ring.sizeM * (0.15 + (1 - (1 - ageShareNumber) ** 3) * 0.85));
      ring.mesh.material.opacity = (1 - ageShareNumber) ** 1.5 * 0.7;
      if (ageShareNumber >= 1) ring.mesh.visible = false;
    }
  }

  /**
   * A geode cut: it holds for a blink as the blade goes through (longer the harder the hit), its open face flares, then
   * its halves part along the swing's line and fly on with it. cut: { impactShare 0 to 1, centerShare 0 to 1,
   * sideSign, isPerfect }. A light cut parts gently; a hard one flies, rings out and kicks the view; off-centre, one
   * half is a sliver that flies faster. A stab (cut.isStab) drives it back the way it came: its halves burst apart and
   * away into the dark, and the shards follow.
   */
  function split(key, swingDirection, cut) {
    const drawn = drawnByKey.get(key);
    if (!drawn) return;
    drawnByKey.delete(key);
    const { hand } = drawn;
    const isChoice = typeof key === "string";
    const impact = cut.impactShare;
    const offCenterShareNumber = 1 - Math.max(0, Math.min(1, cut.centerShare));
    const center = drawn.object.position.clone();
    const baseScale = drawn.object.scale.x;
    // Turn it so its split runs along the swing.
    drawn.object.rotation.set(0, 0, Math.atan2(-swingDirection.x, swingDirection.y));
    drawn.arrow.visible = false;
    drawn.seam.visible = false;
    drawn.ring.visible = false;
    const holdSec = 0.02 + impact * 0.05 + (cut.isPerfect ? 0.02 : 0);
    let leftCount = 2;
    const along = new THREE.Vector3(swingDirection.x, swingDirection.y, 0);
    const across = new THREE.Vector3(swingDirection.y, -swingDirection.x, 0);
    for (const [halfIndex, half] of drawn.halves.entries()) {
      const sideNumber = halfIndex === 0 ? 1 : -1;
      // The half on the far side of the line from the middle is the big one.
      const isBig = sideNumber === cut.sideSign;
      const halfSizeShareNumber = isBig ? 1 + offCenterShareNumber * 0.12 : 1 - offCenterShareNumber * 0.5;
      const object = new THREE.Group();
      scene.add(object);
      object.position.copy(center).addScaledVector(across, sideNumber * 0.012);
      object.quaternion.copy(drawn.object.quaternion);
      const keepPosition = half.position.clone();
      const keepQuaternion = half.quaternion.clone();
      object.add(half);
      half.scale.setScalar(halfSizeShareNumber);
      const lightnessNumber = isBig ? 1 : 1 + offCenterShareNumber * 1.2;
      const velocity = across.clone().multiplyScalar(sideNumber * (0.7 + impact * 3.2) * lightnessNumber).addScaledVector(along, 0.6 + impact * 3.4);
      velocity.y += 0.4 + impact * 0.8;
      // A target keeps coming as it splits; a title geode just floats, so its halves leave sideways.
      velocity.z = isChoice ? 0.2 + impact * 0.3 : 1 + impact * 1.5;
      if (cut.isStab) {
        velocity.copy(across).multiplyScalar(sideNumber * (1.2 + impact * 2.4));
        velocity.y += 0.3;
        velocity.z = -(4 + impact * 6);
      }
      flying.push({
        object,
        velocity,
        baseScale,
        holdSec,
        lifeSec: HALF_LIFE_SEC * (0.8 + impact * 0.4),
        spinAxis: along.clone().normalize(),
        spinRadPerSec: sideNumber * (3 + impact * 10) * lightnessNumber,
        ageSec: 0,
        // The open face burns bright at the cut and cools as it flies.
        onAge: halfIndex === 0 ? (ageSec) => drawn.glow({ stoneShare: 0.6, insideShare: 1 + (0.8 + impact * 1.2) * Math.max(0, 1 - ageSec / 0.3) }) : null,
        done() {
          half.position.copy(keepPosition);
          half.quaternion.copy(keepQuaternion);
          half.scale.setScalar(1);
          drawn.object.add(half);
          object.removeFromParent();
          leftCount -= 1;
          if (leftCount === 0) {
            drawn.object.visible = false;
            idle[hand].push(drawn);
          }
        },
      });
    }
    drawn.glow({ stoneShare: 0.6, insideShare: 1.8 + impact * 1.2 });
    drawn.object.visible = true;
    const placeM = { x: center.x, y: center.y, z: center.z };
    const color = world.bladeColors[hand];
    // A big title geode bursts bigger, but not as much bigger as it is.
    const burstSizeShareNumber = Math.sqrt(drawn.sizeShare ?? 1);
    effects.play(shardNames[hand], { positionM: placeM, direction: cut.isStab ? { x: 0, y: 0.2, z: -1 } : { x: swingDirection.x, y: swingDirection.y, z: 0.4 }, scalePct: Math.round((50 + impact * 75 + (cut.isPerfect ? 20 : 0) + (cut.isStab ? 25 : 0)) * burstSizeShareNumber) });
    if (cut.isStab) shockwave(placeM, color, (0.3 + impact * 0.3) * burstSizeShareNumber, 0.24);
    lighting.lights.flash({ positionM: placeM, color, strengthLux: 20 + impact * 40 + (cut.isPerfect ? 20 : 0), rangeM: 1.5 + impact * 1.5, durationSec: 0.16 + impact * 0.14 });
    if (cut.isPerfect) {
      effects.play("sparks_burst", { positionM: placeM, direction: { x: swingDirection.x, y: swingDirection.y, z: 0.3 }, scalePct: 45 });
      shockwave(placeM, "#ffffff", 0.34 * burstSizeShareNumber, 0.28);
    }
    if (impact > 0.55) {
      shockwave(placeM, color, (0.2 + impact * 0.3) * burstSizeShareNumber, 0.22 + impact * 0.1);
      // The view takes the hit: a nudge along the swing that springs back.
      kick.x += swingDirection.x * impact * 0.03;
      kick.y += swingDirection.y * impact * 0.03;
    }
    blades[hand].glowSec = 0.06 + impact * 0.1 + (cut.isPerfect ? 0.05 : 0);
  }

  /** A wrong-way swing: the geode doesn't open. It's knocked away whole, dark, shedding grit; the blade shudders. */
  function knock(key, swingDirection, impact) {
    const drawn = drawnByKey.get(key);
    if (!drawn) return;
    drawnByKey.delete(key);
    const { hand } = drawn;
    const placeM = drawn.object.position.clone();
    drawn.isDead = true;
    drawn.glow({ isDead: true });
    drawn.arrow.visible = false;
    drawn.ring.visible = false;
    const holder = new THREE.Group();
    scene.add(holder);
    holder.position.copy(placeM);
    holder.quaternion.copy(drawn.object.quaternion);
    drawn.object.position.set(0, 0, 0);
    drawn.object.quaternion.identity();
    holder.add(drawn.object);
    flying.push({
      object: holder,
      velocity: new THREE.Vector3(swingDirection.x * (2 + impact * 3), swingDirection.y * (2 + impact * 3) + 1, 0.8),
      baseScale: 1,
      holdSec: 0.03,
      lifeSec: 0.7,
      spinAxis: new THREE.Vector3(-swingDirection.y, swingDirection.x, 0.3).normalize(),
      spinRadPerSec: 12,
      ageSec: 0,
      done() {
        holder.removeFromParent();
        scene.add(drawn.object);
        drawn.object.visible = false;
        idle[hand].push(drawn);
      },
    });
    blades[hand].shudderSec = 0.2;
    shakeShareNumber = Math.max(shakeShareNumber, 0.35);
  }

  // ---- Choices: big geodes on the title, cut to choose ----
  const choices = new Map();
  let choiceClockSec = 0;
  /** Shows the title's geodes: [{ name, hand, place: { x, y }, sizeShare }]; [] clears them. */
  function showChoices(list) {
    for (const name of choices.keys()) if (!list.some((each) => each.name === name)) {
      letGo(`choice:${name}`);
      choices.delete(name);
    }
    for (const [index, choice] of list.entries()) {
      const was = choices.get(choice.name);
      const drawn = lookFor(`choice:${choice.name}`, choice.hand, choice.sizeShare);
      drawn.setMark("arrow");
      drawn.arrow.visible = false;
      drawn.seam.visible = false;
      choices.set(choice.name, { ...choice, drawn, appearSec: was?.appearSec ?? -index * 0.12, phaseRad: index * 2.1 });
    }
  }
  function drawChoices(deltaSec) {
    choiceClockSec += deltaSec;
    // They throb gently on a slow beat, bob and turn, and grow in when they come.
    const beatShareNumber = (choiceClockSec / 0.5) % 1;
    const throbNumber = Math.max(0, 1 - beatShareNumber * 3);
    for (const [name, choice] of choices) {
      const { drawn } = choice;
      if (drawnByKey.get(`choice:${name}`) !== drawn) continue;
      choice.appearSec += deltaSec;
      const appearShareNumber = Math.max(0, Math.min(1, choice.appearSec / 0.5));
      const growShareNumber = appearShareNumber < 1 ? 1 - (1 - appearShareNumber) ** 3 * 1 : 1;
      drawn.object.position.set(choice.place.x, choice.place.y + Math.sin(choiceClockSec * 1.6 + choice.phaseRad) * 0.025, PLANE_Z_M);
      drawn.object.rotation.set(Math.sin(choiceClockSec * 0.7 + choice.phaseRad) * 0.25, choiceClockSec * 0.5 + choice.phaseRad, Math.sin(choiceClockSec * 0.9) * 0.1);
      drawn.object.scale.setScalar(world.choiceSizeM * choice.sizeShare * growShareNumber * (1 + throbNumber * 0.035 + (choice.isPointed ? 0.08 : 0)));
      drawn.glow({ stoneShare: 1.1 + throbNumber * 0.7 + (choice.isPointed ? 1.1 : 0), insideShare: 1 });
    }
  }

  /** Where a point on the picture is on the cut plane: { x, y } in metres. */
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -PLANE_Z_M);
  const hit = new THREE.Vector3();
  function planePointOf(xShare, yShare) {
    ray.setFromCamera(new THREE.Vector2(xShare * 2 - 1, 1 - yShare * 2), camera);
    if (!ray.ray.intersectPlane(plane, hit)) return { x: 0, y: RULES.middleHeightM };
    return { x: hit.x, y: hit.y };
  }
  /** Where a point on the cut plane is on the picture: { xShare, yShare }. */
  function screenPointOf(point) {
    const projected = new THREE.Vector3(point.x, point.y, point.z ?? PLANE_Z_M).project(camera);
    return { xShare: (projected.x + 1) / 2, yShare: (1 - projected.y) / 2 };
  }

  // ---- The frame ----
  let beforeFrame = null;
  let music = null;
  let songSec = 0;
  let shakeShareNumber = 0;
  const kick = { x: 0, y: 0 };
  let lastMs = performance.now();
  let flowMPerSec = 6;
  /** How fast the stage's time runs: 1, or less for slow motion (pictures of a cut). */
  let timeShareNumber = 1;
  let stageMs = performance.now();
  function frame(realMs) {
    requestAnimationFrame(frame);
    const realDeltaSec = Math.min(0.05, (realMs - lastMs) / 1000);
    const deltaSec = realDeltaSec * timeShareNumber;
    lastMs = realMs;
    stageMs += deltaSec * 1000;
    const nowMs = stageMs;
    // The game runs on real time; only what's drawn slows.
    beforeFrame?.(realDeltaSec);
    const wantedFlowMPerSec = music ? 5 + music.energyLevel * 4 + music.dropShare * 10 : 4;
    flowMPerSec += (wantedFlowMPerSec - flowMPerSec) * Math.min(1, deltaSec * 1.5);
    world.update(deltaSec, music, flowMPerSec);
    drawTargets(songSec, deltaSec);
    for (const hand of ["left", "right"]) drawBlade(hand, deltaSec);
    shakeShareNumber = Math.max(0, shakeShareNumber - deltaSec * 2.5);
    const kickFadeNumber = Math.exp(-deltaSec * 16);
    kick.x *= kickFadeNumber;
    kick.y *= kickFadeNumber;
    camera.position.set(EYE_M.x + kick.x + (Math.random() - 0.5) * shakeShareNumber * 0.05, EYE_M.y + kick.y + (Math.random() - 0.5) * shakeShareNumber * 0.05, EYE_M.z);
    effects.update(camera, nowMs);
    lighting.render(camera, nowMs);
  }
  requestAnimationFrame(frame);

  return {
    camera,
    world,
    planePointOf,
    screenPointOf,
    /** Each frame, before drawing: deltaSec. */
    onFrame(callback) {
      beforeFrame = callback;
    },
    /** The run to show (createRun's), or null. */
    showRun(given) {
      run = given;
      // The run judges a sword's cut against each target as it's drawn here.
      if (given) given.targetSizeM = world.targetSizeM;
      if (!given) for (const hand of ["left", "right"]) this.setBlade(hand, blades[hand].tip, false);
      for (const key of [...drawnByKey.keys()]) if (typeof key === "number") letGo(key);
    },
    showChoices,
    /** Where each title geode is on the cut plane, and how far a swing may pass from its middle and still cut it. */
    choicePlaces: () => [...choices.values()].filter((choice) => drawnByKey.has(`choice:${choice.name}`) && choice.appearSec > 0.3).map((choice) => ({ name: choice.name, place: choice.place, radiusM: RULES.targetRadiusM * choice.sizeShare * 0.9 })),
    /** The title geode a blade points at, lit up a little; null for none. */
    pointAtChoice(name) {
      for (const [each, choice] of choices) choice.isPointed = each === name;
    },
    /** A title geode cut: it splits like a target. */
    cutChoice(name, swingDirection, cut) {
      split(`choice:${name}`, swingDirection, cut);
      choices.delete(name);
    },
    /** Where the song is and how it feels, each frame. */
    setMusic(givenSongSec, givenMusic) {
      songSec = givenSongSec;
      music = givenMusic;
    },
    /** Each blade's tip on the plane, whether it's out, and where its hand is from the chest (hands.js's handM, or null for a blade without depth). */
    setBlade(hand, tip, isOut, handM = null, sword = null) {
      // sword: a hand's sword in front of the camera (game.js swordOf), drawn just where it's judged; null for a phone's or the pointer's blade.
      // A blade turning from a pointer's to a sword or back starts its trail again.
      if (Boolean(sword) !== Boolean(blades[hand].sword)) blades[hand].history.length = 0;
      blades[hand].tip = tip;
      blades[hand].isOut = isOut;
      blades[hand].handM = handM;
      blades[hand].sword = sword;
      if (!isOut) blades[hand].history.length = 0;
    },
    onEvent(event) {
      if (!run) return;
      if (event.kind === "cut") split(event.noteIndex, event.swingDirection, event);
      if (event.kind === "wrong_way") knock(event.noteIndex, event.swingDirection, event.impactShare);
      if (event.kind === "miss") shakeShareNumber = Math.max(shakeShareNumber, 0.25);
    },
    /** The drop: the world transforms, the view shakes. */
    drop() {
      world.drop();
      shakeShareNumber = 1;
    },
    /** Slow motion for pictures and checks: 1 is real time. */
    setTimeShare(share) {
      timeShareNumber = share;
    },
    /** Settles once frames come steadily, so the song starts smooth. */
    whenSmooth: () => lighting.engine.whenSmooth(),
  };
}
