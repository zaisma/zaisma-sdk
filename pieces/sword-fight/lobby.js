// The courtyard: where a player walks between fights, seen from behind with the camera piece (it orbits, zooms and
// keeps in front of the walls), and picks one by walking
// into its ring. The ladder's ring starts the five rivals; the duel ring waits for whoever else steps into it and the
// game server pairs the two into a fight room of their own; the friend's ring makes a private fight room to share.
// Online, everyone in the courtyard walks in the same one (a room labelled Room: Lobby, online.js): each game tells
// the game server where its player walks, and draws everyone else where the game server says.
import * as THREE from "three";
import { createLighting } from "./pieces/@zaisma/lighting/index.js";
import { createCamera } from "./pieces/@zaisma/camera/index.js";
import { createNet, eventsKind } from "./pieces/@zaisma/net/index.js";
import { motionKind } from "./pieces/@zaisma/motion-online/index.js";
import { fightMotion } from "./moving.js";
import { COURTYARD_EVENT_NAME, EVENT_NAMES, RING_EVENT_NAME, WHERE_EVENT_NAME, readCourtyard } from "./online.js";
import { ARENA_LIGHTING, buildArena } from "./look/arena.js";
import { createFighterLook } from "./look/fighters.js";

/**
 * The rings, where they lie on the courtyard floor (x toward the gate, z to the right as one faces the temple),
 * metres, how wide, and what each says. isOnline rings show only with rooms.
 */
const RINGS = [
  { ringName: "ladder", title: "Ladder", line: "Five rivals, one after another", xM: -3.4, zM: 0, radiusM: 1.25, color: "#e0b866", isOnline: false },
  { ringName: "duel", title: "Duel", line: "One on one with whoever steps in", xM: 0.6, zM: -3.6, radiusM: 1.25, color: "#ff9a6e", isOnline: true },
  { ringName: "friend", title: "Friend", line: "A private fight: share the link", xM: 0.6, zM: 3.6, radiusM: 1.25, color: "#7fb0ff", isOnline: true },
];
/** Where players come in, spread along the gate so no two stand in one place, and the walls a walker keeps inside, metres. */
const START_M = [3.8, 0];
const START_SPREAD_M = 4;
const INSIDE_X_M = [-6.6, 7.6];
const INSIDE_Z_M = [-5.8, 5.8];
/** How fast a walker walks, metres a second, and turns to face where it goes, per second. */
const WALK_SPEED_M_PER_SEC = 3.2;
const TURN_RATE_PER_SEC = 10;
/** How far the camera stands from the walker to begin with, metres; the player zooms from there. */
const CAMERA_DISTANCE_M = 3.6;
/** The courtyard's inside, for the camera's walls: from the temple's wall to past the gate, and wall to wall, metres. */
const CAMERA_INSIDE_X_M = [-7.2, 8.4];
const CAMERA_INSIDE_Z_M = [-6.2, 6.2];
/** How long a walker stands in a ring before it counts, seconds: walking across one doesn't. */
const RING_HOLD_DURATION_SEC = 0.8;
/** How often a game tells where its walker is, milliseconds. */
const WHERE_GAP_MS = 100;
/** The looks other walkers wear, chosen by their player's id. */
const WALKER_LOOK_NAMES = ["rival_friend", "recruit", "fencer", "counter", "champion"];
/** How many other walkers are drawn at most: the nearest. */
const MAXIMUM_DRAWN_WALKER_COUNT = 10;

/** A ring on the floor: a glowing band and a soft disc that brighten while someone stands in it. */
function ringObject(ring) {
  const group = new THREE.Group();
  const band = new THREE.Mesh(new THREE.RingGeometry(ring.radiusM - 0.07, ring.radiusM, 64), new THREE.MeshBasicMaterial({ color: ring.color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(ring.radiusM, 48), new THREE.MeshBasicMaterial({ color: ring.color, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const mesh of [band, disc]) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.userData.canCastShadow = false;
    group.add(mesh);
  }
  band.position.y = 0.02;
  disc.position.y = 0.015;
  group.position.set(ring.xM, 0, ring.zM);
  return { group, band, disc };
}

/** A name or a ring's title over the scene, kept where its place in the world shows. */
function createTag(overlay, className, html) {
  const element = document.createElement("div");
  element.className = className;
  element.innerHTML = html;
  overlay.append(element);
  return element;
}

/**
 * Opens the courtyard in mount. room is the courtyard's room, or null to walk it alone (the ladder only); controls
 * (controls.js) give the walk; sound (sound.js) plays everyone's steps; lookName dresses the player's walker. onRing(ringName) is told when the player has
 * stood in a ring long enough: "ladder", "friend" or "duel". isReady() says whether the player may fight now (their
 * phone and camera are still there): the duel ring asks the game server to pair them only then, and the room's "move"
 * follows, which main.js takes. Answers { whenSmooth, setWaiting(text), stop }.
 */
export async function startLobby({ mount, room, controls, sound = null, lookName = "hero", onRing = () => {}, isReady = () => true }) {
  const net = room ? createNet(room, { authorityKind: "server", ticksPerSec: 30 }) : null;
  if (net) net.use(motionKind(fightMotion));
  const words = net ? net.use(eventsKind({ eventNames: EVENT_NAMES })) : null;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const overlay = document.createElement("div");
  overlay.className = "tags";
  mount.append(overlay);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200);
  sound?.listenFrom(camera);
  const lighting = await createLighting({ canvas, scene });
  lighting.settings.set(ARENA_LIGHTING);
  const arena = buildArena({ scene, lighting });
  lighting.giveShadows(arena.level);

  const rings = RINGS.filter((ring) => !ring.isOnline || room).map((ring) => {
    const drawn = ringObject(ring);
    scene.add(drawn.group);
    const tag = createTag(overlay, "tag ring-tag", `<b>${ring.title}</b><span>${ring.line}</span>`);
    return { ...ring, ...drawn, tag };
  });

  async function walkerBody(walkerLookName) {
    const { body } = await createFighterLook(walkerLookName, { bladeStartM: 0.2 });
    scene.add(body.object);
    lighting.giveContactShadow(body.object);
    return body;
  }
  const startZPositionM = START_M[1] + (Math.random() - 0.5) * START_SPREAD_M;
  const me = { body: await walkerBody(lookName), xM: START_M[0], zM: startZPositionM, yawRad: -Math.PI / 2, speedMPerSec: 0 };
  /** Everyone else in the courtyard, by player id: where the game server last said, and where they're drawn. */
  const walkers = new Map();
  if (words) {
    words.on(COURTYARD_EVENT_NAME, (payload, fromPlayerId) => {
      if (fromPlayerId !== null) return;
      const told = readCourtyard(payload);
      if (!told) return;
      const seenIds = new Set();
      for (const where of told.walkers) {
        if (where.playerId === room.me.id) continue;
        seenIds.add(where.playerId);
        const walker = walkers.get(where.playerId) ?? { body: null, isDressing: false, xM: where.xM, zM: where.zM, yawRad: where.yawRad, tag: null };
        Object.assign(walker, { toldM: [where.xM, where.zM], toldYawRad: where.yawRad, speedMPerSec: where.speedMPerSec });
        walkers.set(where.playerId, walker);
      }
      for (const [playerId, walker] of walkers) {
        if (seenIds.has(playerId)) continue;
        if (walker.body) {
          scene.remove(walker.body.object);
          walker.body.dispose();
        }
        walker.tag?.remove();
        walkers.delete(playerId);
      }
    });
  }

  let isStopped = false;
  let lastFrameMs = null;
  let sentWhereMs = -Infinity;
  let toldRingName = null;
  // The game server takes a player who drops out or goes away from the duel ring's line: once back, it's told
  // again, standing in the ring or not (undefined is neither).
  const forgetToldRing = () => {
    toldRingName = undefined;
  };
  room?.on("connectionStatus", forgetToldRing);
  room?.on("away", forgetToldRing);
  /** Which ring the player stands in, and for how long. */
  let standing = { ringName: null, forSec: 0, isTold: false };
  let waitingText = "";
  const waitTag = createTag(overlay, "tag wait-tag", "");
  // The camera piece's camera, kept inside the courtyard's walls: a ray ends where it leaves the yard.
  const collide = (originM, directionM, maximumDistanceM) => {
    const [xM, zM, wayX, wayZ] = [originM.x ?? originM[0], originM.z ?? originM[2], directionM.x ?? directionM[0], directionM.z ?? directionM[2]];
    let distanceM = maximumDistanceM;
    for (const [fromM, wayM, [lowM, highM]] of [[xM, wayX, CAMERA_INSIDE_X_M], [zM, wayZ, CAMERA_INSIDE_Z_M]]) {
      if (wayM > 1e-6) distanceM = Math.min(distanceM, (highM - fromM) / wayM);
      if (wayM < -1e-6) distanceM = Math.min(distanceM, (lowM - fromM) / wayM);
    }
    return distanceM < maximumDistanceM ? { distanceM: Math.max(0, distanceM) } : null;
  };
  const view = createCamera({ camera, input: controls.input, collide });
  view.settings.set({ shoulderLockMode: "off", firstPersonEnabled: false });
  view.distanceM = CAMERA_DISTANCE_M;
  view.yawRad = me.yawRad;
  view.update(0, { positionM: { x: me.xM, y: 0, z: me.zM }, isCut: true });
  let widthPx = 0, heightPx = 0;
  const projected = new THREE.Vector3();

  /** Puts a tag over a place in the world, hidden behind the camera. */
  function placeTag(element, xM, yM, zM) {
    projected.set(xM, yM, zM).project(camera);
    const isShown = projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2;
    element.style.display = isShown ? "" : "none";
    if (isShown) element.style.transform = `translate(-50%, -100%) translate(${((projected.x + 1) / 2) * widthPx}px, ${((1 - projected.y) / 2) * heightPx}px)`;
  }

  const angleTo = (fromRad, toRad) => Math.atan2(Math.sin(toRad - fromRad), Math.cos(toRad - fromRad));

  function walkMe(deltaSec) {
    const stick = controls.walk();
    view.readControls();
    // The stick walks as the camera looks: forward is where it faces.
    const forward = new THREE.Vector3(Math.sin(view.yawRad), 0, Math.cos(view.yawRad));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const way = forward.multiplyScalar(stick.y).add(right.multiplyScalar(stick.x));
    const pushNumber = Math.min(1, way.length());
    me.speedMPerSec = pushNumber * WALK_SPEED_M_PER_SEC;
    if (pushNumber > 0.05) {
      way.normalize();
      me.xM = Math.min(INSIDE_X_M[1], Math.max(INSIDE_X_M[0], me.xM + way.x * me.speedMPerSec * deltaSec));
      me.zM = Math.min(INSIDE_Z_M[1], Math.max(INSIDE_Z_M[0], me.zM + way.z * me.speedMPerSec * deltaSec));
      me.yawRad += angleTo(me.yawRad, Math.atan2(way.x, way.z)) * Math.min(1, TURN_RATE_PER_SEC * deltaSec);
    }
  }

  function drawWalker(walker, deltaSec) {
    walker.body.object.position.set(walker.xM, 0, walker.zM);
    walker.body.object.rotation.y = walker.yawRad;
    walker.body.playMovement({ speedMPerSec: walker.speedMPerSec });
    walker.body.update(deltaSec);
    walker.hearSteps ??= sound?.createWalkSound();
    walker.hearSteps?.(walker.body, walker.speedMPerSec);
  }

  function checkRings(deltaSec) {
    const inside = rings.find((ring) => Math.hypot(me.xM - ring.xM, me.zM - ring.zM) < ring.radiusM);
    const ringName = inside?.ringName ?? null;
    standing = ringName === standing.ringName ? { ...standing, forSec: standing.forSec + deltaSec } : { ringName, forSec: 0, isTold: false };
    for (const ring of rings) {
      const isHere = ring.ringName === ringName;
      const fillNumber = isHere ? Math.min(1, standing.forSec / RING_HOLD_DURATION_SEC) : 0;
      ring.disc.material.opacity += (0.08 + fillNumber * 0.32 - ring.disc.material.opacity) * Math.min(1, 8 * deltaSec);
      ring.band.material.opacity = 0.6 + 0.4 * (isHere ? 1 : 0.5 + 0.5 * Math.sin(performance.now() / 500));
    }
    // The duel ring tells the game server at once while the player stands in it, and not after they step out.
    const serverRingName = ringName === "duel" && standing.forSec >= RING_HOLD_DURATION_SEC && isReady() ? "duel" : null;
    if (words && !room.awayReason && serverRingName !== toldRingName) {
      toldRingName = serverRingName;
      words.send(RING_EVENT_NAME, { ringName: serverRingName });
    }
    if (ringName && standing.forSec >= RING_HOLD_DURATION_SEC && !standing.isTold) {
      standing.isTold = true;
      sound?.drum(70);
      onRing(ringName);
    }
    const waitLine = ringName === "duel" && standing.forSec >= RING_HOLD_DURATION_SEC ? "Waiting for a rival" : waitingText;
    waitTag.textContent = waitLine;
    waitTag.style.opacity = waitLine ? "1" : "0";
  }

  function runFrame(deltaSec) {
    const nextWidthPx = mount.clientWidth, nextHeightPx = mount.clientHeight;
    if (nextWidthPx !== widthPx || nextHeightPx !== heightPx) {
      widthPx = nextWidthPx;
      heightPx = nextHeightPx;
      lighting.setSize(widthPx, heightPx);
      camera.aspect = widthPx / heightPx;
      camera.updateProjectionMatrix();
    }
    walkMe(deltaSec);
    drawWalker(me, deltaSec);
    checkRings(deltaSec);
    const nowMs = performance.now();
    if (words && nowMs - sentWhereMs >= WHERE_GAP_MS) {
      sentWhereMs = nowMs;
      words.send(WHERE_EVENT_NAME, { xM: me.xM, zM: me.zM, yawRad: me.yawRad, speedMPerSec: me.speedMPerSec }, { delivery: "latest_only" });
    }

    // Everyone else: the nearest dressed and drawn, easing toward where the game server last said.
    const nearest = [...walkers.entries()].sort(([, firstWalker], [, secondWalker]) => Math.hypot(firstWalker.xM - me.xM, firstWalker.zM - me.zM) - Math.hypot(secondWalker.xM - me.xM, secondWalker.zM - me.zM));
    nearest.forEach(([playerId, walker], walkerIndex) => {
      const easeNumber = Math.min(1, 8 * deltaSec);
      walker.xM += (walker.toldM[0] - walker.xM) * easeNumber;
      walker.zM += (walker.toldM[1] - walker.zM) * easeNumber;
      walker.yawRad += angleTo(walker.yawRad, walker.toldYawRad) * easeNumber;
      const isDrawn = walkerIndex < MAXIMUM_DRAWN_WALKER_COUNT;
      if (isDrawn && !walker.body && !walker.isDressing) {
        walker.isDressing = true;
        let hashNumber = 0;
        for (const character of playerId) hashNumber = (hashNumber * 31 + character.charCodeAt(0)) >>> 0;
        walkerBody(WALKER_LOOK_NAMES[hashNumber % WALKER_LOOK_NAMES.length]).then((body) => {
          // Gone again while being dressed (or back since, and dressed anew): this body leaves the courtyard too.
          if (isStopped || walkers.get(playerId) !== walker) {
            scene.remove(body.object);
            return body.dispose();
          }
          walker.body = body;
        });
        const name = room.players.find((player) => player.id === playerId)?.name ?? "";
        walker.tag = createTag(overlay, "tag name-tag", "");
        walker.tag.textContent = name;
      }
      // A walker right at the camera would fill the picture: it's left out until one of them moves on.
      const isAtCamera = Math.hypot(walker.xM - camera.position.x, walker.zM - camera.position.z) < 0.9;
      if (walker.body) {
        walker.body.object.visible = isDrawn && !isAtCamera;
        if (isDrawn) drawWalker(walker, deltaSec);
      }
      if (walker.tag) {
        if (isDrawn) placeTag(walker.tag, walker.xM, 2.05, walker.zM);
        else walker.tag.style.display = "none";
      }
    });

    view.update(deltaSec, { positionM: { x: me.xM, y: 0, z: me.zM } });
    for (const ring of rings) placeTag(ring.tag, ring.xM, 1.0, ring.zM);
    placeTag(waitTag, me.xM, 2.25, me.zM);
    lighting.render(camera);
  }

  function frame(frameMs) {
    if (isStopped) return;
    requestAnimationFrame(frame);
    const deltaSec = lastFrameMs === null ? 1 / 60 : Math.min(0.1, (frameMs - lastFrameMs) / 1000);
    lastFrameMs = frameMs;
    runFrame(deltaSec);
  }
  requestAnimationFrame(frame);

  return {
    /** Settles once the frames come evenly: the moment a loading screen can lift. */
    whenSmooth: () => lighting.engine.whenSmooth(),
    /** A line over the player's head, like "Making your room": empty for none. */
    setWaiting(text) {
      waitingText = text;
    },
    /** Where the player stands, and the other walkers: for a test to read. */
    get walkerCount() {
      return walkers.size;
    },
    get me() {
      return { xM: me.xM, zM: me.zM, ringName: standing.ringName, cameraM: camera.position.toArray(), cameraYawRad: view.yawRad };
    },
    /** Stops drawing and takes the courtyard out of the page. The room is the caller's to leave. */
    stop() {
      isStopped = true;
      room?.off("connectionStatus", forgetToldRing);
      room?.off("away", forgetToldRing);
      view.dispose?.();
      // The mouse is the sword again.
      controls.input.settings.set({ mouseLookMode: "off" });
      me.body.dispose();
      for (const walker of walkers.values()) walker.body?.dispose();
      canvas.remove();
      overlay.remove();
      lighting.dispose();
    },
  };
}
