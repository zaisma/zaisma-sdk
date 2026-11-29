// What every part of the online core shares about the room: this piece's errors, how its messages and bytes are
// marked so the game's own pass by untouched, and the hash both sides compare so a game and a game server that
// declare different things say so instead of misreading each other. The same in a player's game and on a game server.
import { PieceError } from "../piece/index.js";

export const PIECE_NAME = "@zaisma/net";

/** Throws this piece's error: code stable, field the argument at fault (or null), fix what to do. */
export function refuse(code, message, field, fix) {
  throw new PieceError(PIECE_NAME, code, { message, field: field ?? null, fix });
}

/** Whether something is a plain object (not null, not a list). */
export const isPlainObject = (given) => given !== null && typeof given === "object" && !Array.isArray(given);

/** Refuses an argument the call doesn't take, naming the ones it does. */
export function refuseUnknown(given, known, what) {
  if (given === undefined) return;
  if (!isPlainObject(given)) refuse("bad_argument", `${what} takes an object.`, what, `Give { ${known.join(", ")} }, each optional unless its reference says otherwise.`);
  for (const key of Object.keys(given)) {
    if (!known.includes(key)) refuse("unknown_argument", `${what} has no "${key}".`, key, `It takes: ${known.join(", ")}.`);
  }
}

/** A kind's name: lowercase words joined by underscores, up to 40 characters. */
export const KIND_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** The id of anything shared (a character, a body, an object): 1 to 64 letters, digits, "_", ".", ":" or "-". */
export const SHARED_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

/** A kind's message, wrapped for the room's reliable lane. */
export const wrapMessage = (kindName, kindMessage) => ({ net_kind: kindName, net_message: kindMessage });

/** The kind and message of a room message, or null when it isn't the core's (the game's own). */
export function unwrapMessage(message) {
  if (!isPlainObject(message) || typeof message.net_kind !== "string" || !("net_message" in message)) return null;
  return { kindName: message.net_kind, kindMessage: message.net_message };
}

/** Every run of bytes the core sends starts with this byte, then what it is. The first version of the piece used 0xa5: the two never mix. */
export const BYTES_MARKER_CODE = 0xa6;
/** A sync frame: every simulated kind's snapshots, inputs and acknowledgements, packed in bits. */
export const FRAME_SYNC_CODE = 1;
/** A kind's own bytes: the kind's name, then what it sent. */
export const FRAME_KIND_BYTES_CODE = 2;

/** A kind's own bytes, wrapped for the room. */
export function wrapKindBytes(kindName, bytes) {
  const payload = bytes instanceof Uint8Array ? bytes : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  const wrapped = new Uint8Array(3 + kindName.length + payload.length);
  wrapped[0] = BYTES_MARKER_CODE;
  wrapped[1] = FRAME_KIND_BYTES_CODE;
  wrapped[2] = kindName.length;
  for (let index = 0; index < kindName.length; index += 1) wrapped[3 + index] = kindName.charCodeAt(index);
  wrapped.set(payload, 3 + kindName.length);
  return wrapped;
}

/** The kind and bytes of a kind's own bytes, or null when they aren't whole. */
export function unwrapKindBytes(bytes) {
  if (bytes.length < 4 || bytes.length < 3 + bytes[2]) return null;
  return { kindName: String.fromCharCode(...bytes.subarray(3, 3 + bytes[2])), kindBytes: bytes.subarray(3 + bytes[2]) };
}

/** What a run of bytes from the room is: FRAME_SYNC_CODE, FRAME_KIND_BYTES_CODE, or 0 when it isn't the core's (the game's own). */
export const frameCodeOf = (bytes) => (bytes instanceof Uint8Array && bytes.length >= 2 && bytes[0] === BYTES_MARKER_CODE ? bytes[1] : 0);

/** How many bytes something takes as JSON: what the room would carry. */
export function jsonSizeBytes(given) {
  try {
    const text = JSON.stringify(given);
    return text === undefined ? 0 : new TextEncoder().encode(text).length;
  } catch {
    return Infinity;
  }
}

/** A short hash of a text (FNV-1a), as a whole number that fits 32 bits. */
export function hashNumberOf(text) {
  let hashNumber = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hashNumber ^= text.charCodeAt(index);
    hashNumber = Math.imul(hashNumber, 0x01000193);
  }
  return hashNumber >>> 0;
}
