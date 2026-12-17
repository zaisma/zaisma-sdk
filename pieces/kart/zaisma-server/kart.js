// Kart constants and adapters over @zaisma/physics's vehicleFeel: "kart" bodies. Both solo play and the online game
// server read each kart's state through these helpers; no picture reaches here.
import { TRACK, placeOn } from "./track.js";

export const KART = {
  /** Flat out on the road, metres a second; a boost lifts it to boostTopMPerSec for a moment. */
  topMPerSec: 24,
  boostTopMPerSec: 31,
  /** Flat out on the grass. */
  grassTopMPerSec: 11,
  reverseTopMPerSec: 6,
  /** Braking rate used by rivals to judge corner entry, metres a second each second. */
  brakeMPerSecPerSec: 26,
  /** A drift starts above this speed, with the wheel turned at least this far. */
  driftFromMPerSec: 9,
  driftFromSteerShare: 0.25,
  /** A drift held this long, seconds, charges the first boost (blue sparks), and this long the second (orange). */
  firstChargeSec: 0.9,
  secondChargeSec: 1.9,
  /** How long each boost lasts, seconds: from a blue drift, from an orange one, and from a perfect start. */
  firstBoostSec: 0.7,
  secondBoostSec: 1.3,
  startBoostSec: 1.2,
  /** Chassis rest height on the grid, metres (wheels touch y = 0.03 road). */
  gridHeightM: 0.42,
};

/** Physics runs at 60 steps a second (the platform default). */
export const STEP_SEC = 1 / 60;

/** The physics body id for grid slot 0..7. */
export const kartBodyId = (slotIndex) => `kart:${slotIndex}`;
/** The physics character id for a rival bot driving slot 0..7. */
export const botCharacterId = (slotIndex) => `bot:${slotIndex}`;

/** Yaw heading around +Y from a quaternion { x, y, z, w }: 0 faces +z, π faces -z. */
export function headingFromRotation(rotation) {
  const { x, y, z, w } = rotation;
  const forwardX = 2 * (x * z + w * y);
  const forwardZ = 1 - 2 * (x * x + y * y);
  return Math.atan2(forwardX, forwardZ);
}

/** Projects a world velocity { x, z } into forward and right (clockwise from above) components along headingRad. */
export function localSpeedOf(velocity, headingRad) {
  const aheadX = Math.sin(headingRad);
  const aheadZ = Math.cos(headingRad);
  const rightX = -aheadZ;
  const rightZ = aheadX;
  const forwardMPerSec = velocity.x * aheadX + velocity.z * aheadZ;
  const sidewaysMPerSec = velocity.x * rightX + velocity.z * rightZ;
  return { forwardMPerSec, sidewaysMPerSec, speedMPerSec: Math.hypot(forwardMPerSec, sidewaysMPerSec) };
}

/** Its speed over the ground, metres a second. */
export const speedOf = (kart) => Math.hypot(kart.forwardMPerSec ?? 0, kart.sidewaysMPerSec ?? 0);

/** The drift's charge: 0 none, 1 blue, 2 orange. */
export const chargeOf = (kart) => kart.driftChargeLevel ?? (!kart.drift ? 0 : kart.drift.heldSec >= KART.secondChargeSec ? 2 : kart.drift.heldSec >= KART.firstChargeSec ? 1 : 0);

/** Maps kart controls ({ steerShare, gasShare, isBraking, isDriftHeld }) to @zaisma/physics character input fields. */
export function controlsToPhysicsInput(controls) {
  const steerShare = Math.max(-1, Math.min(1, controls?.steerShare ?? 0));
  const gasShare = Math.max(0, Math.min(1, controls?.gasShare ?? 0));
  const isBraking = Boolean(controls?.isBraking);
  return {
    moveX: steerShare,
    moveY: isBraking ? 0 : gasShare,
    isBraking,
    isRunning: Boolean(controls?.isDriftHeld),
    jump: false,
  };
}

/**
 * Updates a plain kart snapshot object in place from a @zaisma/physics bodyState (or drawnBody), so race.js, rivals.js,
 * sound.js and play.js all read the same fields.
 */
export function syncKartFromBody(kart, bodyState) {
  if (!bodyState) return kart;
  const position = bodyState.positionM ?? bodyState;
  const rotation = bodyState.rotation ?? { x: 0, y: 0, z: 0, w: 1 };
  const velocity = bodyState.velocityMPerSec ?? null;
  const spin = bodyState.spinRadPerSec ?? null;
  const vehicle = bodyState.vehicle ?? null;
  const wheels = bodyState.wheels ?? [];
  const headingRad = headingFromRotation(rotation);
  kart.x = position.x;
  kart.y = position.y;
  kart.z = position.z;
  kart.rotation = rotation;
  kart.headingRad = headingRad;
  if (velocity) {
    const { forwardMPerSec, sidewaysMPerSec, speedMPerSec } = localSpeedOf(velocity, headingRad);
    kart.forwardMPerSec = forwardMPerSec;
    kart.sidewaysMPerSec = sidewaysMPerSec;
    kart.speedMPerSec = speedMPerSec;
  } else if (vehicle) {
    kart.speedMPerSec = vehicle.speedMPerSec ?? kart.speedMPerSec;
    kart.forwardMPerSec = kart.speedMPerSec;
  }
  if (spin) {
    // Turning right decreases headingRad (negative angular y).
    kart.turnRadPerSec = -spin.y;
  }
  kart.steerShare = -(bodyState.steerNumber ?? 0);
  kart.boostLeftSec = vehicle ? vehicle.boostDurationSec : 0;
  kart.isAirborne = vehicle ? Boolean(vehicle.isAirborne) : false;
  kart.driftChargeLevel = vehicle ? vehicle.driftChargeLevel : 0;
  kart.drift = vehicle && vehicle.isDrifting ? { side: -vehicle.driftSideNumber, heldSec: vehicle.driftDurationSec } : null;
  kart.wheels = wheels;
  kart.place = placeOn(kart.x, kart.z, kart.place ? kart.place.index : null);
  const groundedWheel = wheels.find((wheel) => wheel.isOnGround);
  kart.isOnGrass = groundedWheel ? groundedWheel.surfaceName === "grass" : Math.abs(kart.place.acrossM) > TRACK.widthM / 2 + TRACK.kerbWidthM;
  return kart;
}
