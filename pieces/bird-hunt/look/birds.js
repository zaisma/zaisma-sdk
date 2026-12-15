// The look, part two: the birds and the hunters. Each kind of bird built from a few rounded shapes (body, chest, head,
// bill, two-part wings that beat, a tail), facing +z, in its own colours; the golden duck glowing a little. The hunt
// never sees any of this: swap a kind's colours or its whole build here.
import * as THREE from "three";

/** The hunters, by seat: a name for the scores and a colour for the crosshair, the shots and the board. */
export const HUNTERS = [
  { title: "Player 1", color: "#ffb21f" },
  { title: "Player 2", color: "#38c6ff" },
  { title: "Player 3", color: "#ff5fa2" },
  { title: "Player 4", color: "#8be04e" },
];

/**
 * How each kind looks: sizes in metres (the body's half-sizes across, up and along), and its colours. neck is how far
 * the head reaches ahead and up; legsM trails a long-legged bird's legs behind it.
 */
export const BIRD_LOOKS = {
  mallard: { body: [0.13, 0.11, 0.27], head: 0.085, neck: [0.24, 0.1], bill: [0.05, 0.016, 0.07], wingspanM: 0.95, legsM: 0, colors: { body: "#9fa09a", back: "#5e4c3c", chest: "#6e3a24", head: "#17603a", ring: "#f2f0e6", bill: "#e8c23a", wing: "#7a6a58", stripe: "#2d5fd0", tail: "#2a2622" }, sheen: 0.55 },
  teal: { body: [0.09, 0.08, 0.19], head: 0.065, neck: [0.17, 0.07], bill: [0.035, 0.012, 0.05], wingspanM: 0.62, legsM: 0, colors: { body: "#a7a7a2", back: "#6d6a63", chest: "#d9cfae", head: "#8a3a1e", ring: "#1f8a5c", bill: "#2b2a28", wing: "#6e6a62", stripe: "#1f9a5f", tail: "#3a3630" }, sheen: 0.4 },
  goose: { body: [0.2, 0.17, 0.42], head: 0.09, neck: [0.5, 0.06], bill: [0.05, 0.02, 0.09], wingspanM: 1.6, legsM: 0, colors: { body: "#6f6457", back: "#564b40", chest: "#cfc5b4", head: "#1c1b1a", ring: "#f3efe4", bill: "#1c1b1a", wing: "#5b5046", stripe: "#3a332c", tail: "#1c1b1a" }, sheen: 0.15 },
  golden: { body: [0.12, 0.1, 0.25], head: 0.08, neck: [0.22, 0.09], bill: [0.05, 0.016, 0.07], wingspanM: 0.85, legsM: 0, colors: { body: "#f4c430", back: "#e2a816", chest: "#ffd75a", head: "#f7d046", ring: "#fff3c4", bill: "#ff7a1a", wing: "#e8b322", stripe: "#fff0a8", tail: "#c98a10" }, sheen: 0.9, glowColor: "#ffcf3a" },
  heron: { body: [0.12, 0.12, 0.34], head: 0.07, neck: [0.18, 0.18], bill: [0.022, 0.02, 0.17], wingspanM: 1.8, legsM: 0.55, colors: { body: "#8d98a6", back: "#7a8594", chest: "#d9dde2", head: "#eef0f2", ring: "#1d1f24", bill: "#e6b83a", wing: "#7f8a99", stripe: "#2a2e36", tail: "#6f7a88" }, sheen: 0.1 },
};

const materialCache = new Map();
function material(color, sheenShareNumber = 0.2, glowColor = null) {
  const key = `${color}|${sheenShareNumber}|${glowColor}`;
  if (!materialCache.has(key)) {
    const made = new THREE.MeshStandardMaterial({ color, roughness: 1 - sheenShareNumber * 0.6, metalness: 0, emissive: glowColor ?? "#000000", emissiveIntensity: glowColor ? 0.6 : 0 });
    materialCache.set(key, made);
  }
  return materialCache.get(key);
}

const sphere = new THREE.SphereGeometry(1, 14, 10);
const cone = new THREE.ConeGeometry(1, 1, 10);
cone.rotateX(Math.PI / 2);
cone.translate(0, 0, 0.5);

/**
 * A wing's part: a thin blade from the shoulder (or the wrist) out along +x, its front edge along +z. points are
 * [share along, share of chord forward] round its outline, so the inner part is broad and the outer swept to a tip.
 */
function wingPart(lengthM, chordM, points) {
  const shape = new THREE.Shape();
  points.forEach(([alongShare, forwardShare], index) => shape[index ? "lineTo" : "moveTo"](alongShare * lengthM, forwardShare * chordM));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 4 });
  // Lay it flat: the shape's y is along the body (z), its depth is up.
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0.005, 0);
  return geometry;
}
/** The broad inner wing, its back edge curving in toward the wrist. */
const INNER_OUTLINE = [[0, 0.42], [0.5, 0.46], [1, 0.42], [1, -0.4], [0.7, -0.5], [0.3, -0.58], [0, -0.55]];
/** The outer wing: the long flight feathers swept back to a point. */
const OUTER_OUTLINE = [[0, 0.42], [0.45, 0.36], [0.8, 0.18], [1, -0.18], [0.92, -0.34], [0.6, -0.42], [0.3, -0.44], [0, -0.4]];

/**
 * A bird of a kind: { object, setFlap(phaseRad, openShare), wings }. object faces +z, its middle at its body's middle.
 * setFlap beats the wings: phaseRad round the beat, openShare how far they spread (1 flying, low folded on the water).
 */
export function createBirdLook(kindName) {
  const look = BIRD_LOOKS[kindName];
  const { colors } = look;
  const glow = look.glowColor ?? null;
  const object = new THREE.Group();
  const [bodyX, bodyY, bodyZ] = look.body;
  const add = (geometry, color, scale, position, rotation = null, sheenShareNumber = look.sheen * 0.4) => {
    const mesh = new THREE.Mesh(geometry, material(color, sheenShareNumber, glow));
    mesh.scale.set(...scale);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    object.add(mesh);
    return mesh;
  };
  add(sphere, colors.body, [bodyX, bodyY, bodyZ], [0, 0, 0]);
  add(sphere, colors.back, [bodyX * 0.85, bodyY * 0.5, bodyZ * 0.8], [0, bodyY * 0.45, -bodyZ * 0.1]);
  add(sphere, colors.chest, [bodyX * 0.92, bodyY * 0.9, bodyZ * 0.55], [0, -bodyY * 0.08, bodyZ * 0.48]);
  add(cone, colors.tail, [bodyX * 0.7, bodyY * 0.25, bodyZ * 0.55], [0, bodyY * 0.1, -bodyZ * 0.85], [0, Math.PI, 0]);
  // The neck and head, out ahead and a little up; a heron flies with its neck folded back into an S.
  const [neckReachM, neckRiseM] = look.neck;
  const headAt = kindName === "heron" ? [0, bodyY * 0.9, bodyZ * 0.75] : [0, bodyY * 0.35 + neckRiseM, bodyZ * 0.6 + neckReachM * 0.6];
  const neckLengthM = Math.hypot(headAt[1], headAt[2] - bodyZ * 0.5);
  const neck = add(sphere, kindName === "goose" ? colors.head : colors.body, [look.head * 0.55, look.head * 0.55, neckLengthM * 0.55], [0, headAt[1] * 0.55, (headAt[2] + bodyZ * 0.5) * 0.5]);
  neck.lookAt(new THREE.Vector3(0, headAt[1] * 2, headAt[2] * 2 - bodyZ * 0.5));
  add(sphere, colors.head, [look.head, look.head * 0.95, look.head * 1.15], headAt, null, look.sheen);
  // A mallard's white collar, a teal's green eye band, a goose's white chin strap, a heron's black crest.
  if (kindName === "mallard") add(sphere, colors.ring, [look.head * 0.7, look.head * 0.25, look.head * 0.7], [0, headAt[1] - look.head * 0.9, headAt[2] - look.head * 0.3]);
  if (kindName === "teal") for (const sideNumber of [-1, 1]) add(sphere, colors.ring, [look.head * 0.12, look.head * 0.35, look.head * 0.7], [sideNumber * look.head * 0.86, headAt[1] + look.head * 0.1, headAt[2]]);
  if (kindName === "goose") add(sphere, colors.ring, [look.head * 0.95, look.head * 0.5, look.head * 0.55], [0, headAt[1] - look.head * 0.35, headAt[2] - look.head * 0.1]);
  if (kindName === "heron") add(cone, colors.ring, [0.012, 0.012, 0.16], [0, headAt[1] + look.head * 0.5, headAt[2] - look.head * 0.4], [0.35, Math.PI, 0]);
  const [billX, billY, billZ] = look.bill;
  add(kindName === "heron" ? cone : sphere, colors.bill, kindName === "heron" ? [billX, billY, billZ] : [billX, billY, billZ], kindName === "heron" ? [0, headAt[1] - look.head * 0.1, headAt[2] + look.head * 0.9] : [0, headAt[1] - look.head * 0.25, headAt[2] + look.head + billZ * 0.6], null, 0.3);
  for (const sideNumber of [-1, 1]) add(sphere, "#0d0d0d", [look.head * 0.16, look.head * 0.16, look.head * 0.16], [sideNumber * look.head * 0.78, headAt[1] + look.head * 0.25, headAt[2] + look.head * 0.45], null, 0.9);
  // A heron's legs trail out behind.
  if (look.legsM > 0) for (const sideNumber of [-1, 1]) add(sphere, "#2b2b2b", [0.012, 0.012, look.legsM * 0.5], [sideNumber * 0.03, -bodyY * 0.4, -bodyZ - look.legsM * 0.45]);

  // The wings: an inner part from the shoulder and an outer part from its end, each beating, the outer lagging.
  const spanHalfM = look.wingspanM / 2 - bodyX * 0.7;
  const innerLengthM = spanHalfM * 0.45;
  const outerLengthM = spanHalfM * 0.6;
  const chordM = bodyZ * 0.62;
  const innerGeometry = wingPart(innerLengthM, chordM, INNER_OUTLINE);
  const outerGeometry = wingPart(outerLengthM, chordM * 0.95, OUTER_OUTLINE);
  const stripeGeometry = wingPart(innerLengthM * 0.75, chordM * 0.2, [[0, 0.5], [1, 0.5], [1, -0.5], [0, -0.5]]);
  const wings = [-1, 1].map((sideNumber) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideNumber * bodyX * 0.7, bodyY * 0.4, bodyZ * 0.12);
    shoulder.scale.x = sideNumber;
    object.add(shoulder);
    const inner = new THREE.Mesh(innerGeometry, material(colors.wing, look.sheen * 0.3, glow));
    shoulder.add(inner);
    const stripe = new THREE.Mesh(stripeGeometry, material(colors.stripe, 0.7, glow));
    stripe.position.set(innerLengthM * 0.15, 0.012, -chordM * 0.36);
    shoulder.add(stripe);
    const elbow = new THREE.Group();
    elbow.position.x = innerLengthM * 0.98;
    shoulder.add(elbow);
    const outer = new THREE.Mesh(outerGeometry, material(colors.wing, look.sheen * 0.3, glow));
    elbow.add(outer);
    return { shoulder, elbow, side: sideNumber };
  });
  object.traverse((part) => {
    if (part.isMesh) part.castShadow = true;
  });

  return {
    object,
    wings,
    /** Beats the wings: up and down round phaseRad, spread by openShare (1 flying, 0 folded). */
    setFlap(phaseRad, openShare) {
      const beatNumber = Math.sin(phaseRad);
      for (const wing of wings) {
        // Up past level on the upstroke, well down on the downstroke; folded, the wing lies back along the body.
        // The left wing is the right one mirrored after it's turned, so its turns go the other way round.
        const sideNumber = wing.side;
        wing.shoulder.rotation.z = sideNumber * ((beatNumber * 0.85 + 0.15) * openShare + (1 - openShare) * -0.25);
        wing.shoulder.rotation.y = sideNumber * (1 - openShare) * 1.25;
        wing.elbow.rotation.z = Math.sin(phaseRad - 0.9) * 0.55 * openShare - (1 - openShare) * 0.3;
        wing.elbow.rotation.y = (1 - openShare) * 1.6;
      }
    },
  };
}
