// A feel (@zaisma/physics-party): how a party game's physics world behaves, as numbers the simulation reads. "realistic" is the world as it is,
// "cartoony" is snappy and forgiving (things fall fast, bounce, settle quickly, and a character turns on the spot),
// and "floppy" is the loose, swinging blend of physics party games: characters carry momentum and slide a little,
// what they hold swings, and everything knocks everything else about. A game picks one with the setting feel and
// turns the rest (gravity, speed, jump, strength) with settings of their own on top.

export const FEEL_NAMES = ["realistic", "cartoony", "floppy"];

/**
 * Each feel's numbers.
 *
 * - gravityMPerSecPerSec: how fast things fall; fallGravityPct is how much more a character is pulled once it's
 *   on its way down (a jump that hangs, then drops).
 * - bouncePct, gripPct: how much of a hit's speed comes back, and how much surfaces hold on (friction), for
 *   bodies that don't say their own.
 * - linearDampingNumber, angularDampingNumber: how quickly moving and spinning die away by themselves.
 * - groundAccelerationMPerSecPerSec, airAccelerationMPerSecPerSec: how quickly a character reaches the speed its
 *   player asks for, on the ground and in the air; low is momentum and sliding.
 * - turnSpeedRadPerSec: how fast a character turns to face where it's going.
 * - holdDampingPct: how firmly a held thing follows the hands, 100 settling at once without swinging; lower swings.
 * - heldAngularDampingNumber: how quickly a held thing stops turning in the hands.
 * - characterMassKg: how heavy a character is beside what it pushes and what hits it.
 * - carrySlowdownPct: how much of a character's speed a full load takes away.
 */
export const FEELS = {
  realistic: {
    gravityMPerSecPerSec: 9.81,
    fallGravityPct: 100,
    bouncePct: 10,
    gripPct: 70,
    linearDampingNumber: 0.05,
    angularDampingNumber: 0.2,
    groundAccelerationMPerSecPerSec: 28,
    airAccelerationMPerSecPerSec: 4,
    turnSpeedRadPerSec: 9,
    holdDampingPct: 60,
    heldAngularDampingNumber: 3,
    characterMassKg: 70,
    carrySlowdownPct: 55,
  },
  cartoony: {
    gravityMPerSecPerSec: 16,
    fallGravityPct: 170,
    bouncePct: 40,
    gripPct: 55,
    linearDampingNumber: 0.15,
    angularDampingNumber: 0.9,
    groundAccelerationMPerSecPerSec: 90,
    airAccelerationMPerSecPerSec: 40,
    turnSpeedRadPerSec: 22,
    holdDampingPct: 75,
    heldAngularDampingNumber: 8,
    characterMassKg: 60,
    carrySlowdownPct: 25,
  },
  floppy: {
    gravityMPerSecPerSec: 13,
    fallGravityPct: 130,
    bouncePct: 25,
    gripPct: 60,
    linearDampingNumber: 0.08,
    angularDampingNumber: 0.35,
    groundAccelerationMPerSecPerSec: 16,
    airAccelerationMPerSecPerSec: 7,
    turnSpeedRadPerSec: 7,
    holdDampingPct: 22,
    heldAngularDampingNumber: 0.8,
    characterMassKg: 45,
    carrySlowdownPct: 40,
  },
};

/**
 * What the simulation steps by, from the piece's settings as they are now: the feel's numbers with the settings a
 * game turns on top. Plain numbers, the same on every side that has the same settings.
 */
export function tuningOf(settingValues, baseTuning = {}) {
  const feel = FEELS[settingValues.feel];
  const gravityMPerSecPerSec = (feel.gravityMPerSecPerSec * settingValues.gravityPct) / 100;
  return {
    ...baseTuning,
    ...feel,
    gravityMPerSecPerSec,
    // What a kilogram of strength lifts against: the feel's own gravity, so "carries 25 kg" means the same in every
    // feel, and a game that turns gravity down makes everything lighter in the hands.
    strengthGravityMPerSecPerSec: feel.gravityMPerSecPerSec,
    walkSpeedMPerSec: settingValues.walkSpeedMPerSec,
    // The speed that reaches jump_height_m against this gravity.
    jumpSpeedMPerSec: Math.sqrt(2 * Math.max(gravityMPerSecPerSec, 0.01) * settingValues.jumpHeightM),
    carryStrengthKg: settingValues.carryStrengthKg,
    reachM: settingValues.reachM,
    throwSpeedMPerSec: settingValues.throwSpeedMPerSec,
  };
}

/** This piece's settings every side steps by, in the order they're sent: walking speed and jump height are the physics piece's own. */
export const SYNCED_SETTING_NAMES = ["feel", "gravityPct", "carryStrengthKg", "reachM", "throwSpeedMPerSec"];
