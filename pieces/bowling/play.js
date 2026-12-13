// The lane, drawn and played: one throw at a time. The bowler stands on their spot, picks the ball up, walks to the
// foul line with it and swings; their bowling arm points where the phone points (it lies along the fingers, so its
// way is the arm's), and the ball leaves the hand as the button goes. Then the camera rides behind the ball, holds on the pins
// as they fall, and the throw ends once they've settled. Turns and the score are main.js's. On a friend's lane, another
// bowler's throw is watched: drawn from how their game says their lane looks.
import * as THREE from "three";
import { createEngine } from "./pieces/@zaisma/engine/index.js";
import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
import { BALL, LANE, createLane, curvePath } from "./lane.js";
import { WIDEST_SPOT_M } from "./throw.js";
import { ALLEY_LOOK, buildAlley } from "./look/alley.js";
import { BOWLERS, createBowlerLook, spotMarker } from "./look/bowlers.js";

/** Where the bowler starts the walk up, and where they stop, metres from the foul line; how fast they walk. */
const APPROACH_START_M = 2.4;
const APPROACH_STOP_M = 0.42;
const APPROACH_SPEED_M_PER_SEC = 1.25;
/** The camera's places: behind the bowler while aiming, riding behind the ball, and over the deck. */
const AIM_CAMERA = { behindM: 3.3, heightM: 1.85, sideM: 0.75, fieldDeg: 40 };
const RIDE_CAMERA = { behindM: 2.4, heightM: 0.75, nearestZM: -13.6, fieldDeg: 46 };
const DECK_CAMERA = { zM: -14.9, heightM: 0.8, fieldDeg: 34 };
/** The moment the ball meets the pins plays slower, so the crash reads: how slow, and for how long, seconds. */
const IMPACT_TIME_SHARE = 0.4;
const IMPACT_DURATION_SEC = 0.7;
/** How far past the hand the ball's middle sits, along the arm, metres. */
const BALL_PAST_HAND_M = 0.085;
/** The arm while the ball is carried before the swing: the upper arm down, the forearm forward, cradling it. */
const CARRY_UPPER_WAY = new THREE.Vector3(0.12, -1, 0.05).normalize();
const CARRY_LOWER_WAY = new THREE.Vector3(0.05, -0.25, -1).normalize();
/** How much the elbow bends through the swing: the forearm's way leans this far toward the swing's front. */
const SWING_ELBOW_SHARE = 0.12;

/** The aiming line: how many points it bends through, and how wide it is, metres. */
const AIM_LINE_POINT_COUNT = 40;
const AIM_LINE_WIDTH_M = 0.06;

/** A flat strip along the lane in color, the line the ball will roll; its points are set each frame by aimLineTo. */
function aimLine(color) {
  const geometry = new THREE.BufferGeometry();
  const vertexCount = AIM_LINE_POINT_COUNT * 2;
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  const indexes = [];
  for (let index = 0; index < AIM_LINE_POINT_COUNT - 1; index += 1) {
    const at = index * 2;
    indexes.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  }
  geometry.setIndex(indexes);
  const line = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  line.frustumCulled = false;
  line.renderOrder = 2;
  return line;
}

/** Lays line along the path from startXM with spinPct. */
function aimLineTo(line, startXM, spinPct) {
  const points = curvePath(startXM, spinPct, AIM_LINE_POINT_COUNT);
  const positions = line.geometry.attributes.position;
  points.forEach((point, index) => {
    const next = points[Math.min(points.length - 1, index + 1)];
    const previous = points[Math.max(0, index - 1)];
    const alongX = next.xM - previous.xM;
    const alongZ = next.zM - previous.zM;
    const lengthNumber = Math.hypot(alongX, alongZ) || 1;
    const sideX = (-alongZ / lengthNumber) * (AIM_LINE_WIDTH_M / 2);
    const sideZ = (alongX / lengthNumber) * (AIM_LINE_WIDTH_M / 2);
    positions.setXYZ(index * 2, point.xM - sideX, 0.006, point.zM - sideZ);
    positions.setXYZ(index * 2 + 1, point.xM + sideX, 0.006, point.zM + sideZ);
  });
  positions.needsUpdate = true;
}

/** A body's bone by its name, or null. */
function boneNamed(object, name) {
  let found = null;
  object.traverse((part) => {
    if (part.isBone && part.name === name && !found) found = part;
  });
  return found;
}

const arm = { from: new THREE.Vector3(), to: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Quaternion(), parentTurn: new THREE.Quaternion(), boneTurn: new THREE.Quaternion(), lower: new THREE.Vector3() };
/** Turns bone so the way from it to its child points along way (in the world). */
function pointBone(bone, child, way) {
  bone.updateMatrixWorld(true);
  bone.getWorldPosition(arm.from);
  child.getWorldPosition(arm.to);
  arm.way.subVectors(arm.to, arm.from).normalize();
  arm.turn.setFromUnitVectors(arm.way, way);
  bone.parent.getWorldQuaternion(arm.parentTurn);
  bone.getWorldQuaternion(arm.boneTurn);
  bone.quaternion.copy(arm.parentTurn.invert().multiply(arm.boneTurn.premultiply(arm.turn)));
  bone.updateMatrixWorld(true);
}

/** The way the phone points, in the room: its own -z, turned. The room and the lane share their axes. */
function pointingOf(q, into) {
  return into.set(-2 * (q.x * q.z + q.w * q.y), -2 * (q.y * q.z - q.w * q.x), -(1 - 2 * (q.x * q.x + q.y * q.y))).normalize();
}

/**
 * Opens the alley in mount. sound is sound.js's. Answers { throwOne(bowler), setPins, ... }: throwOne plays one throw
 * by the bowler { seatNumber, hand, playerOf() } and answers how many pins fell.
 */
export async function startAlley({ mount, sound, onBuzz = () => {} }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  mount.append(canvas);
  const engine = await createEngine({ canvas });
  engine.set(ALLEY_LOOK);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(AIM_CAMERA.fieldDeg, 1, 0.05, 80);
  const alley = buildAlley({ scene });
  const lane = await createLane({ hooks: { hit: (hit) => sound.hit(hit) } });

  const pins = Array.from({ length: 10 }, () => {
    const pin = new THREE.Mesh(alley.pinLook.geometry, alley.pinLook.material);
    pin.castShadow = true;
    scene.add(pin);
    return pin;
  });

  /** Each seat's bowler, dressed once and kept: { body, ball, mover, bones, spot, rolling }. */
  const bowlers = new Map();
  async function bowlerFor(seatNumber) {
    if (bowlers.has(seatNumber)) return bowlers.get(seatNumber);
    const { body, ball } = await createBowlerLook(seatNumber);
    scene.add(ball);
    body.object.rotation.y = Math.PI;
    body.object.visible = false;
    scene.add(body.object);
    const spot = spotMarker(BOWLERS[seatNumber % BOWLERS.length].color);
    spot.visible = false;
    scene.add(spot);
    const line = aimLine(BOWLERS[seatNumber % BOWLERS.length].color);
    line.visible = false;
    scene.add(line);
    const rolling = ball.clone();
    rolling.visible = false;
    scene.add(rolling);
    const bones = Object.fromEntries(["right_upper_arm", "right_lower_arm", "right_hand"].map((name) => [name, boneNamed(body.object, name)]));
    const drawn = { body, ball, spot, line, rolling, bones, mover: createMover({ measures: body.gaitMeasures }), place: new THREE.Vector3(0, 0, APPROACH_START_M), armWay: new THREE.Vector3().copy(CARRY_UPPER_WAY) };
    bowlers.set(seatNumber, drawn);
    return drawn;
  }

  const look = { position: new THREE.Vector3(0, AIM_CAMERA.heightM, APPROACH_START_M + AIM_CAMERA.behindM), target: new THREE.Vector3(0, 0.3, -LANE.lengthM), fieldDeg: AIM_CAMERA.fieldDeg };
  camera.position.copy(look.position);
  const aimedAt = new THREE.Vector3().copy(look.target);

  function resize() {
    const widthPx = mount.clientWidth || innerWidth;
    const heightPx = mount.clientHeight || innerHeight;
    engine.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  resize();

  /** The throw under way: who, what stage, and what it answers when it's done. */
  let turn = null;
  let lastMs = performance.now();
  /** The lane's own clock, which slows for the impact. */
  let laneMs = 0;
  let slowSec = 0;
  function runLane(deltaSec) {
    const share = slowSec > 0 ? IMPACT_TIME_SHARE + (1 - IMPACT_TIME_SHARE) * Math.max(0, 1 - slowSec / IMPACT_DURATION_SEC) ** 3 : 1;
    slowSec = Math.max(0, slowSec - deltaSec);
    laneMs += deltaSec * 1000 * share;
    lane.update(laneMs, deltaSec * share);
  }
  const ballWorld = new THREE.Vector3();

  const wanted = new THREE.Vector3();
  const lowerWay = new THREE.Vector3();
  const swingFront = new THREE.Vector3();
  /**
   * The bowler this frame: the walk's legs, and the bowling arm where the hand says. Carrying (before the swing) the
   * ball sits cradled at the waist; once the swing starts the arm points where the phone does, and the ball is at the
   * end of it.
   */
  function drawBowler(drawn, reading, deltaSec, walkSpeedMPerSec, isSwinging, heardArmWay = null) {
    drawn.body.object.position.copy(drawn.place);
    drawn.body.writePose(drawn.mover.update(deltaSec, { speedMPerSec: walkSpeedMPerSec, isOnGround: true }));
    drawn.body.update(deltaSec);
    drawn.body.object.updateMatrixWorld(true);
    const { right_upper_arm: upper, right_lower_arm: lower, right_hand: hand } = drawn.bones;
    if (!upper || !lower || !hand) return;
    const rotation = reading?.player?.right_hand?.rotation ?? null;
    if (heardArmWay) wanted.copy(heardArmWay);
    else if (isSwinging && rotation) {
      pointingOf(rotation, wanted);
      // An arm never swings across the chest: the way is held to the bowler's own side.
      wanted.x = Math.max(-0.15, wanted.x);
      wanted.normalize();
    } else wanted.copy(CARRY_UPPER_WAY);
    drawn.armWay.lerp(wanted, 1 - Math.exp(-deltaSec * 30)).normalize();
    pointBone(upper, lower, drawn.armWay);
    if (isSwinging) {
      // The forearm follows the upper arm with a little bend toward where the swing is going.
      swingFront.set(0, drawn.armWay.z, -drawn.armWay.y).normalize();
      lowerWay.copy(drawn.armWay).addScaledVector(swingFront, SWING_ELBOW_SHARE).normalize();
    } else lowerWay.copy(CARRY_LOWER_WAY);
    pointBone(lower, hand, lowerWay);
    hand.getWorldPosition(drawn.ball.position);
    drawn.ball.position.addScaledVector(lowerWay, BALL_PAST_HAND_M);
  }

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const deltaSec = Math.min(0.05, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    sound.frame();
    if (watch) stepWatch(deltaSec);
    else {
      if (turn) stepTurn(nowMs, deltaSec);
      else runLane(deltaSec);
      for (const [pinIndex, pin] of pins.entries()) lane.physics.applyTo(pin, `pin:${pinIndex}`);
    }
    // The camera eases toward where the throw wants it.
    const ease = 1 - Math.exp(-deltaSec * (turn?.stage === "rolling" ? 7 : 3));
    camera.position.lerp(look.position, ease);
    aimedAt.lerp(look.target, ease);
    camera.lookAt(aimedAt);
    if (Math.abs(camera.fov - look.fieldDeg) > 0.01) {
      camera.fov += (look.fieldDeg - camera.fov) * ease;
      camera.updateProjectionMatrix();
    }
    engine.draw(scene, camera, nowMs);
  }

  function stepTurn(nowMs, deltaSec) {
    const drawn = turn.drawn;
    const reading = turn.bowler.read(deltaSec, turn.stage === "aiming");
    let walkSpeed = 0;
    if (turn.stage === "aiming") {
      // Before the ball is picked up the bowler steps along the approach to their spot.
      const spotXM = (reading.spotPct / 100) * WIDEST_SPOT_M;
      drawn.place.x += (spotXM - drawn.place.x) * (1 - Math.exp(-deltaSec * 8));
      drawn.place.z = APPROACH_START_M;
      drawn.spot.position.set(drawn.place.x, 0.004, APPROACH_STOP_M - 0.3);
      drawn.spot.visible = true;
      look.position.set(drawn.place.x + AIM_CAMERA.sideM, AIM_CAMERA.heightM, APPROACH_START_M + AIM_CAMERA.behindM);
      look.target.set(drawn.place.x * 0.3, 0.25, -LANE.lengthM);
      look.fieldDeg = AIM_CAMERA.fieldDeg;
      if (reading.isGripped) {
        turn.stage = "approach";
        turn.onStage("approach");
        onBuzz(turn.bowler, 60, 30);
      }
    }
    drawn.line.visible = turn.stage === "aiming";
    if (turn.stage === "approach") {
      drawn.spot.visible = false;
      if (drawn.place.z > APPROACH_STOP_M) {
        walkSpeed = APPROACH_SPEED_M_PER_SEC;
        drawn.place.z = Math.max(APPROACH_STOP_M, drawn.place.z - APPROACH_SPEED_M_PER_SEC * deltaSec);
      }
      look.position.set(drawn.place.x + AIM_CAMERA.sideM, AIM_CAMERA.heightM - 0.1, drawn.place.z + AIM_CAMERA.behindM);
      look.target.set(drawn.place.x * 0.3, 0.2, -LANE.lengthM);
      if (reading.released) {
        const thrown = reading.released;
        if (thrown.isFumble) {
          // Let go with no swing: the bowler keeps the ball and goes back to their spot.
          turn.stage = "aiming";
          turn.onStage("fumble");
        } else {
          ballWorld.copy(drawn.ball.position);
          drawn.ball.visible = false;
          drawn.rolling.visible = true;
          lane.throwBall({ placeM: { x: Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, ballWorld.x)), y: BALL.radiusM, z: Math.min(-0.05, ballWorld.z - 0.4) }, speedMPerSec: thrown.speedMPerSec, angleDeg: thrown.angleDeg, spinPct: thrown.spinPct });
          sound.drop();
          onBuzz(turn.bowler, 90, 70);
          turn.stage = "rolling";
          turn.thrown = thrown;
          turn.onStage("rolling", thrown);
        }
      }
    }
    if (turn.stage === "approach" || turn.stage === "aiming") lane.holdBall({ x: drawn.place.x, y: -2, z: drawn.place.z });
    turn.walkSpeedMPerSec = walkSpeed;
    turn.isSwinging = Boolean(reading.isGripped) || turn.stage === "rolling" || turn.stage === "settling";
    turn.curvePct = reading.curvePct ?? 0;
    drawBowler(drawn, reading, deltaSec, walkSpeed, turn.isSwinging);
    if (drawn.line.visible) aimLineTo(drawn.line, Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, drawn.ball.position.x)), reading.curvePct ?? 0);
    if (turn.stage === "approach" || turn.stage === "aiming") {
      drawn.ball.visible = true;
      drawn.rolling.visible = false;
    }

    if (turn.stage === "rolling" || turn.stage === "settling") {
      runLane(deltaSec);
      const ball = lane.ball();
      lane.physics.applyTo(drawn.rolling, "ball");
      const speed = Math.hypot(ball.velocityMPerSec.x, ball.velocityMPerSec.z);
      sound.roll(ball.positionM.z > -LANE.lengthM - 0.5 && ball.positionM.y > -0.2 ? speed : 0, ball.isInGutter);
      turn.rumbleSec -= deltaSec;
      if (turn.rumbleSec <= 0 && turn.stage === "rolling") {
        // The ball's roll, felt in the hand as it goes.
        onBuzz(turn.bowler, 120, Math.min(40, speed * 4));
        turn.rumbleSec = 0.3;
      }
      if (turn.stage === "rolling") {
        const zM = Math.max(RIDE_CAMERA.nearestZM, ball.positionM.z + RIDE_CAMERA.behindM);
        look.position.set(ball.positionM.x * 0.7, RIDE_CAMERA.heightM + Math.max(0, zM - RIDE_CAMERA.nearestZM) * 0.03, zM);
        look.target.set(ball.positionM.x * 0.4, 0.15, Math.min(ball.positionM.z - 4, -LANE.lengthM));
        look.fieldDeg = RIDE_CAMERA.fieldDeg;
        if (lane.isAtPins()) {
          slowSec = IMPACT_DURATION_SEC;
          turn.stage = "settling";
          turn.onStage("settling");
        }
      }
      if (turn.stage === "settling") {
        look.position.set(0, DECK_CAMERA.heightM, DECK_CAMERA.zM - turn.settleSec * 0.25);
        look.target.set(0, 0.15, -LANE.lengthM - 0.5);
        look.fieldDeg = DECK_CAMERA.fieldDeg;
        turn.settleSec += deltaSec;
        if (lane.isSettled()) {
          sound.roll(0, false);
          const knockedCount = lane.knockedPinIndexes().length;
          const finished = turn;
          turn = null;
          finished.resolve({ knockedCount, thrown: finished.thrown });
        }
      }
    }
  }
  /** Another bowler's throw, watched: { drawn, read(), stage, pinPlaces } where read answers their game's look. */
  let watch = null;
  const heard = { place: new THREE.Vector3(), later: new THREE.Vector3(), turn: new THREE.Quaternion(), laterTurn: new THREE.Quaternion(), armWay: new THREE.Vector3() };
  /** Places a mesh between two heard { positionM, turn } by share. */
  function placeBetween(mesh, earlierPlace, earlierTurn, laterPlace, laterTurn, share) {
    heard.place.set(earlierPlace.x, earlierPlace.y, earlierPlace.z);
    heard.later.set(laterPlace.x, laterPlace.y, laterPlace.z);
    mesh.position.lerpVectors(heard.place, heard.later, share);
    heard.turn.set(earlierTurn.x, earlierTurn.y, earlierTurn.z, earlierTurn.w);
    heard.laterTurn.set(laterTurn.x, laterTurn.y, laterTurn.z, laterTurn.w);
    mesh.quaternion.slerpQuaternions(heard.turn, heard.laterTurn, share);
  }

  function stepWatch(deltaSec) {
    const drawn = watch.drawn;
    const seen = watch.read();
    if (!seen) {
      drawBowler(drawn, null, deltaSec, 0, false);
      return;
    }
    const { earlier, later, share } = seen;
    const mix = (from, to) => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: from.z + (to.z - from.z) * share });
    const stage = later.stage;
    if (stage !== watch.stage) {
      if (stage === "rolling") sound.drop();
      if (stage === "settling") slowSec = 0;
      watch.stage = stage;
    }
    const bowlerM = mix(earlier.bowlerM, later.bowlerM);
    drawn.place.set(bowlerM.x, 0, bowlerM.z);
    heard.armWay.set(later.armWay.x, later.armWay.y, later.armWay.z);
    drawBowler(drawn, null, deltaSec, later.walkSpeedMPerSec, later.isSwinging, later.isSwinging ? heard.armWay : null);
    // The ball: in the hand while carried, rolling once it's let go.
    const ballMesh = later.isBallRolling ? drawn.rolling : drawn.ball;
    drawn.ball.visible = !later.isBallRolling;
    drawn.rolling.visible = later.isBallRolling;
    if (later.isBallRolling) placeBetween(ballMesh, earlier.isBallRolling ? earlier.ballM : later.ballM, earlier.isBallRolling ? earlier.ballTurn : later.ballTurn, later.ballM, later.ballTurn, share);
    for (const [pinIndex, pin] of pins.entries()) {
      const before = earlier.pins[pinIndex];
      const after = later.pins[pinIndex];
      placeBetween(pin, before.positionM, before.turn, after.positionM, after.turn, share);
      // A pin that moves fast was knocked: the clatter is made here from how it moved.
      const movedM = Math.hypot(after.positionM.x - before.positionM.x, after.positionM.y - before.positionM.y, after.positionM.z - before.positionM.z);
      const gapSec = Math.max(0.03, (later.atMs - earlier.atMs) / 1000);
      if (later !== watch.knockedLook && movedM / gapSec > 0.6) sound.hit({ speedMPerSec: movedM / gapSec, surfaceName: "pin", otherSurfaceName: pinIndex % 3 === 0 ? "ball" : "pin" });
    }
    watch.knockedLook = later;
    const ballSpeed = later.isBallRolling && earlier.isBallRolling ? Math.hypot(later.ballM.x - earlier.ballM.x, later.ballM.z - earlier.ballM.z) / Math.max(0.03, (later.atMs - earlier.atMs) / 1000) : 0;
    sound.roll(stage === "rolling" && later.ballM.y > -0.2 ? ballSpeed : 0, later.isInGutter);
    drawn.line.visible = stage === "aiming";
    if (drawn.line.visible) aimLineTo(drawn.line, Math.max(-LANE.halfWidthM + BALL.radiusM, Math.min(LANE.halfWidthM - BALL.radiusM, drawn.ball.position.x)), later.curvePct);
    drawn.spot.visible = stage === "aiming";
    drawn.spot.position.set(drawn.place.x, 0.004, APPROACH_STOP_M - 0.3);
    // The camera as the bowler's own: behind them while they aim and walk up, riding the ball, then over the deck.
    if (stage === "aiming" || stage === "approach") {
      look.position.set(drawn.place.x + AIM_CAMERA.sideM, AIM_CAMERA.heightM - (stage === "approach" ? 0.1 : 0), drawn.place.z + AIM_CAMERA.behindM);
      look.target.set(drawn.place.x * 0.3, 0.25, -LANE.lengthM);
      look.fieldDeg = AIM_CAMERA.fieldDeg;
    } else if (stage === "rolling") {
      const ball = drawn.rolling.position;
      const zM = Math.max(RIDE_CAMERA.nearestZM, ball.z + RIDE_CAMERA.behindM);
      look.position.set(ball.x * 0.7, RIDE_CAMERA.heightM + Math.max(0, zM - RIDE_CAMERA.nearestZM) * 0.03, zM);
      look.target.set(ball.x * 0.4, 0.15, Math.min(ball.z - 4, -LANE.lengthM));
      look.fieldDeg = RIDE_CAMERA.fieldDeg;
    } else {
      look.position.set(0, DECK_CAMERA.heightM, DECK_CAMERA.zM);
      look.target.set(0, 0.15, -LANE.lengthM - 0.5);
      look.fieldDeg = DECK_CAMERA.fieldDeg;
    }
  }

  function showOnly(seatNumber) {
    for (const [each, drawn] of bowlers) {
      drawn.body.object.visible = each === seatNumber;
      drawn.ball.visible = each === seatNumber;
      drawn.rolling.visible = false;
      drawn.line.visible = false;
      drawn.spot.visible = false;
    }
  }

  requestAnimationFrame(frame);

  return {
    /**
     * One throw. bowler is { seatNumber, read(deltaSec) } where read answers throw.js's reading for this bowler;
     * onStage(stageName) hears "approach", "rolling", "settling" and "fumble". Answers { knockedCount, thrown }.
     */
    async throwOne(bowler, onStage = () => {}) {
      watch = null;
      showOnly(bowler.seatNumber);
      const drawn = await bowlerFor(bowler.seatNumber);
      drawn.body.object.visible = true;
      drawn.place.set(drawn.place.x, 0, APPROACH_START_M);
      drawn.rolling.visible = false;
      return new Promise((resolve) => {
        turn = { bowler, drawn, stage: "aiming", onStage, resolve, settleSec: 0, rumbleSec: 0, thrown: null, walkSpeedMPerSec: 0, isSwinging: false, curvePct: 0 };
      });
    },
    /**
     * How the lane looks during this game's own throw, for others to watch: the stage, the bowler, the ball and the
     * pins as they're drawn. null between throws.
     */
    lookNow() {
      if (!turn) return null;
      const drawn = turn.drawn;
      const isBallRolling = turn.stage === "rolling" || turn.stage === "settling";
      const ballMesh = isBallRolling ? drawn.rolling : drawn.ball;
      const place = (vector) => ({ x: vector.x, y: vector.y, z: vector.z });
      const turnOf = (quaternion) => ({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
      return {
        stage: turn.stage,
        bowlerM: place(drawn.place),
        armWay: place(drawn.armWay),
        walkSpeedMPerSec: turn.walkSpeedMPerSec,
        isSwinging: turn.isSwinging,
        curvePct: Math.max(-100, Math.min(100, turn.curvePct)),
        ballM: place(ballMesh.position),
        ballTurn: turnOf(ballMesh.quaternion),
        isBallRolling,
        isInGutter: lane.ball()?.isInGutter ?? false,
        pins: pins.map((pin) => ({ positionM: place(pin.position), turn: turnOf(pin.quaternion) })),
      };
    },
    /**
     * Watches another bowler's throw at seatNumber until stopWatching: read() answers how their lane looked a moment ago
     * ({ earlier, later, share }, online-game.js), or null before it's come.
     */
    async watchOne(seatNumber, read) {
      showOnly(seatNumber);
      const drawn = await bowlerFor(seatNumber);
      showOnly(seatNumber);
      drawn.place.set(drawn.place.x, 0, APPROACH_START_M);
      watch = { drawn, read, stage: null, knockedLook: null };
    },
    stopWatching() {
      if (!watch) return;
      sound.roll(0, false);
      watch = null;
    },
    /** Sets the pins for the next throw: all ten, or the ones left standing. */
    setPins: ({ isFreshRack }) => lane.setPins({ isFreshRack }),
    /** Dresses a bowler before their first turn, so a turn starts at once. */
    dress: (seatNumber) => bowlerFor(seatNumber),
    /** The pins standing right now, for the throw that's coming. */
    standingPinCount: () => lane.standingPinIndexes().length,
    /** Settles once the first picture is ready to show. */
    whenSmooth: () => engine.whenBuilt(),
    engine,
    lane,
  };
}
