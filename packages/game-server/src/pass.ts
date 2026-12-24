/**
 * Player passes: standard JWTs, signed with Ed25519 (alg EdDSA) today and checked with ML-DSA-65 too (alg ML-DSA-65,
 * RFC 9964: post-quantum), so Zaisma can change how it signs without breaking a server on this copy. Our rooms check
 * them, and so can any developer's own server, using its game's keys, published at /v1/pass-keys/<gameSlug>. The keys
 * decide which methods count: each key checks its own method alone, and a method with no key in the list isn't trusted.
 */

/**
 * What a pass proves: who the player is, for which game, until when. Nothing more; anything else
 * about an account (its name) comes from its public profile, <issuer>/v1/players/<id>. A game that
 * needs accounts gives guests no pass at all. Fields can be added within v1; none is removed.
 */
export interface PassClaims {
  /** Player ID. An account's is the same in every game; a guest's is random and only valid for this pass. */
  sub: string;
  /** A guest's generated name. Account passes carry none. */
  name?: string;
  /** The game's slug: a pass only works for the game it was issued for. */
  aud: string;
  /** Who made it: https://rooms.zaisma.com (PASS_ISSUER_URL) on zaisma.com. */
  iss: string;
  /** The pass contract it follows: 1. verifyPass refuses a number it doesn't know (wrong_version). */
  pass_version_number: number;
  /** guest or account, or a kind added later: treat one your server doesn't know as a guest. */
  kind: PlayerKind | (string & {});
  /**
   * v1's chat setting, still sent for servers that don't read who_reads_my_chat: a stricter stand-in for it
   * (nobody when the account's chat is stopped or it reads no chat, friends for Friends, anyone otherwise),
   * read by canChat only on a pass without who_reads_my_chat. Guests' passes have none: guests never type.
   */
  who_can_chat?: WhoCanChat | (string & {});
  /**
   * Who reads what this account types: its friends in its chat group, anyone in its chat group, everyone, or
   * nobody while its chat is stopped; a choice added later reaches nobody. Guests' passes have none.
   */
  who_reads_my_chat?: WhoReadsMyChat | "nobody" | (string & {});
  /** Whether this account reads others' chat at all: false when the player turned it off. Guests' passes have none. */
  chat_reading_enabled?: boolean;
  /**
   * Who hears this account talk, in games with voice: the same choices and the same narrowing as who_reads_my_chat
   * (nobody while its chat is stopped). A pass without it is heard as far as it's read (canVoiceChat). Guests' passes have none.
   */
  who_hears_my_voice?: WhoReadsMyChat | "nobody" | (string & {});
  /** Whether this account hears others talk at all: false when the player turned it off. Guests' passes have none. */
  voice_hearing_enabled?: boolean;
  /**
   * The player's network, sealed for Zaisma alone with a fresh nonce on every pass: it says nothing to your
   * server, and two seals of one network look nothing alike. Zaisma's chat check opens it for the witness rule
   * (anyone under 18 types only where two independent players read it). Pass it on as it is, in the pass.
   */
  network_seal?: string;
  /**
   * An account's chat group (chat_group_…): Friends and My age band reach only the same group, and only a
   * sender who chose Everyone crosses it. Opaque and different in every game, so it never says an age; a game
   * could guess which group is the younger one from its size.
   */
  chat_group_id?: string;
  /**
   * An account's own player tag in this game (player_tag_…): opaque, and different in every game, so
   * it says nothing outside it. Other passes list it to say they're friends (friend_player_tag_ids) or
   * have a block (block_player_tag_ids). Guests' passes have none.
   */
  player_tag_id?: string;
  /**
   * The player tags of an account's friends, up to 200, as they were when the pass was made: never
   * their player IDs, so a game learns only which of its own players are friends, by their passes
   * (passesAreFriends). Friends are always two-way, so passesAreFriends asks both passes. Guests'
   * passes have none.
   */
  friend_player_tag_ids?: string[];
  /**
   * The player tags of the accounts this one has a block with, either way, newest first and up to 100,
   * as they were when the pass was made. Never says who made a block, and means nothing without the
   * other player's pass: two players have a block between them when either pass lists the other's
   * player_tag_id (passesHaveBlockBetween).
   */
  block_player_tag_ids?: string[];
  /**
   * The account's party in this game (party_tag_…), when it's in one: Zaisma's parties of friends who play together. The same in every
   * member's pass and different in every game, so it says only who came together (passesAreInSameParty). Nothing else about the party.
   */
  party_tag_id?: string;
  /** Whether this account leads its party, with party_tag_id: the one whose room the party follows. */
  is_party_leader?: boolean;
  /** How many accounts are in the party when the pass was made (1..16), with party_tag_id, so rooms hold seats together. */
  party_member_count?: number;
  /**
   * The permanent items the player owns in this game (bought or granted, not refunded), by item_name, as
   * they were when the pass was made: an account's, or a guest's who bought on Zaisma (a guest who buys keeps
   * one player ID in that browser); [] for other guests and when the player owns nothing here. Consumables are
   * never listed: they're delivered once and then they're the game's to count.
   */
  owned_item_names: string[];
  iat: number;
  exp: number;
}

/**
 * A signed-in Zaisma account, a guest, or a player from outside Zaisma (outside_zaisma): one your own server let
 * in without a Zaisma pass, by its identifyPlayer (signed in with Zaisma, or your game's own accounts) or as a
 * guest from elsewhere (outsideGuestsEnabled). Zaisma's rooms and passes never give outside_zaisma.
 */
export type PlayerKind = "guest" | "account" | "outside_zaisma";

/** v1's chat setting: no chat, friends only, or anyone in the same chat group, both ways. who_reads_my_chat replaces it. */
export type WhoCanChat = "nobody" | "friends" | "anyone";

/** Who reads what a player types: friends in their chat group, anyone in it, or everyone (the only choice that crosses chat groups). */
export type WhoReadsMyChat = "friends" | "my_age_band" | "everyone";

/** How far one side of chat reaches: a sender's who_reads_my_chat, or whose chat a reader reads. */
export type ChatReach = "nobody" | "friends" | "my_age_band" | "everyone";

/**
 * How far a pass's chat reaches, sending and reading. A pass with who_reads_my_chat says so directly (and reads
 * everyone's chat unless chat_reading_enabled is false); a v1 pass's who_can_chat counts for both sides, as v1's
 * two-way rule did (friends: friends; anyone: the chat group). Unknown choices reach nobody. A guest (or a kind this
 * copy doesn't know) sends to nobody and reads everyone, but only what senders chose Everyone for reaches them.
 */
export function chatReachOf(claims: Pick<PassClaims, "kind" | "who_can_chat" | "who_reads_my_chat" | "chat_reading_enabled">): { sending: ChatReach; reading: ChatReach } {
  if (claims.kind !== "account") return { sending: "nobody", reading: "everyone" };
  if (claims.who_reads_my_chat !== undefined) {
    const sending = (["friends", "my_age_band", "everyone"] as const).find((reach) => reach === claims.who_reads_my_chat) ?? "nobody";
    return { sending, reading: claims.chat_reading_enabled === false ? "nobody" : "everyone" };
  }
  const reach: ChatReach = claims.who_can_chat === "friends" ? "friends" : claims.who_can_chat === "anyone" ? "my_age_band" : "nobody";
  return { sending: reach, reading: reach };
}

/** Whether one side's reach takes in the other player: everyone; the same chat group; or a friend in it. */
export function isWithinChatReach(reach: ChatReach, other: { isSameChatGroup: boolean; isFriend: boolean }): boolean {
  if (reach === "everyone") return true;
  if (reach === "my_age_band") return other.isSameChatGroup;
  return reach === "friends" && other.isSameChatGroup && other.isFriend;
}

/** A pass's JWS header typ (RFC 8725 explicit typing): verifyPass refuses any other token (wrong_kind). */
export const PASS_TOKEN_TYPE = "pass+jwt";

/** The pass contract this copy reads: verifyPass refuses any other pass_version_number (wrong_version). */
export const PASS_VERSION_NUMBER = 1;

/** Zaisma's pass issuer: verifyPass expects it unless told another (a local preview of Zaisma). */
export const PASS_ISSUER_URL = "https://rooms.zaisma.com";

/** The pass helpers take passes verifyPass checked: anything else is a mistake in the server's code, not a player's. */
function mustBePasses(first: PassClaims, second: PassClaims, helper: string): void {
  for (const pass of [first, second]) {
    if (!pass || typeof pass !== "object" || typeof pass.sub !== "string") throw new TypeError(`${helper} takes two passes' claims, as verifyPass answered them.`);
  }
}

/**
 * Whether two players have a block between them, by the passes your server checked (verifyPass): either
 * one blocked the other, which neither pass says. A block is a wall both ways: deliver nothing from one
 * to the other (chat, voice, emotes) and don't match them together when you can help it, but never keep
 * either out of a room. A new block reaches your server with the blocker's next pass, and the blocker's
 * game also tells the room ({ type: "block", playerId }), which room.hasBlockBetween covers.
 */
export function passesHaveBlockBetween(first: PassClaims, second: PassClaims): boolean {
  mustBePasses(first, second, "passesHaveBlockBetween");
  if (first.sub === second.sub) return false;
  const lists = (pass: PassClaims, other: PassClaims) => typeof other.player_tag_id === "string" && Array.isArray(pass.block_player_tag_ids) && pass.block_player_tag_ids.includes(other.player_tag_id);
  return lists(first, second) || lists(second, first);
}

/**
 * Whether two players came in the same Zaisma party, by the passes your server checked (verifyPass): both accounts with the same
 * party_tag_id, as their parties were when the passes were made. Use it to seat a party together or put it on one team.
 */
export function passesAreInSameParty(first: PassClaims, second: PassClaims): boolean {
  mustBePasses(first, second, "passesAreInSameParty");
  if (first.kind !== "account" || second.kind !== "account" || first.sub === second.sub) return false;
  return typeof first.party_tag_id === "string" && first.party_tag_id === second.party_tag_id;
}

/** A player's party as a room knows it (room.partyOf): its tag in this game, and whether they lead it. */
export interface PlayerParty {
  partyTagId: string;
  isLeader: boolean;
}

/** The party a checked pass says its player came in, or null. */
export const partyOfPass = (claims: PassClaims): PlayerParty | null => (claims.kind === "account" && typeof claims.party_tag_id === "string" ? { partyTagId: claims.party_tag_id, isLeader: claims.is_party_leader === true } : null);

/** How many members a checked pass says are in its player's party (1 when not in a party or omitted). */
export const partyMemberCountOfPass = (claims: PassClaims): number =>
  claims.kind === "account" && typeof claims.party_tag_id === "string" && Number.isInteger(claims.party_member_count) && claims.party_member_count! >= 1 ? Math.min(16, claims.party_member_count!) : 1;

/**
 * Whether two players are Zaisma friends, by the passes your server checked (verifyPass): both accounts,
 * each pass listing the other's player_tag_id, so removing a friend holds as soon as either side has a
 * new pass. It works across rooms too: any two passes for the game. Use it for friends-only chat (canChat
 * does), parties, or showing a player their friends; guests are never anyone's friend.
 */
export function passesAreFriends(first: PassClaims, second: PassClaims): boolean {
  mustBePasses(first, second, "passesAreFriends");
  if (first.kind !== "account" || second.kind !== "account" || first.sub === second.sub) return false;
  const lists = (pass: PassClaims, other: PassClaims) => typeof other.player_tag_id === "string" && Array.isArray(pass.friend_player_tag_ids) && pass.friend_player_tag_ids.includes(other.player_tag_id);
  return lists(first, second) && lists(second, first);
}

/**
 * Whether the first player's chat may reach the second: first is the sender, second the reader, and the order
 * matters (ask both ways for a two-way check, like voice between two players). Both accounts, no block between
 * them, the reader reads chat, and the sender's choice takes the reader in: everyone; anyone in the same chat
 * group (My age band); or a friend in it (passesAreFriends). A guest never sends, and reads only an account that
 * chose Everyone (a guest has no chat group and is nobody's friend). Use it on every message your own
 * server delivers, text or voice; Zaisma's chat check (checkChat) applies the same rule, and the witness rule on
 * top (anyone under 18 types only where two independent players read it), and so do rooms (room.chat).
 */
export function canChat(first: PassClaims, second: PassClaims): boolean {
  mustBePasses(first, second, "canChat");
  if (first.kind !== "account" || first.sub === second.sub) return false;
  if (passesHaveBlockBetween(first, second)) return false;
  // A guest reads with no chat group: only Everyone reaches them. An account without one reads nothing.
  if (typeof first.chat_group_id !== "string" || (second.kind === "account" && typeof second.chat_group_id !== "string")) return false;
  const other = { isSameChatGroup: second.kind === "account" && first.chat_group_id === second.chat_group_id, isFriend: passesAreFriends(first, second) };
  return isWithinChatReach(chatReachOf(first).sending, other) && isWithinChatReach(chatReachOf(second).reading, other);
}

/**
 * Whether the first player's voice may reach the second: first is the speaker, second the listener, and the order
 * matters. canChat's rule over the voice choices: the speaker an account, no block between them, the listener hears voice,
 * and the speaker's who_hears_my_voice takes the listener in (everyone; the same chat group; or a friend in it). A guest
 * never talks, and hears only accounts that chose Everyone. A pass
 * from before voice is heard as far as it's read. Zaisma's rooms apply it, and the witness rule on top (anyone under
 * 18 is heard only where two independent players hear them too); use it on any voice your own server passes on.
 */
export function canVoiceChat(first: PassClaims, second: PassClaims): boolean {
  mustBePasses(first, second, "canVoiceChat");
  const voiceSide = (claims: PassClaims): PassClaims => ({
    ...claims,
    who_reads_my_chat: claims.who_hears_my_voice ?? claims.who_reads_my_chat,
    chat_reading_enabled: claims.voice_hearing_enabled ?? claims.chat_reading_enabled,
  });
  return canChat(voiceSide(first), voiceSide(second));
}

/** A published key: an Ed25519 JWK (kty OKP, its key in x), or an ML-DSA-65 one (RFC 9964: kty AKP, alg ML-DSA-65, its key in pub). */
export type PublicKey = JsonWebKey & { kid: string; pub?: string };

/** Why verifyPass refused a pass. wrong_kind: a receipt, or another token. wrong_version: a pass_version_number this copy doesn't know. */
export type PassErrorCode = "malformed" | "unknown_key" | "bad_signature" | "expired" | "wrong_game" | "wrong_issuer" | "wrong_kind" | "wrong_version";

// Plain class fields (no TypeScript-only syntax) so Node can run this file directly.
export class PassError extends Error {
  readonly code: PassErrorCode;
  constructor(code: PassErrorCode) {
    super(`Player pass rejected: ${code}`);
    this.code = code;
  }
}

/** Why verifyReceipt refused a receipt. wrong_kind: it's a pass, or another token. wrong_version: a receipt_version_number this copy doesn't know. */
export type ReceiptErrorCode = "malformed" | "unknown_key" | "bad_signature" | "expired" | "wrong_game" | "wrong_issuer" | "wrong_kind" | "wrong_version";

export class ReceiptError extends Error {
  readonly code: ReceiptErrorCode;
  constructor(code: ReceiptErrorCode) {
    super(`Receipt rejected: ${code}`);
    this.name = "ReceiptError";
    this.code = code;
  }
}

/** A receipt's JWS header typ (RFC 8725 explicit typing): verifyReceipt refuses any other token (wrong_kind). */
export const RECEIPT_TOKEN_TYPE = "receipt+jwt";

/** Who signs receipts on zaisma.com: a receipt's iss, apart from a pass's (PASS_ISSUER_URL). */
export const RECEIPT_ISSUER_URL = "https://rooms.zaisma.com/receipts";

/** The receipt contract this copy reads: verifyReceipt refuses any other receipt_version_number (wrong_version). */
export const RECEIPT_VERSION_NUMBER = 1;

const ED25519 = { name: "Ed25519" } as const;
const ML_DSA_65 = { name: "ML-DSA-65" } as const;

/** How a pass or receipt is signed, as its JWS header's alg says. */
export type SignatureMethod = "EdDSA" | "ML-DSA-65";

/** The method a public key checks, by what kind of key it is, never by what a token says; null for a key this copy can't use. */
function signatureMethodOf(jwk: PublicKey): SignatureMethod | null {
  if (jwk.kty === "OKP" && jwk.crv === "Ed25519" && (jwk.alg === undefined || jwk.alg === "EdDSA" || jwk.alg === "Ed25519")) return "EdDSA";
  if (jwk.kty === "AKP" && jwk.alg === "ML-DSA-65" && typeof jwk.pub === "string") return "ML-DSA-65";
  return null;
}

/** A JWK as WebCrypto takes it. Workers' types don't know ML-DSA's fields yet. */
const asJwk = (jwk: { kty: string; alg: string; pub: string; priv?: string }) => jwk as JsonWebKey;

/** ML-DSA here comes from the platform alone. Not a PassError: the pass may be fine, and this server can't tell. */
async function importMlDsaKey(jwk: { kty: string; alg: string; pub: string; priv?: string }, use: "sign" | "verify"): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey("jwk", asJwk(jwk), ML_DSA_65, false, [use]);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "NotSupportedError") throw error;
    throw new Error("This runtime has no ML-DSA-65, which this pass or receipt is signed with. Run the server on Node 24.7 or newer.");
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function keyId(publicKeyBase64Url: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(publicKeyBase64Url)));
  return toBase64Url(digest).slice(0, 16);
}

/** Make a new signing key, as a JWK string for a signing secret (the rooms Worker's PASS_SIGNING_KEY and RECEIPT_SIGNING_KEY). */
export async function generateSigningKey(method: SignatureMethod = "EdDSA"): Promise<string> {
  if (method === "ML-DSA-65") return signingSecretFromMlDsaSeed(crypto.getRandomValues(new Uint8Array(32)));
  const pair = (await crypto.subtle.generateKey(ED25519, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, d: jwk.d });
}

/** The ML-DSA-65 signing secret a 32-byte seed stands for (FIPS 204's seed form), as the JWK string loadSigningKey takes. */
export async function signingSecretFromMlDsaSeed(seed: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey("raw-seed" as never, seed as never, ML_DSA_65 as never, true, ["sign"]);
  const jwk = (await crypto.subtle.exportKey("jwk", key)) as unknown as { pub: string; priv: string };
  return JSON.stringify({ kty: "AKP", alg: "ML-DSA-65", pub: jwk.pub, priv: jwk.priv });
}

export interface SigningKey {
  key: CryptoKey;
  publicKey: PublicKey;
}

export async function loadSigningKey(secret: string): Promise<SigningKey> {
  const jwk = JSON.parse(secret) as JsonWebKey & { pub?: string; priv?: string };
  if (jwk.kty === "AKP") {
    if (jwk.alg !== "ML-DSA-65" || !jwk.pub || !jwk.priv) throw new Error("An ML-DSA signing key must be an ML-DSA-65 private JWK");
    const key = await importMlDsaKey({ kty: "AKP", alg: "ML-DSA-65", pub: jwk.pub, priv: jwk.priv }, "sign");
    return { key, publicKey: { kty: "AKP", alg: "ML-DSA-65", pub: jwk.pub, kid: await keyId(jwk.pub), use: "sig" } as PublicKey };
  }
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || !jwk.x || !jwk.d) throw new Error("A signing key must be an Ed25519 private JWK");
  const key = await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d }, ED25519, false, ["sign"]);
  const publicKey: PublicKey = { kty: "OKP", crv: "Ed25519", x: jwk.x, kid: await keyId(jwk.x), alg: "EdDSA", use: "sig" } as PublicKey;
  return { key, publicKey };
}

/** A token of either kind: its typ in the header, signed as the key's method says. */
export async function signToken(signing: SigningKey, typ: string, claims: object): Promise<string> {
  const method = signatureMethodOf(signing.publicKey);
  if (!method) throw new Error("A signing key must be Ed25519 or ML-DSA-65");
  const header = toBase64Url(encoder.encode(JSON.stringify({ alg: method, typ, kid: signing.publicKey.kid })));
  const body = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const signature = new Uint8Array(await crypto.subtle.sign(method === "EdDSA" ? ED25519 : ML_DSA_65, signing.key, encoder.encode(`${header}.${body}`)));
  return `${header}.${body}.${toBase64Url(signature)}`;
}

/** A pass to sign: Zaisma always lists owned_item_names, and verifyPass reads a pass without them as owning nothing. */
export async function signPass(signing: SigningKey, claims: Omit<PassClaims, "owned_item_names"> & { owned_item_names?: string[] }): Promise<string> {
  return signToken(signing, PASS_TOKEN_TYPE, claims);
}

export function jwks(keys: PublicKey[]): { keys: PublicKey[] } {
  return { keys };
}

/**
 * A token's claims once its signature checks out against one of the keys, for verifyPass and verifyReceipt, which
 * say how to refuse. isKind checks the header's typ before any key is looked up, so a token of the other kind is
 * wrong_kind wherever it's checked, whichever keys are at hand; it only ever refuses, so an unsigned header is enough.
 * The header's alg only ever refuses too: the key found by kid says which method checks the signature, so a token
 * naming another method never gets a check it would pass.
 */
async function signedToken(
  token: string,
  keys: PublicKey[],
  isKind: (typ: unknown) => boolean,
  refuse: (code: "malformed" | "unknown_key" | "bad_signature" | "wrong_kind") => Error,
): Promise<{ claims: Record<string, unknown> }> {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) throw refuse("malformed");
  let header: { alg?: string; kid?: string; typ?: unknown };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(decoder.decode(fromBase64Url(parts[0]!)));
    claims = JSON.parse(decoder.decode(fromBase64Url(parts[1]!)));
  } catch {
    throw refuse("malformed");
  }
  if (!header || (header.alg !== "EdDSA" && header.alg !== "ML-DSA-65") || !claims || typeof claims !== "object") throw refuse("malformed");
  if (!isKind(header.typ)) throw refuse("wrong_kind");
  const jwk = keys.find((publicKey) => publicKey.kid === header.kid);
  if (!jwk) throw refuse("unknown_key");
  const method = signatureMethodOf(jwk);
  if (method !== header.alg) throw refuse("bad_signature");
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = fromBase64Url(parts[2]!);
  } catch {
    throw refuse("malformed");
  }
  const key = method === "EdDSA" ? await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x: jwk.x }, ED25519, false, ["verify"]) : await importMlDsaKey({ kty: "AKP", alg: "ML-DSA-65", pub: jwk.pub! }, "verify");
  if (!(await crypto.subtle.verify(method === "EdDSA" ? ED25519 : ML_DSA_65, key, signature, encoder.encode(`${parts[0]}.${parts[1]}`)))) throw refuse("bad_signature");
  return { claims };
}

const isStringList = (given: unknown) => Array.isArray(given) && given.every((entry) => typeof entry === "string");

/** What verifyPass checks a pass against: the game it's for, and who made it (PASS_ISSUER_URL unless a local preview of Zaisma). */
export interface PassExpectations {
  gameSlug: string;
  issuerUrl?: string;
  /** The time to check exp against, in epoch milliseconds: now unless a test says otherwise. */
  nowMs?: number;
}

/** Check a pass. Throws PassError if it's forged, expired, for another game, not a pass, or a version this copy doesn't know. */
export async function verifyPass(token: string, keys: PublicKey[], expect: PassExpectations): Promise<PassClaims> {
  // A receipt, or any other token, never stands in for a pass, whichever keys it's checked against.
  const { claims: signed } = await signedToken(token, keys, (typ) => typ === PASS_TOKEN_TYPE, (code) => new PassError(code));
  const claims = signed as unknown as PassClaims;
  if (claims.pass_version_number !== PASS_VERSION_NUMBER) throw new PassError("wrong_version");
  const nowSec = Math.floor((expect.nowMs ?? Date.now()) / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= nowSec) throw new PassError("expired");
  if (claims.iss !== (expect.issuerUrl ?? PASS_ISSUER_URL)) throw new PassError("wrong_issuer");
  if (claims.aud !== expect.gameSlug) throw new PassError("wrong_game");
  if (typeof claims.sub !== "string" || typeof claims.kind !== "string") throw new PassError("malformed");
  if (claims.kind === "guest" && typeof claims.name !== "string") throw new PassError("malformed");
  if (claims.who_can_chat !== undefined && typeof claims.who_can_chat !== "string") throw new PassError("malformed");
  if (claims.chat_group_id !== undefined && typeof claims.chat_group_id !== "string") throw new PassError("malformed");
  if (claims.who_reads_my_chat !== undefined && typeof claims.who_reads_my_chat !== "string") throw new PassError("malformed");
  if (claims.chat_reading_enabled !== undefined && typeof claims.chat_reading_enabled !== "boolean") throw new PassError("malformed");
  if (claims.network_seal !== undefined && typeof claims.network_seal !== "string") throw new PassError("malformed");
  if (claims.player_tag_id !== undefined && typeof claims.player_tag_id !== "string") throw new PassError("malformed");
  if (claims.friend_player_tag_ids !== undefined && !isStringList(claims.friend_player_tag_ids)) throw new PassError("malformed");
  if (claims.block_player_tag_ids !== undefined && !isStringList(claims.block_player_tag_ids)) throw new PassError("malformed");
  if (claims.party_tag_id !== undefined && typeof claims.party_tag_id !== "string") throw new PassError("malformed");
  if (claims.is_party_leader !== undefined && typeof claims.is_party_leader !== "boolean") throw new PassError("malformed");
  if (claims.party_member_count !== undefined && (!Number.isInteger(claims.party_member_count) || claims.party_member_count < 1 || claims.party_member_count > 16)) throw new PassError("malformed");
  if (claims.owned_item_names === undefined) claims.owned_item_names = [];
  if (!isStringList(claims.owned_item_names)) throw new PassError("malformed");
  return claims;
}

/** How long past its date a room still takes a pass from a player it has a place for: one more of a pass's 24 hours, so a pass someone else got hold of is never good for long. */
export const RAN_OUT_PASS_DURATION_SEC = 24 * 3600;

/**
 * Check a pass at a room's door, for a hello. As verifyPass, with one difference: a pass that ran out less than
 * RAN_OUT_PASS_DURATION_SEC ago is still taken from a player the room has a place for (hasPlaceFor, asked with the pass's
 * player ID once everything else about it checked out: they're in the match, or their seat is held). A connection that drops
 * late in a long match is that stay carried on, not a new join, so the clock alone never takes a player out of a match.
 * Anyone else's run-out pass is refused as always (expired). Not part of the package's public surface: rooms use it, games don't.
 */
export async function verifyPassAtRoom(token: string, keys: PublicKey[], expect: PassExpectations, hasPlaceFor: (playerId: string) => boolean | Promise<boolean>): Promise<PassClaims> {
  try {
    return await verifyPass(token, keys, expect);
  } catch (error) {
    if (!(error instanceof PassError) || error.code !== "expired") throw error;
    // Everything else about it is checked the same way, against the clock a day back.
    const claims = await verifyPass(token, keys, { ...expect, nowMs: (expect.nowMs ?? Date.now()) - RAN_OUT_PASS_DURATION_SEC * 1000 });
    if (!(await hasPlaceFor(claims.sub))) throw error;
    return claims;
  }
}

/**
 * What a receipt proves: that this player bought or was granted this item in this game, and the purchase's
 * status when the receipt was signed. Signed with Zaisma's receipt key, published for good at its own address
 * (/.well-known/receipt-jwks.json), apart from the pass key, so a receipt never expires and a receipt key never
 * signs a pass anyone takes. Its typ is receipt+jwt and its issuer
 * <pass issuer>/receipts (https://rooms.zaisma.com/receipts), so no JWT library takes it for a pass.
 *
 * Deliver once per purchase_id, and only when purchase_status is completed; never compare receipt strings,
 * since the same purchase signs again with a new iat. item_kind, purchase_source and purchase_status may gain
 * values within v1: a value your server doesn't know means don't deliver.
 */
export interface ReceiptClaims {
  /** The player's ID. */
  sub: string;
  /** The game's slug: a receipt is for the game it was issued for. */
  aud: string;
  /** https://rooms.zaisma.com/receipts on zaisma.com: the pass issuer with /receipts. */
  iss: string;
  /** The purchase's ID, as purchase_id, for JWT tools. */
  jti: string;
  /** The receipt contract it follows: 1. verifyReceipt refuses a number it doesn't know. */
  receipt_version_number: number;
  /** The purchase's ID (purchase_…): one purchase, one delivery. */
  purchase_id: string;
  /** When it was bought or granted, as an ISO date. */
  purchased_at: string;
  /** completed, refunded or charged_back when it was signed; deliver only on completed. */
  purchase_status: "completed" | "refunded" | "charged_back" | (string & {});
  item_name: string;
  item_kind: "permanent" | "consumable" | (string & {});
  /** How many of the item: 1 for a permanent item. */
  item_count: number;
  /** sale: paid through the buy sheet. grant: the developer gave it, with no money. */
  purchase_source: "sale" | "grant" | (string & {});
  /** What the whole purchase paid, in the currency's minor units; null for a grant. */
  paid_minor_units: number | null;
  currency_code: string | null;
  /** The game's own ID for the player's account in its own system, as the game gave it; null when it gave none. */
  game_account_id: string | null;
  /** When the receipt was signed, in epoch seconds (not when it was bought: that's purchased_at). */
  iat: number;
  /** No receipt expires today; verifyReceipt refuses one past its exp if one ever does. */
  exp?: number;
}

/** What verifyReceipt checks a receipt against: the game it's for, and who made it (RECEIPT_ISSUER_URL unless a local preview of Zaisma). */
export interface ReceiptExpectations {
  gameSlug: string;
  issuerUrl?: string;
  /** The time to check exp against, in epoch milliseconds: now unless a test says otherwise. */
  nowMs?: number;
}

/** Check a receipt. Throws ReceiptError if it's forged, for another game, a pass (wrong_kind), past its exp, or a version this copy doesn't know. */
export async function verifyReceipt(token: string, keys: PublicKey[], expect: ReceiptExpectations): Promise<ReceiptClaims> {
  const { claims: signed } = await signedToken(token, keys, (typ) => typ === RECEIPT_TOKEN_TYPE, (code) => new ReceiptError(code));
  const claims = signed as unknown as ReceiptClaims;
  if (claims.receipt_version_number !== RECEIPT_VERSION_NUMBER) throw new ReceiptError(Number.isInteger(claims.receipt_version_number) ? "wrong_version" : "malformed");
  if (claims.exp !== undefined && (typeof claims.exp !== "number" || claims.exp <= Math.floor((expect.nowMs ?? Date.now()) / 1000))) throw new ReceiptError("expired");
  if (claims.iss !== (expect.issuerUrl ?? RECEIPT_ISSUER_URL)) throw new ReceiptError("wrong_issuer");
  if (claims.aud !== expect.gameSlug) throw new ReceiptError("wrong_game");
  const isText = (given: unknown) => typeof given === "string" && given.length > 0;
  const isNullOr = (given: unknown, type: string) => given === null || typeof given === type;
  if (
    !isText(claims.sub) ||
    !isText(claims.jti) ||
    !isText(claims.purchase_id) ||
    !isText(claims.purchased_at) ||
    !isText(claims.purchase_status) ||
    !isText(claims.item_name) ||
    !isText(claims.item_kind) ||
    !Number.isInteger(claims.item_count) ||
    !isText(claims.purchase_source) ||
    !isNullOr(claims.paid_minor_units, "number") ||
    !isNullOr(claims.currency_code, "string") ||
    !isNullOr(claims.game_account_id, "string") ||
    typeof claims.iat !== "number"
  ) {
    throw new ReceiptError("malformed");
  }
  return claims;
}
