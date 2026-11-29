// A player's conditions on the local bench (local-play.js): a slow or lossy connection, a slow device, or a while with no
// connection at all, set for each open player (PUT /bench/api/open-players/<number>/conditions, POST .../drops).
//
// The connection's are applied where the bench relays the player's WebSocket to the game server, both ways, so the game
// server hears the player as late as the player hears it, as on a real connection: its ping, jitter, the most bytes a
// second it carries, and lost packets. A WebSocket runs over TCP, as Zaisma's rooms' do, so a lost packet is sent again:
// the message arrives late, and holds up the ones after it, never lost and never out of order. A drop lets nothing through
// either way for its seconds, and what was sent meanwhile arrives together after it, unless the game or the game server
// gave up on the connection first. The device's is applied in the game's own frame (DEVICE_SCRIPT): each frame and timer the
// game runs takes as much longer as a slower device would take, which the game feels as a lower frame rate and later input.

/** A bench API input it can't take: its error code, the field, what's wrong and the fix, as the bench's API answers one. */
export class BenchInputError extends Error {
  constructor(code, field, message, fix) {
    super(message);
    this.name = "BenchInputError";
    this.code = code;
    this.field = field;
    this.fix = fix;
  }
}

/** Each condition's limits, as the bench's API takes them. */
export const CONDITION_LIMITS = {
  maximumAddedPingDurationMs: 5000,
  maximumJitterDurationMs: 2000,
  minimumMaximumBytesPerSec: 1000,
  maximumPacketLossPct: 50,
  minimumDeviceSpeedPct: 5,
  minimumDropDurationSec: 1,
  maximumDropDurationSec: 600,
};
/** How much of a message goes in one packet: a lost one is sent again. */
const PACKET_SIZE_BYTES = 1400;
/** The least TCP waits before it sends a lost packet again (its retransmission timeout); a slow connection waits about a round trip. */
const MINIMUM_RESEND_DELAY_MS = 200;
const CONDITION_FIELDS = ["added_ping_duration_ms", "jitter_duration_ms", "maximum_bytes_per_sec", "packet_loss_pct", "device_speed_pct"];

/** A player with nothing set: the bench's own connection and this computer's speed. */
export const noConditions = () => ({ addedPingDurationMs: 0, jitterDurationMs: 0, maximumBytesPerSec: null, packetLossPct: 0, deviceSpeedPct: 100 });

/** Whether a player's connection is as the bench's own: their messages go straight through. */
export const isConnectionUntouched = (conditions) => conditions.addedPingDurationMs === 0 && conditions.jitterDurationMs === 0 && conditions.maximumBytesPerSec === null && conditions.packetLossPct === 0;

/** The conditions as the bench's API answers them. */
export const apiConditions = (conditions) => ({
  added_ping_duration_ms: conditions.addedPingDurationMs,
  jitter_duration_ms: conditions.jitterDurationMs,
  maximum_bytes_per_sec: conditions.maximumBytesPerSec,
  packet_loss_pct: conditions.packetLossPct,
  device_speed_pct: conditions.deviceSpeedPct,
});

/**
 * A body of PUT /bench/api/open-players/<number>/conditions, checked: every field it leaves out is as it is with nothing set
 * (a PUT sets them all). Answers the conditions, or throws a BenchInputError naming the field and its fix.
 */
export function checkedConditions(body) {
  const given = body !== null && typeof body === "object" && !Array.isArray(body) ? body : {};
  for (const field of Object.keys(given)) if (!CONDITION_FIELDS.includes(field)) throw new BenchInputError("unknown_field", field, `${field} isn't one of a player's conditions.`, `Give any of: ${CONDITION_FIELDS.join(", ")}.`);
  const number = (field, minimumNumber, maximumNumber, fallbackNumber, fix) => {
    const givenNumber = given[field];
    if (givenNumber === undefined) return fallbackNumber;
    if (typeof givenNumber !== "number" || !Number.isFinite(givenNumber) || givenNumber < minimumNumber || givenNumber > maximumNumber) throw new BenchInputError(`bad_${field}`, field, `${field} isn't a number from ${minimumNumber} to ${maximumNumber}.`, fix);
    return givenNumber;
  };
  const maximumBytesPerSec = given.maximum_bytes_per_sec === null ? null : number("maximum_bytes_per_sec", CONDITION_LIMITS.minimumMaximumBytesPerSec, Number.MAX_SAFE_INTEGER, null, `Give the most bytes a second the connection carries each way, at least ${CONDITION_LIMITS.minimumMaximumBytesPerSec} (a weak 4G is about 500000), or null for no limit.`);
  return {
    addedPingDurationMs: number("added_ping_duration_ms", 0, CONDITION_LIMITS.maximumAddedPingDurationMs, 0, `Give the milliseconds to add to the player's round trip, from 0 to ${CONDITION_LIMITS.maximumAddedPingDurationMs} (a weak 4G adds about 150), half each way.`),
    jitterDurationMs: number("jitter_duration_ms", 0, CONDITION_LIMITS.maximumJitterDurationMs, 0, `Give the most milliseconds each message's way may vary by, from 0 to ${CONDITION_LIMITS.maximumJitterDurationMs}.`),
    maximumBytesPerSec,
    packetLossPct: number("packet_loss_pct", 0, CONDITION_LIMITS.maximumPacketLossPct, 0, `Give the percent of packets lost, from 0 to ${CONDITION_LIMITS.maximumPacketLossPct}: on a WebSocket a lost one comes late.`),
    deviceSpeedPct: number("device_speed_pct", CONDITION_LIMITS.minimumDeviceSpeedPct, 100, 100, `Give how fast the player's device runs the game as a percent of this computer, from ${CONDITION_LIMITS.minimumDeviceSpeedPct} to 100: 25 is four times slower.`),
  };
}

/** A body of POST /bench/api/open-players/<number>/drops, checked: its seconds, or a BenchInputError. */
export function checkedDropDurationSec(body) {
  const given = body !== null && typeof body === "object" && !Array.isArray(body) ? body : {};
  for (const field of Object.keys(given)) if (field !== "drop_duration_sec") throw new BenchInputError("unknown_field", field, `${field} isn't part of a drop.`, "Give drop_duration_sec alone.");
  const { minimumDropDurationSec, maximumDropDurationSec } = CONDITION_LIMITS;
  if (!Number.isInteger(given.drop_duration_sec) || given.drop_duration_sec < minimumDropDurationSec || given.drop_duration_sec > maximumDropDurationSec) throw new BenchInputError("bad_drop_duration_sec", "drop_duration_sec", `drop_duration_sec isn't a whole number from ${minimumDropDurationSec} to ${maximumDropDurationSec}.`, "Give how many seconds the player's connection lets nothing through, like 10.");
  return given.drop_duration_sec;
}

/**
 * When a message sent now arrives, on one way of a connection with these conditions: after the bytes before it have gone at
 * the connection's rate, half the added ping and up to the jitter later, a resend later for each lost packet, and never
 * before the message sent ahead of it (TCP keeps the order). timing ({ freeAtMs, lastDeliveryAtMs }) is that way's, and
 * moves on. random gives numbers from 0 to 1.
 */
export function deliveryAtMs(timing, { sizeBytes, nowMs, conditions, random }) {
  const sendingStartsAtMs = Math.max(nowMs, timing.freeAtMs);
  timing.freeAtMs = sendingStartsAtMs + (conditions.maximumBytesPerSec === null ? 0 : (sizeBytes / conditions.maximumBytesPerSec) * 1000);
  let delayMs = conditions.addedPingDurationMs / 2 + random() * conditions.jitterDurationMs;
  if (conditions.packetLossPct > 0) {
    const packetCount = Math.max(1, Math.ceil(sizeBytes / PACKET_SIZE_BYTES));
    const resendDelayMs = Math.max(MINIMUM_RESEND_DELAY_MS, conditions.addedPingDurationMs);
    for (let packetIndex = 0; packetIndex < packetCount; packetIndex++) {
      // A resend can be lost too, each waiting twice as long as the one before, as TCP's do.
      for (let resendIndex = 0; random() * 100 < conditions.packetLossPct && resendIndex < 6; resendIndex++) delayMs += resendDelayMs * 2 ** resendIndex;
    }
  }
  const arrivesAtMs = Math.max(timing.freeAtMs + delayMs, timing.lastDeliveryAtMs);
  timing.lastDeliveryAtMs = arrivesAtMs;
  return arrivesAtMs;
}

/**
 * One way of a player's connection through the bench: send(sizeBytes, deliver) runs deliver when the message arrives under
 * the conditions conditionsNow() gives, in the order sent; dropUntil(atMs) lets nothing through until then; close() forgets
 * what's still on its way. Untouched, and with nothing on its way, a message goes straight through.
 */
export class ConditionedLink {
  #conditionsNow;
  #nowMs;
  #random;
  #queue = [];
  #timing = { freeAtMs: 0, lastDeliveryAtMs: 0 };
  #dropEndsAtMs = 0;
  #timer = null;
  #isClosed = false;

  constructor(conditionsNow, { nowMs = () => Date.now(), random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 } = {}) {
    this.#conditionsNow = conditionsNow;
    this.#nowMs = nowMs;
    this.#random = random;
  }

  send(sizeBytes, deliver) {
    if (this.#isClosed) return;
    const nowMs = this.#nowMs();
    const conditions = this.#conditionsNow();
    if (isConnectionUntouched(conditions) && !this.#queue.length && nowMs >= this.#dropEndsAtMs) {
      this.#timing = { freeAtMs: nowMs, lastDeliveryAtMs: nowMs };
      return deliver();
    }
    this.#queue.push({ arrivesAtMs: deliveryAtMs(this.#timing, { sizeBytes, nowMs, conditions, random: this.#random }), deliver });
    this.#pump();
  }

  dropUntil(atMs) {
    this.#dropEndsAtMs = Math.max(this.#dropEndsAtMs, atMs);
    this.#pump();
  }

  close() {
    this.#isClosed = true;
    clearTimeout(this.#timer);
    this.#queue = [];
  }

  #pump() {
    clearTimeout(this.#timer);
    this.#timer = null;
    const nowMs = this.#nowMs();
    if (nowMs < this.#dropEndsAtMs) {
      this.#timer = setTimeout(() => this.#pump(), this.#dropEndsAtMs - nowMs);
      return;
    }
    while (this.#queue.length && this.#queue[0].arrivesAtMs <= nowMs) this.#queue.shift().deliver();
    if (this.#queue.length) this.#timer = setTimeout(() => this.#pump(), Math.max(0, this.#queue[0].arrivesAtMs - nowMs));
  }
}

/**
 * The bench's slow device, run in the game's frame (served as _zaisma/device.js): the dev page tells it how fast this
 * player's device runs (deviceSpeedPct), and each animation frame and timer the game runs then takes as much longer, the
 * frame busy for the time a slower device would need. Work in the game's own workers isn't slowed.
 */
export const deviceScriptSource = (benchOrigin) => `(${deviceScript.toString()})(${JSON.stringify(benchOrigin)});\n`;

function deviceScript(benchOrigin) {
  let deviceSpeedPct = 100;
  addEventListener("message", (event) => {
    if (event.origin !== benchOrigin || !event.data || event.data.kind !== "zaisma-bench-device") return;
    const speedPct = Number(event.data.deviceSpeedPct);
    deviceSpeedPct = Number.isFinite(speedPct) && speedPct >= 5 && speedPct <= 100 ? speedPct : 100;
  });
  const slowed = (callback) =>
    function (...callbackArguments) {
      if (deviceSpeedPct === 100) return callback.apply(this, callbackArguments);
      const startedAtMs = performance.now();
      try {
        return callback.apply(this, callbackArguments);
      } finally {
        const busyUntilMs = performance.now() + (performance.now() - startedAtMs) * (100 / deviceSpeedPct - 1);
        while (performance.now() < busyUntilMs) {
          // Busy, as a slower device would be.
        }
      }
    };
  const browserFrame = window.requestAnimationFrame;
  window.requestAnimationFrame = (callback) => browserFrame.call(window, typeof callback === "function" ? slowed(callback) : callback);
  for (const name of ["setTimeout", "setInterval"]) {
    const browserTimer = window[name];
    window[name] = (callback, ...timerArguments) => browserTimer.call(window, typeof callback === "function" ? slowed(callback) : callback, ...timerArguments);
  }
}
