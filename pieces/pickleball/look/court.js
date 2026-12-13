// The look, part one: the court. A pickleball court in a small stadium on a bright afternoon: a blue court with its
// kitchen a shade lighter, crisp lines, a net with its white tape, a grass-green surround, stands of a waiting crowd,
// floodlight towers, a clear blue sky and a high warm sun. Everything
// about how the game looks is in this folder; the rally and the rules never read it, so a game made from this template
// swaps the folder for its own.
//
// Coordinates are the court's (court.js): the net across x at z 0, the near baseline at z +6.706.
import * as THREE from "three";
import { BALL, COURT, netHeightAt } from "../court.js";

/** How the picture's finished, given to the engine once. */
export const COURT_LOOK = {
  toneKind: "neutral",
  exposurePct: 105,
  saturationPct: 125,
  bloomLevel: "low",
  skyStyle: "gradient",
  zenithColor: "#2f7fe6",
  horizonColor: "#bfe4ff",
  shadowFarReachM: 70,
};
/** The court's colours: the playing surface, its kitchen, the surround and the lines. */
const COURT_COLOR = "#2467d8";
const KITCHEN_COLOR = "#3f8ff0";
const RUN_OFF_COLOR = "#2f9a5a";
const SURROUND_COLOR = "#4cb84a";
const LINE_COLOR = "#f6f6f2";
/** How far the court's surface runs past the lines, metres: behind the baselines and beside the sidelines. */
const RUN_BACK_M = 3.4;
const RUN_SIDE_M = 2.2;
/** The stadium: the wall round the court, and the stands' rows. */
const WALL_HEIGHT_M = 1.1;
const STAND_ROW_COUNT = 7;
const STAND_ROW_DEPTH_M = 0.85;
const STAND_ROW_RISE_M = 0.5;
/** Where the wall behind each baseline stands, metres from the net: the stands rise behind it. */
export const BACK_WALL_M = COURT.halfLengthM + RUN_BACK_M + 0.4;
/** How tall a seated person is, from the seat to the top of the head, metres. */
const SEATED_HEIGHT_M = 1.05;

/** How high the crowd's heads reach at this far from the net behind a baseline, metres; 0 on the court. */
export function crowdTopAt(distanceM) {
  const outM = distanceM - BACK_WALL_M;
  if (outM < 0) return 0;
  if (outM < 0.6 - STAND_ROW_DEPTH_M / 2) return WALL_HEIGHT_M;
  const rowIndex = Math.min(STAND_ROW_COUNT - 1, Math.floor((outM - 0.6 + STAND_ROW_DEPTH_M / 2) / STAND_ROW_DEPTH_M));
  return WALL_HEIGHT_M + rowIndex * STAND_ROW_RISE_M + 0.12 + SEATED_HEIGHT_M;
}

let seed = 23;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** The court drawn once: the blue playing surface with every line, on the green surround. */
function courtPicture() {
  const widthM = 2 * (COURT.halfWidthM + RUN_SIDE_M);
  const lengthM = 2 * (COURT.halfLengthM + RUN_BACK_M);
  const pxPerM = 48;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthM * pxPerM);
  canvas.height = Math.round(lengthM * pxPerM);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = RUN_OFF_COLOR;
  context.fillRect(0, 0, canvas.width, canvas.height);
  // A faint grain, so the paint reads as a surface and not a flat colour.
  for (let index = 0; index < 9000; index += 1) {
    context.fillStyle = `rgba(${random() < 0.5 ? "255,255,255" : "0,0,40"}, ${0.015 + random() * 0.03})`;
    context.fillRect(random() * canvas.width, random() * canvas.height, 2, 2);
  }
  const toPx = (xM, zM) => [(xM + widthM / 2) * pxPerM, (zM + lengthM / 2) * pxPerM];
  const line = (x1, z1, x2, z2, widthLineM = 0.05) => {
    const [ax, az] = toPx(x1, z1);
    const [bx, bz] = toPx(x2, z2);
    context.strokeStyle = LINE_COLOR;
    context.lineWidth = widthLineM * pxPerM;
    context.lineCap = "butt";
    context.beginPath();
    context.moveTo(ax, az);
    context.lineTo(bx, bz);
    context.stroke();
  };
  const { halfLengthM: hl, halfWidthM: hw, kitchenM: kl } = COURT;
  // The court inside its lines, and each kitchen a shade lighter, then the lines over them.
  const fill = (x1, z1, x2, z2, color) => {
    const [ax, az] = toPx(x1, z1);
    const [bx, bz] = toPx(x2, z2);
    context.fillStyle = color;
    context.fillRect(Math.min(ax, bx), Math.min(az, bz), Math.abs(bx - ax), Math.abs(bz - az));
  };
  fill(-hw, -hl, hw, hl, COURT_COLOR);
  fill(-hw, -kl, hw, kl, KITCHEN_COLOR);
  for (const side of [-1, 1]) {
    line(-hw, side * hl, hw, side * hl);
    line(side * hw, -hl, side * hw, hl);
    line(-hw, side * kl, hw, side * kl);
    // The centre line, from the kitchen line back to the baseline.
    line(0, side * kl, 0, side * hl);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, widthM, lengthM };
}

/** The net's mesh: a square weave, see-through between the cords. */
function netPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.strokeStyle = "rgba(20, 22, 26, 0.95)";
  context.lineWidth = 3;
  for (let index = 0; index <= 64; index += 16) {
    context.beginPath();
    context.moveTo(index, 0);
    context.lineTo(index, 64);
    context.moveTo(0, index);
    context.lineTo(64, index);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** The net: posts, the weave hanging in its sag, the white tape along the top, and the centre strap. */
function buildNet(scene) {
  const halfM = COURT.netPostXM;
  const segmentCount = 24;
  const weave = new THREE.PlaneGeometry(halfM * 2, 1, segmentCount, 1);
  const positions = weave.attributes.position;
  for (let index = 0; index < positions.count; index += 1) {
    const xM = positions.getX(index);
    const isTop = positions.getY(index) > 0;
    positions.setY(index, isTop ? netHeightAt(xM) - 0.04 : 0.02);
  }
  weave.computeVertexNormals();
  const netTexture = netPicture();
  netTexture.repeat.set((halfM * 2) / 0.045, 1 / 0.045);
  const net = new THREE.Mesh(weave, new THREE.MeshStandardMaterial({ map: netTexture, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 }));
  scene.add(net);
  // The tape: a white band following the cord's sag.
  const tapePoints = [];
  for (let index = 0; index <= segmentCount; index += 1) {
    const xM = -halfM + (index / segmentCount) * halfM * 2;
    tapePoints.push(new THREE.Vector3(xM, netHeightAt(xM) - 0.02, 0));
  }
  const tape = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePoints), 48, 0.03, 6), new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.6 }));
  tape.castShadow = true;
  scene.add(tape);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, COURT.netMiddleHeightM, 0.012), new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.6 }));
  strap.position.set(0, COURT.netMiddleHeightM / 2, 0);
  scene.add(strap);
  const postMaterial = new THREE.MeshStandardMaterial({ color: "#1f3b2e", roughness: 0.4, metalness: 0.5 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, COURT.netPostHeightM + 0.06, 12), postMaterial);
    post.position.set(side * halfM, (COURT.netPostHeightM + 0.06) / 2, 0);
    post.castShadow = true;
    scene.add(post);
  }
}

/** The stands: rows rising behind the wall on all four sides, and a crowd in them, one shape for every person. */
function buildStands(scene) {
  const innerHalfWidthM = COURT.halfWidthM + RUN_SIDE_M + 0.4;
  const innerHalfLengthM = BACK_WALL_M;
  const standMaterial = new THREE.MeshStandardMaterial({ color: "#dcd6c8", roughness: 0.85 });
  const seatMaterial = new THREE.MeshStandardMaterial({ color: "#1f7fd6", roughness: 0.7 });
  const wallMaterial = new THREE.MeshStandardMaterial({ color: "#1f8a4c", roughness: 0.8 });
  const stands = new THREE.Group();
  const people = [];
  const sides = [
    { alongM: innerHalfLengthM * 2 + 4, place: (along, out) => [innerHalfWidthM + out, along], turn: -Math.PI / 2 },
    { alongM: innerHalfLengthM * 2 + 4, place: (along, out) => [-innerHalfWidthM - out, along], turn: Math.PI / 2 },
    { alongM: innerHalfWidthM * 2, place: (along, out) => [along, -innerHalfLengthM - out], turn: 0 },
    { alongM: innerHalfWidthM * 2, place: (along, out) => [along, innerHalfLengthM + out], turn: Math.PI },
  ];
  for (const side of sides) {
    // The wall round the court, at the foot of the stands.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(side.alongM, WALL_HEIGHT_M, 0.2), wallMaterial);
    const [wallX, wallZ] = side.place(0, 0);
    wall.position.set(wallX, WALL_HEIGHT_M / 2, wallZ);
    wall.rotation.y = side.turn;
    stands.add(wall);
    for (let rowIndex = 0; rowIndex < STAND_ROW_COUNT; rowIndex += 1) {
      const outM = 0.6 + rowIndex * STAND_ROW_DEPTH_M;
      const heightM = WALL_HEIGHT_M + rowIndex * STAND_ROW_RISE_M;
      const step = new THREE.Mesh(new THREE.BoxGeometry(side.alongM + rowIndex * 2 * STAND_ROW_DEPTH_M, heightM, STAND_ROW_DEPTH_M), standMaterial);
      const [stepX, stepZ] = side.place(0, outM);
      step.position.set(stepX, heightM / 2, stepZ);
      step.rotation.y = side.turn;
      stands.add(step);
      const seats = new THREE.Mesh(new THREE.BoxGeometry(side.alongM + rowIndex * 2 * STAND_ROW_DEPTH_M, 0.12, STAND_ROW_DEPTH_M * 0.5), seatMaterial);
      seats.position.set(stepX, heightM + 0.06, stepZ);
      seats.rotation.y = side.turn;
      stands.add(seats);
      // A seated crowd, most seats taken.
      const seatCount = Math.floor((side.alongM + rowIndex * 2 * STAND_ROW_DEPTH_M) / 0.55);
      for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) {
        if (random() < 0.22) continue;
        const along = -((seatCount - 1) * 0.55) / 2 + seatIndex * 0.55 + (random() - 0.5) * 0.1;
        const [personX, personZ] = side.place(along, outM);
        people.push({ x: personX, y: heightM + 0.12, z: personZ, turn: side.turn });
      }
    }
  }
  stands.traverse((part) => {
    if (part.isMesh) part.receiveShadow = true;
  });
  scene.add(stands);
  // Each person: a body and a head, coloured as a crowd dresses, one instanced shape for all.
  const personShape = new THREE.CapsuleGeometry(0.17, 0.38, 3, 8);
  personShape.translate(0, 0.36, 0);
  const headShape = new THREE.SphereGeometry(0.11, 10, 8);
  headShape.translate(0, 0.82, 0);
  const shirtColors = ["#f2f2ee", "#e14b4b", "#2b2f3a", "#3f7fd9", "#f5c445", "#5bbf8a", "#9a5ad6", "#ef8a3c", "#d9d9d9", "#1c3f6e"];
  const skinColors = ["#f0c4a0", "#d7a07a", "#a8714f", "#7a4b30", "#e8b48c"];
  const crowdBodies = new THREE.InstancedMesh(personShape, new THREE.MeshStandardMaterial({ roughness: 0.9 }), people.length);
  const crowdHeads = new THREE.InstancedMesh(headShape, new THREE.MeshStandardMaterial({ roughness: 0.8 }), people.length);
  const placing = new THREE.Matrix4();
  const turning = new THREE.Quaternion();
  const scaling = new THREE.Vector3();
  const color = new THREE.Color();
  people.forEach((person, index) => {
    turning.setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.turn);
    const size = 0.92 + random() * 0.16;
    scaling.set(size, size, size);
    placing.compose(new THREE.Vector3(person.x, person.y, person.z), turning, scaling);
    crowdBodies.setMatrixAt(index, placing);
    crowdHeads.setMatrixAt(index, placing);
    crowdBodies.setColorAt(index, color.set(shirtColors[Math.floor(random() * shirtColors.length)]));
    crowdHeads.setColorAt(index, color.set(skinColors[Math.floor(random() * skinColors.length)]));
  });
  scene.add(crowdBodies, crowdHeads);
  return { people, crowdBodies, crowdHeads };
}

/** The floodlight towers at the corners, their lamps lit, and the umpire's chair at the net. */
function buildFurniture(scene) {
  const towerMaterial = new THREE.MeshStandardMaterial({ color: "#3b4252", roughness: 0.5, metalness: 0.6 });
  const lampMaterial = new THREE.MeshStandardMaterial({ color: "#fff6dd", emissive: "#fff1c8", emissiveIntensity: 6 });
  const cornerX = COURT.halfWidthM + RUN_SIDE_M + 9;
  const cornerZ = COURT.halfLengthM + RUN_BACK_M + 8;
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 22, 8), towerMaterial);
      tower.position.set(sideX * cornerX, 11, sideZ * cornerZ);
      scene.add(tower);
      const bank = new THREE.Group();
      for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 4; column += 1) {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.2), lampMaterial);
          lamp.position.set((column - 1.5) * 0.65, row * 0.55, 0);
          bank.add(lamp);
        }
      }
      bank.position.set(sideX * cornerX, 22.4, sideZ * cornerZ);
      bank.lookAt(0, 0, 0);
      scene.add(bank);
    }
  }
  // The umpire's chair, at the net post on the right.
  const chairMaterial = new THREE.MeshStandardMaterial({ color: "#1d3b2c", roughness: 0.6 });
  const chair = new THREE.Group();
  for (const [legX, legZ] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 6), chairMaterial);
    leg.position.set(legX, 1.05, legZ);
    chair.add(leg);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), chairMaterial);
  seat.position.y = 2.1;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.1), chairMaterial);
  back.position.set(0.45, 2.5, 0);
  back.rotation.y = Math.PI / 2;
  const shade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 1.1), new THREE.MeshStandardMaterial({ color: "#f4f4ef", roughness: 0.7 }));
  shade.position.y = 3.2;
  chair.add(seat, back, shade);
  chair.position.set(COURT.netPostXM + 1.1, 0, 0);
  chair.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });
  scene.add(chair);
}

/** Builds the stadium into scene. Answers the crowd, to cheer: { cheer(sizePct) , update(deltaSec) }. */
export function buildCourt({ scene }) {
  const picture = courtPicture();
  const court = new THREE.Mesh(new THREE.PlaneGeometry(picture.widthM, picture.lengthM), new THREE.MeshStandardMaterial({ map: picture.texture, roughness: 0.62 }));
  court.rotation.x = -Math.PI / 2;
  court.receiveShadow = true;
  scene.add(court);
  const surround = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: SURROUND_COLOR, roughness: 0.9 }));
  surround.rotation.x = -Math.PI / 2;
  surround.position.y = -0.01;
  surround.receiveShadow = true;
  scene.add(surround);
  buildNet(scene);
  const crowd = buildStands(scene);
  buildFurniture(scene);

  // The light: a high warm sun from the side for crisp short shadows, a bright blue sky above and grass bouncing below,
  // and the floodlights' white wash.
  scene.add(new THREE.HemisphereLight("#bfe0ff", "#6fae4a", 1.5));
  const sun = new THREE.DirectionalLight("#fff1d6", 3.2);
  sun.position.set(-18, 30, -10);
  sun.castShadow = true;
  scene.add(sun, sun.target);
  for (const sideZ of [-1, 1]) {
    const flood = new THREE.SpotLight("#fff4e0", 60, 70, 0.75, 0.6, 1.2);
    flood.position.set(0, 22, sideZ * (COURT.halfLengthM + RUN_BACK_M + 8));
    flood.target.position.set(0, 0, sideZ * 2);
    scene.add(flood, flood.target);
  }
  scene.fog = new THREE.Fog("#cfe8ff", 80, 180);

  // The crowd stirs: on a cheer, each head bobs for a moment, some more than others.
  const bob = new Float32Array(crowd.people.length);
  const placing = new THREE.Matrix4();
  const turning = new THREE.Quaternion();
  const scaling = new THREE.Vector3(1, 1, 1);
  const place = new THREE.Vector3();
  let cheerSec = 0;
  return {
    cheer(sizePct) {
      cheerSec = 0.4 + (sizePct / 100) * 1.4;
      for (let index = 0; index < bob.length; index += 1) bob[index] = random() < 0.3 + sizePct / 140 ? 0.05 + random() * 0.12 : 0;
    },
    update(deltaSec, nowSec) {
      if (cheerSec <= 0) return;
      cheerSec -= deltaSec;
      crowd.people.forEach((person, index) => {
        const liftM = cheerSec > 0 ? Math.abs(Math.sin(nowSec * 11 + index)) * bob[index] : 0;
        turning.setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.turn);
        place.set(person.x, person.y + liftM, person.z);
        placing.compose(place, turning, scaling);
        crowd.crowdBodies.setMatrixAt(index, placing);
        crowd.crowdHeads.setMatrixAt(index, placing);
      });
      crowd.crowdBodies.instanceMatrix.needsUpdate = true;
      crowd.crowdHeads.instanceMatrix.needsUpdate = true;
    },
  };
}

/** The ball's holes: a ring of round dark holes on bright plastic, drawn once. */
function ballPicture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#f2e33a";
  context.fillRect(0, 0, 256, 128);
  context.fillStyle = "#9c8a14";
  for (const [rowY, count] of [[22, 6], [64, 10], [106, 6]]) {
    for (let index = 0; index < count; index += 1) {
      context.beginPath();
      context.arc(((index + (rowY === 64 ? 0.5 : 0)) / count) * 256, rowY, 7, 0, Math.PI * 2);
      context.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The ball: bright holed plastic, with its shadow on the court below it. */
export function ballLook() {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.radiusM, 20, 14), new THREE.MeshStandardMaterial({ map: ballPicture(), emissive: "#5e5508", emissiveIntensity: 0.5, roughness: 0.55 }));
  ball.castShadow = true;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL.radiusM * 1.3, 16), new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.35, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  return { ball, shadow };
}

/** Where the ball landed, shown for a moment: a ring on the court, white when in, red when out. */
export function markLook() {
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.14, 24), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.y = 0.007;
  mark.visible = false;
  return mark;
}
