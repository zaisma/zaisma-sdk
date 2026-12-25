#!/usr/bin/env node
// Run a Zaisma game server on your own Node server (Node 24.7 or later).
//
//   zaisma-game-server ./server.ts --game my-game --port 8080
//
// or from code: import { startServer } from "@zaisma/game-server/node".
//
// Players connect to wss://your-server/v1/rooms/<game>/<code>, the same address
// layout as Zaisma rooms, and prove who they are with Zaisma player passes,
// checked against the keys Zaisma publishes. A game played off its Zaisma page sends a playerToken instead
// (Zaisma.setUpOffZaisma), and identifyPlayer says who that is (signInWithZaismaPlayers for players signed in
// with Zaisma, or your own accounts); outsideGuestsEnabled lets players with none in as guests. Put it behind HTTPS (Caddy, nginx,
// a Cloudflare Tunnel) and add the address to your game's own servers (own_server_urls, or zaisma own-servers).
// The game's requests (onRequest) come to POST /v1/requests/<game> on the same port, and its
// schedules (onSchedule) run while it's up, at the minutes their crons give in UTC. A Zaisma webhook
// whose endpoint_url is https://your-server/v1/webhooks reaches onWebhook, checked with its signing
// secret in the ZAISMA_WEBHOOK_SIGNING_SECRET environment variable.
// The game's database (room.database) is a local SQLite file, --database-file, made on first use.
// Its rooms' states are another, --room-state-file, so a restarted server brings its matches back (onRestored).
// Its secrets (room.secrets, server.secrets) are this process's environment variables, and it calls
// other servers with plain fetch(), with no list: on your own server nothing stands in between.
// With --webtransport-port, --certificate-path and --certificate-key-path, it also serves the fast lane:
// WebTransport on that UDP port, for games that join with transport: "webtransport" (bin/fast-lane.js).
import { WebSocketServer } from "ws";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { basename, dirname, join, resolve } from "node:path";
import { readFileSync, realpathSync } from "node:fs";
import { AchievementError, AvatarItemError, CHAT_CHECK_LIMITS, MATCHMAKER_LIMITS, MatchmakerCore, cleanMatchmakerLabels, isMatchmakerRegion, roomCode as newRoomCode, roomMessageProblem, BUSY_CLOSE_CODE, ENDED_CLOSE_CODE, VERSION_UPDATE_CLOSE_CODE, ERROR_TEXT, NO_ANSWER_CLOSE_CODE, PASS_ISSUER_URL, OUTSIDE_ZAISMA_CHAT_SETTINGS, PassError, ReceiptError, REMOVED_CLOSE_CODE, REQUEST_ERROR_HTTP_STATUS, REQUEST_LIMITS, ROOM_LIMITS, ROOM_MESSAGE_LIMITS, ROOM_TUNING, WEBHOOK_LIMITS, GameServerError, RoomCore, chatSettingsOf, checkChat, readChatMessage, restoreInfoOf, stateSaveIntervalMsOf, passesAreFriends, passesHaveBlockBetween, partyOfPass, partyMemberCountOfPass, answerRequest, startSchedules, checkRoomData, checkedOutsidePlayer, clientIdle, defineGameServer, errorMessage, guestPlayer, newServer, isPlayerToken, isRoomCode, readRequestBody, relay, requestError, runWebhook, tidyRoomInfo, verifyPassAtRoom, verifyReceipt, verifyWebhook } from "../src/internal.ts";
import { addReliabilityRows, hasReliabilityRows, noReliabilityCounts, noReliabilityTotals, noteDrop, noteJoin, noteJoinFailure, noteLeft, readJoinReport, reliabilityLogLine, reliabilityPctOf, settleDrops, takeReliabilityRows } from "../src/internal.ts";
import { OutsideCallError } from "../src/outside-calls.ts";
import { startFastLane } from "./fast-lane.js";
import { checkedStartServerOptions, dataFilesFrom, hasTypeStripping, newerNodeError, loadWasmAsModules, localDatabase, localRoomStates, passKeysFrom, profilesFrom, receiptKeysFrom, secretsFromEnvironment } from "./node-parts.js";

// Code that names OutsideCallError, as Zaisma's sandbox lets it, moves unchanged: nothing here refuses a call, so instanceof is simply false.
globalThis.OutsideCallError ??= OutsideCallError;

const HELLO_MS = 5000;
/**
 * How often rooms check on their players (idle, hidden, held seats, players whose time to reconnect ran
 * out), and drop connections that stopped answering. Rooms that tick also check reconnects every tick.
 */
const SWEEP_MS = 5 * 1000;
/** A connection with no ping or message for this long is dropped. Games ping every 25 seconds (once a minute while hidden). */
const DEAD_MS = 75 * 1000;
/** How often the log says how playing in rooms went, when anything happened. */
const RELIABILITY_LOG_INTERVAL_MS = 60 * 1000;
/** The most of a request read: the request, its pass and the JSON around them. */
const MAXIMUM_REQUEST_BODY_SIZE_BYTES = REQUEST_LIMITS.maximumRequestSizeBytes + REQUEST_LIMITS.maximumPassSizeBytes + 1024;
/** The most of one WebSocket message: a hello with the fullest pass and joinData at its limit, with room for its other fields. Messages after it are held to ROOM_LIMITS.maximumGameMessageSizeBytes. */
const MAXIMUM_SOCKET_MESSAGE_SIZE_BYTES = REQUEST_LIMITS.maximumPassSizeBytes + ROOM_LIMITS.maximumJoinDataSizeBytes + 4 * 1024;
/** A reserved room nobody comes to is dropped after this. */
const RESERVED_MS = 10 * 60 * 1000;
/** A room that took players from another (room.moveTo) waits this long for them, like its held seats. */
const SEAT_MS = 60 * 1000;
/** A room that empties keeps its saved state this long, like Zaisma's rooms, so players coming back find it as it was. A kept room (room.setKept) keeps it until it ends. */
const KEEP_EMPTY_MS = 24 * 3600 * 1000;
/** How often saved states of rooms that emptied over a day ago are deleted. */
const ROOM_STATE_SWEEP_MS = 3600 * 1000;
/** A player whose socket holds this much not yet sent is backed up: state sync skips them, and latest-only messages wait. */
const BACKED_UP_SIZE_BYTES = ROOM_TUNING.backedUpSizeBytes;
/** How long a stopping server waits for handlers still running before it saves its rooms. */
const CLOSE_HANDLER_WAIT_MS = 5000;
/** The longest an empty room waits for handlers still running before it goes without them, as long as a handler has on Zaisma: one that never finishes would hold its code for good. */
const EMPTY_HANDLER_WAIT_MS = 60_000;
/** How often rooms with something waiting for a backed-up player check whether they caught up. */
const CATCH_UP_MS = 50;

/**
 * Start a server. Options (all closed: an unknown one is a GameServerError unknown_option, one of the
 * wrong kind a bad_option, before anything listens): gameServer (a game server object) and gameSlug
 * (its Zaisma slug) are required. port (8080), origins (allowed page origins, by default
 * https://<gameSlug>.zaismausercontent.com; none allows any page), issuerUrl (who signs the passes; Zaisma's),
 * loadPassKeys (async (isRefreshing) => the pass keys; by default this game's, from <issuerUrl>/v1/pass-keys/<gameSlug>),
 * loadReceiptKeys (the same for room.verifyReceipt and server.verifyReceipt; by default from
 * <issuerUrl>/.well-known/receipt-jwks.json), loadProfile (async (playerId) => an account's public profile or null),
 * database (room.database and server.database; by default a local file, zaisma-database.sqlite, made the
 * first time the game uses it), secrets (room.secrets and server.secrets; by default this process's
 * environment variables), webhookSigningSecret (the whsec_ secret of the webhook whose events come to
 * /v1/webhooks; by default the ZAISMA_WEBHOOK_SIGNING_SECRET environment variable), roomStateFile (where
 * rooms save their states, so a restart brings matches back; by default zaisma-room-states.sqlite, null to keep none),
 * zaismaKey (an API key with purchase_access write for this game, which onPurchase, onRefund, grantAvatarItem and awardAchievement need; by default
 * the ZAISMA_KEY environment variable) and developerApiUrl (Zaisma's developer API; by default https://zaisma.com/api/dev).
 * webtransportPort (a UDP port), certificatePath and certificateKeyPath (the server's certificate and its key,
 * PEM files), all three or none, also serve the fast lane (WebTransport) beside the WebSocket.
 * identifyPlayer (async (playerToken, { origin }) => ({ id, name }) or null; none by default) says who a player from
 * outside Zaisma is by the playerToken their game sent (signInWithZaismaPlayers makes one for Sign in with Zaisma),
 * and outsideGuestsEnabled (false by default) lets players with no token (playerToken: null) in as guests (guestPlayer).
 * Both join with kind "outside_zaisma". dataFolder (by default zaisma-server, as uploads lay it out) is where
 * room.readDataFile and server.readDataFile read data files from.
 * Answers { close(), httpServer, fastLaneReady }: close() saves every room first and finishes once the server
 * has stopped; fastLaneReady settles once the fast lane listens (at once without one), or rejects saying why it can't.
 */
/**
 * Makes `import engine from "./x.wasm"` in a game server's folder (and the folders inside it) give a
 * WebAssembly.Module, as Zaisma's rooms do, for code that imports the game server itself: a game's tests, its own
 * runner, a bundler's dev server. The `zaisma-game-server` command calls it already. Call it once, before
 * the game server is imported.
 */
export function loadWasmModules(gameServerFolder) {
  if (typeof gameServerFolder !== "string" || !gameServerFolder) throw new TypeError("loadWasmModules takes the game server's folder, like \"zaisma-server\".");
  loadWasmAsModules(resolve(gameServerFolder));
}

export function startServer(options) {
  const nodeError = options?.[LOCAL_BENCH] ? null : newerNodeError();
  if (nodeError) throw nodeError;
  const { gameServer, gameSlug, port: portNumber, origins, issuerUrl, loadPassKeys = passKeysFrom(`${issuerUrl}/v1/pass-keys/${gameSlug}`), loadReceiptKeys = receiptKeysFrom(`${issuerUrl}/.well-known/receipt-jwks.json`), loadProfile = profilesFrom(issuerUrl), database = localDatabase("zaisma-database.sqlite"), secrets = secretsFromEnvironment(), webhookSigningSecret = process.env.ZAISMA_WEBHOOK_SIGNING_SECRET, roomStateFile = "zaisma-room-states.sqlite", zaismaKey = process.env.ZAISMA_KEY, developerApiUrl = "https://zaisma.com/api/dev", webtransportPort, certificatePath, certificateKeyPath, identifyPlayer, outsideGuestsEnabled, dataFolder } = checkedStartServerOptions(options, PASS_ISSUER_URL);
  const findDataFile = dataFilesFrom(dataFolder);
  const definition = defineGameServer(gameServer);
  // Exactly once needs Zaisma's record of what's handled: without a key, purchases would come twice, so it doesn't start.
  if ((definition.onPurchase || definition.onRefund) && !zaismaKey) {
    const hook = definition.onPurchase ? "onPurchase" : "onRefund";
    throw new GameServerError("bad_option", "zaismaKey", `${hook} needs zaismaKey, so each purchase is delivered once.`, "Give an API key with purchase_access write for this game as zaismaKey, or set ZAISMA_KEY.");
  }
  // The fast lane's certificate, read before anything listens, so a wrong path says so at once.
  const readPem = (path, field) => {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      throw new GameServerError("bad_option", field, `${field} ${path} couldn't be read (${error.code ?? error.message}).`, "Give the path of a PEM file this process can read, like the fullchain.pem and privkey.pem Let's Encrypt makes.");
    }
  };
  const fastLaneCertificate = webtransportPort === undefined ? null : { certificatePem: readPem(certificatePath, "certificatePath"), keyPem: readPem(certificateKeyPath, "certificateKeyPath") };
  const purchaseHandling = definition.onPurchase || definition.onRefund ? ownServerPurchaseHandling(gameSlug, zaismaKey, developerApiUrl) : undefined;
  const roomStates = roomStateFile === null ? null : localRoomStates(roomStateFile);
  // Schedules run while this server is up; one that's down when a run is due misses that run.
  // What onRequest, onSchedule and onWebhook get: the game's database, secrets, receipt checks and this server's rooms.
  // room.grantAvatarItem and server.grantAvatarItem: Zaisma keeps who owns what, so the grant goes through the developer API with the key.
  const grantAvatarItem = zaismaKey ? ownServerAvatarItemGrants(gameSlug, zaismaKey, developerApiUrl) : undefined;
  const awardAchievement = zaismaKey ? ownServerAchievementAwards(gameSlug, zaismaKey, developerApiUrl) : undefined;
  const server = newServer({ database, secrets, verifyReceipt: receiptClaims, grantAvatarItem, awardAchievement, findDataFile }, roomReachFrom(null));
  const schedules = startSchedules(definition, server, (run, failure) => console.error(`Game server error in onSchedule ("${run.name}", due ${run.scheduledAt}):`, failure));
  const rooms = new Map(); // code -> { core, sockets: Map<playerId, ws>, timer }
  const matchmaker = new MatchmakerCore({
    defaultMaximumPlayerCount: definition.maximumPlayerCount ?? ROOM_LIMITS.defaultMaximumPlayerCount,
    generateRoomCode: newRoomCode,
  });
  function syncMatchmaker(code, room, options = {}) {
    const core = room.core;
    core.listingChanged = false;
    const isRemoved = core.ended || (core.playingCount === 0 && core.heldSeatCount === 0 && !core.isKept);
    matchmaker.reportRoom({
      roomCode: code,
      playerCount: core.playingCount,
      roomHeldSeatCount: core.heldSeatCount,
      maximumPlayerCount: core.maximumPlayerCount,
      isOpen: core.isOpen,
      isListed: core.isListed,
      isKept: core.isKept,
      labels: { ...core.labels },
      country: null,
      continent: null,
      locationHint: null,
      versionId: null,
      createdAtMs: room.createdAtMs,
      isRemoved,
      ...(options.consumedSeatHoldIds?.length ? { consumedSeatHoldIds: options.consumedSeatHoldIds } : {}),
      ...(options.releasedSeatHoldIds?.length ? { releasedSeatHoldIds: options.releasedSeatHoldIds } : {}),
    });
  }
  // When the game last sent to every room, within the last minute (ROOM_MESSAGE_LIMITS.maximumEveryRoomSendsPerMin).
  let everyRoomSentAtMs = [];
  const httpServer = createServer((request, response) => answerHttp(request, response));
  const wss = new WebSocketServer({ server: httpServer, maxPayload: MAXIMUM_SOCKET_MESSAGE_SIZE_BYTES });
  httpServer.listen(portNumber);
  // The fast lane's players come in the same way as the WebSocket's (connected), on a socket with the same surface.
  const fastLaneReady = fastLaneCertificate ? startFastLane({ port: webtransportPort, ...fastLaneCertificate, helloMs: HELLO_MS, maximumFrameSizeBytes: MAXIMUM_SOCKET_MESSAGE_SIZE_BYTES, onConnection: connected }) : Promise.resolve(null);
  fastLaneReady.catch(() => {});

  /** room.verifyReceipt and server.verifyReceipt: a receipt for this game from Zaisma's receipt issuer, checked against its keys (fetched again once when its key is new). */
  async function receiptClaims(receipt) {
    const expect = { gameSlug, issuerUrl: `${issuerUrl}/receipts` };
    return verifyReceipt(receipt, await loadReceiptKeys(), expect).catch(async (error) => {
      if (error instanceof ReceiptError && error.code === "unknown_key") return verifyReceipt(receipt, await loadReceiptKeys(true), expect);
      throw error;
    });
  }

  /**
   * Who a pass is: checked against Zaisma's keys (fetched again once when its key is new), with an
   * account's name from its public profile, and the pass's claims, for blocks between players. Null
   * for an account deleted since; PassError for a bad pass. A hello gives hasPlaceFor: a pass that ran out
   * is still taken from a player the room has a place for, as in Zaisma's rooms (verifyPassAtRoom).
   */
  async function passPlayer(pass, hasPlaceFor = () => false) {
    const claims = await verifyPassAtRoom(pass, await loadPassKeys(), { gameSlug, issuerUrl }, hasPlaceFor).catch(async (error) => {
      // A new key may have been published since we cached them.
      if (error instanceof PassError && error.code === "unknown_key") return verifyPassAtRoom(pass, await loadPassKeys(true), { gameSlug, issuerUrl }, hasPlaceFor);
      throw error;
    });
    // An account's pass is proof only: its name comes from its public profile, and a deleted account's pass stops working.
    const name = claims.kind === "account" ? (await loadProfile(claims.sub))?.name : claims.name;
    // What the account owns here rides in its pass, as on Zaisma rooms (player.ownedItemNames).
    const owned = claims.owned_item_names?.length ? { ownedItemNames: claims.owned_item_names } : {};
    // A kind added after v1 plays as a guest here, as in Zaisma rooms.
    return name ? { player: { id: claims.sub, name, kind: claims.kind === "account" ? "account" : "guest", ...owned }, claims } : null;
  }

  /**
   * Who a hello or request is from: by a Zaisma pass, or, from a game played off Zaisma, by the playerToken it
   * sent, as identifyPlayer says, or as a guest when there's none and outsideGuestsEnabled. Answers { player, claims }
   * (claims null for a player from outside Zaisma, who has no pass), or { code } when they can't come in.
   */
  async function playerFrom({ pass, playerToken, origin, hasPlaceFor }) {
    if (typeof pass === "string") {
      try {
        return (await passPlayer(pass, hasPlaceFor)) ?? { code: "bad_pass" };
      } catch (error) {
        if (error instanceof PassError) return { code: "bad_pass" };
        // Zaisma couldn't be reached for the account's name: the player tries again, nothing crashes.
        console.error("Couldn't check a player's pass:", error);
        return { code: "busy" };
      }
    }
    const outside = (player) => ({ player: { ...player, kind: "outside_zaisma" }, claims: null });
    if (playerToken === null) return outsideGuestsEnabled ? outside(guestPlayer()) : { code: "bad_player_token", message: "This server takes players signed in, not guests: the game gives a playerToken." };
    if (!identifyPlayer) return { code: "bad_player_token", message: "This server takes players from Zaisma's pages only." };
    let identified;
    try {
      identified = await identifyPlayer(playerToken, { origin: origin ?? null });
    } catch (error) {
      console.error("Game server error in identifyPlayer:", error);
      return { code: "busy" };
    }
    if (identified === null) return { code: "bad_player_token" };
    const checked = checkedOutsidePlayer(identified);
    if ("mistake" in checked) {
      console.error(`Game server error in identifyPlayer: ${checked.mistake}`);
      return { code: "bad_player_token" };
    }
    return outside(checked.player);
  }

  // Requests from the game to onRequest, outside any room: POST /v1/requests/<game> with { pass, request }, or
  // { playerToken, request } from a game played off Zaisma, sent as text/plain JSON so browsers need no preflight. Answers { answer } or { error: { code, message } }.
  function answerHttp(request, response) {
    if (request.url === "/v1/webhooks") return answerWebhook(request, response);
    const origin = request.headers.origin;
    const isAllowed = !origins.length || origins.includes(origin);
    const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", ...(isAllowed && origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) };
    const reply = (httpStatus, body) => {
      response.writeHead(httpStatus, headers);
      response.end(JSON.stringify(body));
    };
    const fail = (code, message) => reply(REQUEST_ERROR_HTTP_STATUS[code], requestError(code, message));
    if (request.method === "OPTIONS") {
      response.writeHead(204, { ...headers, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" });
      return response.end();
    }
    const pathname = (request.url ?? "").split("?")[0] ?? "";
    if (request.method === "POST" && pathname === `/v1/quick-join/${gameSlug}`) {
      if (!isAllowed) return fail("bad_origin");
      if (typeof definition.setup !== "function") return reply(404, { error: { code: "game_unavailable", message: "This game server has no setup(), so it runs no rooms." } });
      let quickJoinText = "";
      let isQuickJoinTooBig = false;
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        if (isQuickJoinTooBig) return;
        quickJoinText += chunk;
        if (quickJoinText.length > 128 * 1024) isQuickJoinTooBig = true;
      });
      request.on("end", async () => {
        try {
          if (isQuickJoinTooBig) return fail("too_big");
          let parsed = {};
          if (quickJoinText.trim()) {
            try {
              const read = JSON.parse(quickJoinText);
              if (!read || typeof read !== "object" || Array.isArray(read)) return reply(400, { error: { code: "bad_request", message: "Expected a JSON object." } });
              parsed = read;
            } catch {
              return reply(400, { error: { code: "bad_request", message: "Expected valid JSON." } });
            }
          }
          if (parsed.region !== undefined && parsed.region !== null && !isMatchmakerRegion(parsed.region)) {
            return reply(400, { error: { code: "bad_region", message: "region is a continent code: AF, AN, AS, EU, NA, OC or SA." } });
          }
          let holderKey = null;
          let partyTagId = null;
          let partyMemberCount;
          if (typeof parsed.pass === "string" && parsed.pass) {
            try {
              const checked = await passPlayer(parsed.pass);
              if (checked?.claims && checked.claims.kind === "account") {
                holderKey = checked.claims.sub;
                const party = partyOfPass(checked.claims);
                const memberCount = partyMemberCountOfPass(checked.claims);
                if (party && memberCount >= 2) {
                  partyTagId = party.partyTagId;
                  partyMemberCount = memberCount;
                }
              }
            } catch {
              // Ignore expired or malformed pass here; hello checks it properly.
            }
          }
          for (const [roomCodeKey, roomEntry] of rooms) {
            void roomEntry.core.heldSeatCount;
            if (roomEntry.core.listingChanged) syncMatchmaker(roomCodeKey, roomEntry);
          }
          const outcome = matchmaker.match({
            region: parsed.region ? parsed.region : null,
            labels: cleanMatchmakerLabels(parsed.labels),
            isListed: parsed.isListed !== false,
            excludedRoomCodes: Array.isArray(parsed.excludedRoomCodes) ? parsed.excludedRoomCodes.filter((roomCodeItem) => typeof roomCodeItem === "string").slice(0, MATCHMAKER_LIMITS.maximumExcludedRoomCodeCount) : [],
            releaseSeatHoldId: typeof parsed.releaseSeatHoldId === "string" && parsed.releaseSeatHoldId ? parsed.releaseSeatHoldId : null,
            isExistingRoomOnly: parsed.isExistingRoomOnly === true,
            holderKey,
            partyTagId,
            ...(partyMemberCount !== undefined ? { partyMemberCount } : {}),
            addressKey: request.socket?.remoteAddress ?? null,
          });
          if (outcome.status === "slow_down") return reply(429, { error: { code: "slow_down", message: "Too many requests. Try again in a minute." } });
          if (outcome.status === "no_existing_room") return reply(200, { roomCode: null, isNewRoom: false, isOpeningRoom: false, seatHoldId: null, seatHoldDurationMs: null });
          return reply(200, { roomCode: outcome.roomCode, isNewRoom: outcome.isNewRoom, isOpeningRoom: outcome.isOpeningRoom, seatHoldId: outcome.seatHoldId, seatHoldDurationMs: outcome.seatHoldDurationMs });
        } catch (error) {
          console.error("Couldn't handle quick-join:", error);
          return fail("busy");
        }
      });
      return;
    }
    if (request.method !== "POST" || pathname !== `/v1/requests/${gameSlug}`) {
      response.writeHead(404, { "Content-Type": "text/plain" });
      return response.end("Not found");
    }
    if (!isAllowed) return fail("bad_origin");
    let text = "";
    let isTooBig = false;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (isTooBig) return;
      text += chunk;
      if (text.length > MAXIMUM_REQUEST_BODY_SIZE_BYTES) isTooBig = true;
    });
    request.on("end", async () => {
      try {
        if (isTooBig) return fail("too_big");
        const body = readRequestBody(text, true);
        if ("code" in body) return fail(body.code);
        const checked = await playerFrom({ ...body, origin });
        if (checked.code) return fail(checked.code, checked.message);
        const outcome = await answerRequest(definition, checked.player, body.request, server);
        if ("answer" in outcome) return reply(200, { answer: outcome.answer });
        if (outcome.code === "game_server_error") console.error("Game server error in onRequest:", outcome.failure);
        fail(outcome.code);
      } catch (error) {
        console.error("Couldn't answer a request:", error);
        fail("busy");
      }
    });
  }

  // Events from a Zaisma webhook whose endpoint_url is this server's /v1/webhooks: signed the Standard
  // Webhooks way, checked with its signing secret, then handed to onWebhook. An event about another game
  // (one webhook can take several) is skipped with 204, before anything else, so it never erases this
  // game's rows. An account_deleted event about this game first erases the player from the local
  // database when its account_deletion says deleted_account_erase_enabled, the same switch Zaisma follows
  // for its own databases. Answers 204 when that and onWebhook finished, so Zaisma counts it delivered;
  // anything else is tried again later.
  function answerWebhook(request, response) {
    const reply = (httpStatus, message, isClosing = false) => {
      response.writeHead(httpStatus, { "Content-Type": "text/plain", "Cache-Control": "no-store", ...(isClosing ? { Connection: "close" } : {}) });
      response.end(message);
    };
    if (request.method !== "POST") return reply(405, "Webhooks are POSTed.");
    if (!webhookSigningSecret) return reply(503, "Set ZAISMA_WEBHOOK_SIGNING_SECRET to the webhook's signing_secret to take its events.");
    const header = (name) => (typeof request.headers[name] === "string" ? request.headers[name] : null);
    const headers = { webhookId: header("webhook-id"), webhookTimestamp: header("webhook-timestamp"), webhookSignature: header("webhook-signature") };
    // A POST with no headers, or an old timestamp, is turned away before its body is read. Its connection
    // closes, and says so, so the sender doesn't send its next request down a connection that's gone.
    const refuse = (httpStatus, error) => {
      response.once("finish", () => request.destroy());
      reply(httpStatus, `${error.message} ${error.fix}`, true);
    };
    const chunks = [];
    let sizeBytes = 0;
    let isAnswered = false;
    verifyWebhook(webhookSigningSecret, headers, "").then((early) => {
      if ("error" in early && early.error.code !== "bad_signature" && !isAnswered && !response.headersSent) {
        isAnswered = true;
        return refuse(401, early.error);
      }
    });
    request.on("data", (chunk) => {
      if (isAnswered) return;
      sizeBytes += chunk.length;
      if (sizeBytes <= WEBHOOK_LIMITS.maximumEventSizeBytes) return void chunks.push(chunk);
      isAnswered = true;
      refuse(413, { message: `The event is over ${WEBHOOK_LIMITS.maximumEventSizeBytes} bytes, more than any event Zaisma sends.`, fix: "Only take POSTs Zaisma's webhooks send." });
    });
    request.on("end", async () => {
      try {
        if (isAnswered) return;
        const text = Buffer.concat(chunks).toString("utf8");
        const checked = await verifyWebhook(webhookSigningSecret, headers, text);
        if (isAnswered) return;
        if ("error" in checked) return reply(401, `${checked.error.message} ${checked.error.fix}`);
        const event = checked.event;
        if (event.game && event.game.slug !== gameSlug) return reply(204, "");
        const isAccountDeleted = event.kind === "account_deleted";
        const deletion = event.account_deletion;
        if (isAccountDeleted && event.game?.slug === gameSlug && deletion?.deleted_account_erase_enabled === true) {
          try {
            await database.erasePlayer(deletion.player_id);
          } catch (error) {
            console.error(`Couldn't erase ${deletion.player_id} from the game database (${event.id}):`, error);
            return reply(500, "Erasing the player failed; Zaisma tries the event again later.");
          }
        }
        if (typeof definition.onWebhook !== "function") return isAccountDeleted ? reply(204, "") : reply(404, "This game server has no onWebhook.");
        const outcome = await runWebhook(definition, event, server);
        if ("error" in outcome) {
          console.error(`Game server error in onWebhook (${checked.event.kind}, ${checked.event.id}):`, outcome.error.message);
          return reply(500, "onWebhook failed; Zaisma tries the event again later.");
        }
        reply(204, "");
      } catch (error) {
        console.error("Couldn't take a webhook:", error);
        reply(500, "Couldn't take the event.");
      }
    });
  }

  // start: how a reserved room begins (room.reserve). It's made before its players hear the code,
  // closed to everyone but them. A room with a saved state (a restart) comes back with it instead.
  function roomFor(code, start) {
    let room = rooms.get(code);
    if (room) return room;
    const saved = start ? null : readSaved(code);
    const toldRestore = saved ? (roomStates?.takeToldRestore(code) ?? null) : null;
    const sockets = new Map();
    const lanes = new Map();
    const laneTokens = new Map();
    const laneSeqs = new Map();
    const closeLane = (id, keepSeq = false) => {
      if (!keepSeq) laneSeqs.delete(id);
      const lane = lanes.get(id);
      lanes.delete(id);
      if (lane) {
        try { lane.close(1000, "Closed"); } catch { /* already closed */ }
      }
    };
    const sendTextOut = (id, text, delivery) => {
      const ws = sockets.get(id);
      if (!ws) return false;
      if (delivery === "latest_only" && text.startsWith('{"type":"message",') && text.endsWith("}")) {
        const lane = lanes.get(id);
        if (lane) {
          let seqs = laneSeqs.get(id);
          if (!seqs) laneSeqs.set(id, (seqs = { message: 0, bytes: 0 }));
          const tagged = `${text.slice(0, -1)},"l":${++seqs.message}}`;
          ws.send(tagged, { delivery });
          try { lane.send(tagged); } catch { /* second lane closed */ }
          return false;
        }
      }
      return ws.send(text, { delivery }) === true;
    };
    const sendBytesOut = (id, frame, delivery) => {
      const ws = sockets.get(id);
      if (!ws) return false;
      if (delivery === "latest_only") {
        const lane = lanes.get(id);
        if (lane) {
          let seqs = laneSeqs.get(id);
          if (!seqs) laneSeqs.set(id, (seqs = { message: 0, bytes: 0 }));
          const seq = ++seqs.bytes;
          const tagged = new Uint8Array(9 + frame.length);
          tagged[0] = 0xff;
          tagged[1] = 0x5a;
          tagged[2] = 0x4c;
          tagged[3] = 0x02;
          tagged[4] = 1;
          tagged[5] = (seq >>> 24) & 255;
          tagged[6] = (seq >>> 16) & 255;
          tagged[7] = (seq >>> 8) & 255;
          tagged[8] = seq & 255;
          tagged.set(frame, 9);
          ws.send(tagged, { binary: true, delivery });
          try { lane.send(tagged, { binary: true }); } catch { /* second lane closed */ }
          return false;
        }
      }
      if (laneTokens.has(id) && frame.length >= 4 && frame[0] === 0xff && frame[1] === 0x5a && frame[2] === 0x4c && frame[3] === 0x02) {
        const escaped = new Uint8Array(5 + frame.length);
        escaped[0] = 0xff;
        escaped[1] = 0x5a;
        escaped[2] = 0x4c;
        escaped[3] = 0x02;
        escaped[4] = 0;
        escaped.set(frame, 5);
        return ws.send(escaped, { binary: true, delivery }) === true;
      }
      return ws.send(frame, { binary: true, delivery }) === true;
    };
    /** Tells a player's game to go to another room. One whose connection is gone right now hears it from the room when they're back. */
    const tellMove = (id, next) => {
      const ws = sockets.get(id);
      if (ws) ws.send(JSON.stringify({ type: "move", roomCode: next }));
      else core.moveMissed(id, next);
    };
    const core = new RoomCore(
      definition,
      {
        roomCode: code,
        database,
        secrets,
        findDataFile,
        verifyReceipt: receiptClaims,
        grantAvatarItem,
        awardAchievement,
        purchaseHandling,
        roomReach: roomReachFrom(code),
        // As after a message: a turn-based room is saved, and one everyone left while its tasks ran goes.
        taskFinished: () => {
          if (isStopping) return;
          keep(code, room);
          void core.settled().then(() => closeIfEmpty(code, room));
        },
        // Only the local bench plays version updates (POST /bench/api/version-updates); on your own server these do nothing, as on Zaisma's docs.
        applyVersionUpdate: () => benchVersions.switchRoom(code),
        noteWalkAway: (player, reason) =>
          console.log(reason === "idle" ? `Room ${code}: ${player.name} didn't answer "Still there?" in time, so they're away (idle). Join with idleTimeoutSec or idleCheckEnabled: false for players who don't press keys.` : `Room ${code}: ${player.name}'s game was hidden too long, so they're away (hidden).`),
        applyAvailableVersion: (versionAvailable) => benchVersions.switchRoom(code, versionAvailable),
        // delivery reaches a fast-lane socket, which sends latest-only ones as datagrams; ws sends tagged copies on the second lane when open.
        // A fast-lane socket answers true for one it sent as a datagram, which the room then doesn't count on the player's stay.
        send: sendTextOut,
        sendBytes: sendBytesOut,
        isBackedUp: (id) => (sockets.get(id)?.bufferedAmount ?? 0) >= BACKED_UP_SIZE_BYTES,
        close: (id, code, reason) => {
          closeLane(id);
          laneTokens.delete(id);
          const ws = sockets.get(id);
          ws?.close(code, reason);
          // A connection too far behind: its close frame would wait behind the backlog it can't read, so free it now (the game sees 1006 and reconnects).
          if (code === NO_ANSWER_CLOSE_CODE) ws?.terminate();
        },
        reserve: (next, how) => {
          // It waits for its players, then goes like any room once it's empty. It knows where it came from (awayMode "lobby").
          wait(next, roomFor(next, { ...how, lobbyRoomCode: code }), RESERVED_MS);
          for (const id of how.playerIds) tellMove(id, next);
        },
        // Another room here takes the players it wants; they're told to go, and this room hears who went.
        moveTo: (next, ask) => {
          const target = rooms.get(next);
          const answer = target && next !== code
            ? target.core.expect({ ...ask, fromRoomCode: code })
            : Promise.resolve({ movedPlayerIds: [], refusals: ask.players.map((player) => ({ playerId: player.id, code: "room_not_running", message: ERROR_TEXT.room_not_running })) });
          answer
            .then((moveAnswer) => {
              if (target && moveAnswer.movedPlayerIds.length) {
                wait(next, target, SEAT_MS);
                syncMatchmaker(next, target);
              }
              for (const id of moveAnswer.movedPlayerIds) tellMove(id, next);
              core.moved(next, moveAnswer, ask.players);
            })
            .catch((error) => console.error("Couldn't move players:", error));
        },
      },
      // As in Zaisma's rooms: a room that ticks, or a turn-based one that had players in its match, comes back with its state and
      // onRestored, its match's players away until they reconnect; a turn-based room nobody was in comes back with its state and its room settings alone.
      saved ? { state: saved.state, room: saved.savedRoom, ...(definition.ticksPerSec || saved.matchPlayers?.length || toldRestore || benchVersions.switchedFrom.has(code) ? { restoreInfo: restoreInfoOf(saved.savedAtMs, Date.now(), benchVersions.switchedFrom.get(code) ?? null, saved.isSavedEmpty, toldRestore, benchVersions.takeSwitchedFrom(code) ? "version_switch" : "rooms_restarted"), lostPlayers: saved.matchPlayers } : {}) } : { start },
    );
    if (saved) core.savedAtMs = saved.savedAtMs;
    // passes: each player's checked pass, newest, for the blocks and friendships between them (passesHaveBlockBetween, passesAreFriends);
    // passTexts: the same passes as the players sent them, for Zaisma's chat filter (checkChat).
    // savedStateKey: what the room last saved (its state and its match's players), so an unchanged one isn't written again.
    // seatedAtMs: when each player came into this room on their own, for the game's one-room rule (the oldest seat closes first).
    // joinedAtMs: when each player and spectator joined, for server.getRoom; createdAtMs: when the room started here, for listRooms.
    room = { core, sockets, lanes, laneTokens, laneSeqs, closeLane, joinedAtMs: new Map(), createdAtMs: Date.now(), passes: new Map(), passTexts: new Map(), seatedAtMs: new Map(), timer: null, probeTimer: null, waiting: false, savedStateKey: saved ? stateKeyOf(saved.stateJson, saved.matchPlayers, saved.savedRoom) : null, hasReportedStateSize: false };
    rooms.set(code, room);
    return room;
  }

  /**
   * Room messages and the game server's room calls among this server's own rooms (room.sendToRoom, sendToEveryRoom and
   * listRooms from the room fromRoomCode; server's, with getRoom, kickFromRoom and endRoom, from null), as Zaisma's rooms
   * do among theirs. A message sent to a kept room asleep in the saved states by its code wakes it.
   */
  function roomReachFrom(fromRoomCode, senderKind = fromRoomCode === null ? "server" : "room") {
    const caller = fromRoomCode === null ? "server" : "room";
    return {
      sendToRoom: async (code, message) => {
        const room = runningRoom(code, true);
        return { isDelivered: room ? deliverRoomMessage(code, room, { message, senderKind, fromRoomCode, sentAt: new Date().toISOString() }) : false };
      },
      sendToEveryRoom: async (message, labels) => {
        const nowMs = Date.now();
        everyRoomSentAtMs = everyRoomSentAtMs.filter((sentAtMs) => nowMs - sentAtMs < 60_000);
        if (everyRoomSentAtMs.length >= ROOM_MESSAGE_LIMITS.maximumEveryRoomSendsPerMin) throw new GameServerError("room_call_limit", `${caller}.sendToEveryRoom`, `A game can send to every room up to ${ROOM_MESSAGE_LIMITS.maximumEveryRoomSendsPerMin} times a minute.`, "Put what you send in one message, or wait a minute.");
        everyRoomSentAtMs.push(nowMs);
        const roomMessage = { message, senderKind, fromRoomCode, sentAt: new Date(nowMs).toISOString() };
        let roomCount = 0;
        for (const [code, room] of [...rooms]) {
          if (code !== fromRoomCode && !room.core.ended && room.sockets.size > 0 && hasLabels(room.core.labels, labels) && deliverRoomMessage(code, room, roomMessage)) roomCount++;
        }
        return { roomCount };
      },
      listRooms: async (labels) => ({
        rooms: [...rooms]
          .filter(([, room]) => !room.core.ended && hasLabels(room.core.labels, labels))
          .map(([code, room]) => liveRoomOf(code, room))
          .sort((first, second) => second.createdAt.localeCompare(first.createdAt))
          .slice(0, ROOM_MESSAGE_LIMITS.maximumListedRoomCount),
      }),
      getRoom: async (code) => {
        const room = runningRoom(code, false);
        return room ? { room: liveRoomOf(code, room), players: room.core.roomPlayers((id) => room.joinedAtMs.get(id) ?? room.createdAtMs) } : null;
      },
      kickFromRoom: async (code, playerId, message, isKeptOut) => {
        const room = runningRoom(code, false);
        if (!room || !(room.core.players.has(playerId) || room.core.spectators.has(playerId))) return { isDone: false };
        room.core.kick(playerId, { message, keepOut: isKeptOut });
        pace(code, room);
        return { isDone: true };
      },
      endRoom: async (code, message) => {
        const room = runningRoom(code, false);
        if (!room) return { isDone: false };
        room.core.end(message ?? "The match is over.", "game");
        closeIfEmpty(code, room);
        return { isDone: true };
      },
      restoreKeptRoom: async (code, restoreToAtMs) => (roomStates ? startOverRestored(code, () => roomStates.restoreKeptRoom(code, restoreToAtMs)) : { refusal: "no_history" }),
      undoKeptRoomRestore: async (code, keptRoomRestoreId) => (roomStates ? startOverRestored(code, () => roomStates.undoKeptRoomRestore(code, keptRoomRestoreId)) : { refusal: "no_history" }),
      listKeptRoomRestores: async (code) => roomStates?.keptRoomRestores(code) ?? null,
    };
  }

  /**
   * A kept room back at an earlier state: what it holds now is saved first, so the undo brings all of it back, then its row changes and the running
   * room goes. Its players' connections drop, their games reconnect, and the room comes back from its row, with onRestored, as after a restart.
   */
  function startOverRestored(code, restore) {
    const room = rooms.get(code);
    if (room && !room.core.ended) {
      room.savedStateKey = null;
      saveRoom(code, room);
    }
    const answer = restore();
    if (answer.keptRoomRestore && room) {
      stopTimers(room);
      rooms.delete(code);
      for (const ws of room.lanes.values()) ws.terminate();
      for (const ws of room.sockets.values()) ws.terminate();
    }
    return answer;
  }

  /** A room here by its code that hasn't ended, or, when isWaking, a kept one asleep in the saved states, woken. */
  function runningRoom(code, isWaking) {
    const running = rooms.get(code);
    if (running) return running.core.ended ? null : running;
    if (!isWaking || readSaved(code)?.savedRoom?.isKept !== true) return null;
    return roomFor(code);
  }

  /** Hand a room a room message; a room woken for it with nobody in it goes back to sleep once its game server is done. */
  function deliverRoomMessage(code, room, roomMessage) {
    const isTaken = room.core.receiveRoomMessage(roomMessage);
    pace(code, room);
    void room.core.settled().then(() => closeIfEmpty(code, room));
    return isTaken;
  }

  function liveRoomOf(code, room) {
    const core = room.core;
    return { roomCode: code, name: core.name, labels: { ...core.labels }, playerCount: core.players.size, maximumPlayerCount: definition.maximumPlayerCount ?? ROOM_LIMITS.defaultMaximumPlayerCount, spectatorCount: core.spectators.size, isListed: core.isListed, isOpen: core.isOpen, isKept: core.isKept, versionId: null, continent: null, createdAt: new Date(room.createdAtMs).toISOString() };
  }

  /** A room's saved state from the file, or null if it has none (or it can't be read). */
  function readSaved(code) {
    try {
      const saved = roomStates?.read(code);
      return saved ? { ...saved, state: JSON.parse(saved.stateJson) } : null;
    } catch (error) {
      console.error(`Couldn't read room ${code}'s saved state:`, error);
      return null;
    }
  }

  /**
   * Save a room's state, the players in its match and the room, when any of them changed (its game server closed
   * it or gave it a name, say). Ended rooms have nothing to come back to. isSavedEmpty: saved as the room emptied.
   */
  function saveRoom(code, room, isSavedEmpty = false) {
    if (!roomStates || room.core.ended) return;
    const nowMs = Date.now();
    room.core.savedAtMs = nowMs;
    let stateJson;
    try {
      stateJson = JSON.stringify(room.core.state);
    } catch (error) {
      return console.error(`Couldn't save room ${code}'s state:`, error);
    }
    const matchPlayers = [...room.core.players.values()];
    if (stateJson === undefined) return;
    const savedRoom = room.core.saved;
    const stateKey = stateKeyOf(stateJson, matchPlayers, savedRoom);
    if (stateKey === room.savedStateKey) {
      if (isSavedEmpty) roomStates.markEmpty(code, savedRoom, matchPlayers);
      return;
    }
    if (Buffer.byteLength(stateJson) > ROOM_LIMITS.maximumSavedStateSizeBytes) {
      if (!room.hasReportedStateSize) console.warn(`Room ${code}'s state is over 32 MB, so it isn't saved and a restart starts it fresh.`);
      room.hasReportedStateSize = true;
      return;
    }
    try {
      roomStates.write(code, { stateJson, matchPlayers, savedRoom, savedAtMs: nowMs, isSavedEmpty });
      room.savedStateKey = stateKey;
      room.stateSaveIntervalMs = stateSaveIntervalMsOf(definition.stateSaveIntervalSec, { saveDurationMs: Date.now() - nowMs });
    } catch (error) {
      console.error(`Couldn't save room ${code}'s state:`, error);
    }
  }

  /** A turn-based room saves after each change, once its game server has finished with it. */
  function keep(code, room) {
    if (definition.ticksPerSec || !roomStates) return;
    void room.core.settled().then(() => {
      if (!room.core.dirty) return;
      room.core.dirty = false;
      saveRoom(code, room);
    });
  }

  // Once the server is stopping, its rooms are saved and stay as they are: nothing ticks or saves after that.
  let isStopping = false;

  /** A real-time room ticks while someone's playing, saving its state every stateSaveIntervalSec, and stops while everyone's walked away. */
  function pace(code, room) {
    if (room.core.listingChanged) syncMatchmaker(code, room);
    void room.core.settled().then(() => {
      if (rooms.get(code) === room && room.core.listingChanged) syncMatchmaker(code, room);
    });
    if (isStopping) return;
    if (!definition.ticksPerSec) return keep(code, room);
    if (room.core.playingCount > 0 && !room.core.ended) {
      if (room.timer) return;
      let lastTickAtMs = Date.now();
      room.core.savedAtMs ??= lastTickAtMs;
      // A tick slower than the probe interval can't probe on time (the player's game reconnects after 8 seconds of silence): check twice an interval on a timer of its own, so a probe is never a whole interval late.
      if (1000 / definition.ticksPerSec > ROOM_TUNING.probeIntervalSec * 1000) room.probeTimer = setInterval(() => room.core.probeDue(), (ROOM_TUNING.probeIntervalSec * 1000) / 2);
      room.timer = setInterval(() => {
        const nowMs = Date.now();
        room.core.tick((nowMs - lastTickAtMs) / 1000);
        lastTickAtMs = nowMs;
        if (nowMs - room.core.savedAtMs >= (room.stateSaveIntervalMs ?? stateSaveIntervalMsOf(definition.stateSaveIntervalSec))) saveRoom(code, room);
      }, 1000 / definition.ticksPerSec);
    } else if (room.timer) {
      stopTimers(room);
      saveRoom(code, room);
    }
  }

  function stopTimers(room) {
    if (room.timer) clearInterval(room.timer);
    if (room.probeTimer) clearInterval(room.probeTimer);
    room.timer = null;
    room.probeTimer = null;
  }

  /**
   * A player came into a room on their own: their seats in the game's other rooms here past maximumRoomCountPerPlayer, the oldest
   * first, are given up as in Zaisma's rooms. They hear "Joined from somewhere else", and the game's onLeave runs with reason "left".
   */
  function takeSeat(playerId, code, room) {
    room.seatedAtMs.set(playerId, Date.now());
    const others = [...rooms]
      .filter(([otherCode, other]) => otherCode !== code && !other.core.ended && other.core.players.has(playerId))
      .sort(([, first], [, second]) => (first.seatedAtMs.get(playerId) ?? 0) - (second.seatedAtMs.get(playerId) ?? 0));
    for (const [otherCode, other] of others.slice(0, Math.max(0, others.length - (room.core.maximumRoomCountPerPlayer - 1)))) {
      const ws = other.sockets.get(playerId);
      other.closeLane(playerId);
      other.laneTokens.delete(playerId);
      other.sockets.delete(playerId);
      other.seatedAtMs.delete(playerId);
      other.core.leave(playerId, "left");
      ws?.close(REMOVED_CLOSE_CODE, "Joined from somewhere else");
      dismissSpectatorsIfAlone(other);
      pace(otherCode, other);
      closeIfEmpty(otherCode, other);
    }
  }

  /**
   * A player's chat message (room.chat): the room checks it and asks the game server's onChat (startChat),
   * Zaisma's filter looks (checkChat, with the passes of those who may read it), and it goes to them
   * (deliverChat) or the sender hears why not (stopChat). More readers than one check takes go in checks of
   * CHAT_CHECK_LIMITS.maximumReceiverCount, each a full one (the last overlaps the one before), so each sees
   * witnesses as the whole room has them, and every one must allow it. Zaisma may have let it through only for
   * the witnesses it counted, so it goes to every reader or, when one can't read it by then, is stopped.
   */
  async function chatIn(room, playerId, chat) {
    const started = await room.core.startChat(playerId, chat);
    if (!started) return;
    let check = { isAllowed: true, reason: null, message: null, hasSwearing: false, hasSlur: false };
    if (started.receiverPlayerIds.length) {
      // A player from outside Zaisma goes as null: Zaisma stops their chat with under-18 accounts, and doesn't hear chat among them alone.
      const passOf = (id) => (room.core.players.get(id)?.kind === "outside_zaisma" ? null : (room.passTexts.get(id) ?? ""));
      const receiverPasses = started.receiverPlayerIds.map(passOf);
      const batchReceiverCount = CHAT_CHECK_LIMITS.maximumReceiverCount;
      for (let endIndex = Math.min(batchReceiverCount, receiverPasses.length); ; endIndex = Math.min(endIndex + batchReceiverCount, receiverPasses.length)) {
        const batch = receiverPasses.slice(Math.max(0, endIndex - batchReceiverCount), endIndex);
        const batchCheck = await checkChat({ text: started.text, senderPass: passOf(playerId), receiverPasses: batch, isAdultFilterEnabled: definition.adultChatFilterEnabled === true });
        check = { ...batchCheck, hasSwearing: check.hasSwearing || batchCheck.hasSwearing, hasSlur: check.hasSlur || batchCheck.hasSlur };
        if (!batchCheck.isAllowed || endIndex === receiverPasses.length) break;
      }
    }
    if (!check.isAllowed) return room.core.stopChat(playerId, chat.chatNumber, check.reason ?? "unchecked", check.message ?? "");
    // Guests read what senders chose Everyone for, and are never witnesses: one who left meanwhile doesn't stop it.
    const guestReaderPlayerIds = started.receiverPlayerIds.filter((id) => room.core.players.get(id)?.kind === "guest");
    const isDelivered = room.core.deliverChat(playerId, chat.chatNumber, started.receiverPlayerIds, { text: started.text, hasSwearing: check.hasSwearing, hasSlur: check.hasSlur }, { isEveryReaderNeeded: true, guestReaderPlayerIds });
    if (!isDelivered) room.core.stopChat(playerId, chat.chatNumber, "not_allowed_to_chat", "Chat isn't open for this message.");
  }

  /** Keep a room for players on their way, even if it empties meanwhile. */
  function wait(code, room, durationMs) {
    room.waiting = true;
    clearTimeout(room.waitTimer);
    room.waitTimer = setTimeout(() => {
      room.waiting = false;
      closeIfEmpty(code, room);
    }, durationMs);
    room.waitTimer.unref?.();
  }

  // A room with only spectators left has no match to watch: they're told it ended and go, so it empties.
  function dismissSpectatorsIfAlone(room) {
    if ([...room.sockets.keys()].some((id) => !room.core.spectators.has(id))) return;
    const text = JSON.stringify({ type: "ended", message: "The match ended.", endReason: "no_players" });
    for (const [id, ws] of [...room.sockets]) {
      room.sockets.delete(id);
      room.core.leave(id);
      ws.send(text);
      ws.close(ENDED_CLOSE_CODE, "Match ended");
    }
  }

  // A room with nobody connected stays while players whose connection dropped have time to come back, and while it holds seats.
  // One that empties keeps its saved state for a day (a kept one until it ends); one that ended keeps none.
  function closeIfEmpty(code, room, hasWaitedOut = false) {
    // One whose tasks still run goes once they're done (taskFinished), so what they answer is in its last save.
    if (!room.core.ended && room.core.hasTasks) return;
    if (isStopping || rooms.get(code) !== room || room.waiting || (!room.core.ended && (room.sockets.size > 0 || room.core.heldSeatCount > 0 || room.core.nextReconnectDeadlineMs() !== null))) return;
    // Its game server is still busy (an onLeave waiting on its database, say): it goes once that's done, so its last save has it.
    if (!room.core.ended && !room.core.isSettled && !hasWaitedOut) {
      // One wait at a time, however often the room is looked at meanwhile.
      if (room.isWaitingToClose) return;
      room.isWaitingToClose = true;
      let waitTimer;
      const waitedOut = new Promise((resolve) => {
        waitTimer = setTimeout(resolve, EMPTY_HANDLER_WAIT_MS, true);
        waitTimer.unref?.();
      });
      return void Promise.race([room.core.settled().then(() => false), waitedOut]).then((isWaitedOut) => {
        clearTimeout(waitTimer);
        room.isWaitingToClose = false;
        closeIfEmpty(code, room, isWaitedOut);
      });
    }
    stopTimers(room);
    rooms.delete(code);
    syncMatchmaker(code, room);
    if (room.core.ended) forgetSaved(code);
    else saveRoom(code, room, true);
  }

  /** A room that ended has nothing to come back to: its saved state goes. */
  function forgetSaved(code) {
    try {
      roomStates?.remove(code);
    } catch (error) {
      console.error(`Couldn't update room ${code}'s saved state:`, error);
    }
  }

  /**
   * Version updates as Zaisma plays them, for the local bench only: the bench's version number goes up, rooms hear it ("now": a notice,
   * onVersionUpdate, the switch; "at_once": the same with no wait; "next_match": onVersionAvailable), and a room that switches saves, tells its players, closes their
   * connections as Zaisma does (4004) and comes back from its save through onRestored with savedVersionId, on the same files.
   */
  const benchIdleOffPlayerIds = new Set();
  const benchVersions = {
    /** Rooms that switched, by code, with the version that saved them, for their onRestored. */
    switchedFrom: new Map(),
    versionNumber: 1,
    versionIdOf: (versionNumber) => `bench_version_${versionNumber}`,
    isOn: false,
    takeSwitchedFrom(code) {
      const versionId = this.switchedFrom.get(code) ?? null;
      this.switchedFrom.delete(code);
      return versionId;
    },
    publish(matchUpdateMode, isReloading) {
      this.isOn = true;
      const savedVersionId = this.versionIdOf(this.versionNumber);
      this.versionNumber++;
      const versionId = this.versionIdOf(this.versionNumber);
      let roomCount = 0;
      for (const [code, room] of rooms) {
        if (room.core.ended) continue;
        roomCount++;
        room.benchVersionId ??= savedVersionId;
        if (matchUpdateMode === "next_match") {
          room.core.tellVersionAvailable({ versionId, isReloading });
          continue;
        }
        const isHeld = typeof definition.onVersionUpdate === "function";
        if (matchUpdateMode === "at_once") {
          room.core.startVersionUpdate({ versionId, appliesAt: new Date().toISOString(), isReloading }, isHeld);
          void Promise.resolve(room.core.settled()).then(() => this.switchRoom(code));
          continue;
        }
        const appliesAtMs = Date.now() + (isHeld ? ROOM_LIMITS.maximumVersionUpdateDelaySec : ROOM_LIMITS.defaultVersionUpdateDelaySec) * 1000;
        room.core.startVersionUpdate({ versionId, appliesAt: new Date(appliesAtMs).toISOString(), isReloading }, isHeld);
        clearTimeout(room.versionUpdateTimer);
        room.versionUpdateTimer = setTimeout(() => this.switchRoom(code), appliesAtMs - Date.now());
        room.versionUpdateTimer.unref?.();
      }
      return { versionId, roomCount };
    },
    switchRoom(code, versionAvailable) {
      const room = rooms.get(code);
      if (!this.isOn || !room || room.core.ended || !roomStates) return;
      clearTimeout(room.versionUpdateTimer);
      if (versionAvailable && !room.core.versionUpdate) room.core.startVersionUpdate({ ...versionAvailable, appliesAt: new Date().toISOString() }, false);
      if (!room.core.versionUpdate) return;
      room.core.tellVersionUpdateNow();
      saveRoom(code, room);
      this.switchedFrom.set(code, room.benchVersionId ?? this.versionIdOf(1));
      stopTimers(room);
      rooms.delete(code);
      for (const ws of room.lanes.values()) ws.close(1000, "Updating");
      for (const ws of room.sockets.values()) ws.close(VERSION_UPDATE_CLOSE_CODE, "Updating");
      console.log(`Room ${code} switched to ${room.core.versionUpdate.versionId}: its players reconnect${room.core.versionUpdate.isReloading ? ", their games reloading," : ""} and it carries on from its save through onRestored.`);
    },
  };

  // Check on every room's players: connections that stopped answering, idle and hidden players, held seats that ran out.
  let roomStatesSweptAtMs = 0;
  // How playing in rooms went, counted as Zaisma's own rooms count it (room-reliability.ts): joins, failed joins, drops and
  // comebacks. A line in the log once a minute when something happened; the local bench's API reads the totals.
  const reliability = noReliabilityCounts();
  const reliabilityTotals = noReliabilityTotals();
  let loggedReliabilityTotals = noReliabilityTotals();
  let reliabilityLoggedAtMs = Date.now();
  const reliabilityNow = () => {
    settleDrops(reliability, Date.now());
    if (hasReliabilityRows(reliability)) addReliabilityRows(reliabilityTotals, takeReliabilityRows(reliability));
    return { ...reliabilityTotals, reliabilityPct: reliabilityPctOf(reliabilityTotals) };
  };
  const sweeper = setInterval(() => {
    const nowMs = Date.now();
    if (nowMs - reliabilityLoggedAtMs >= RELIABILITY_LOG_INTERVAL_MS) {
      reliabilityLoggedAtMs = nowMs;
      reliabilityNow();
      const line = reliabilityLogLine(reliabilityTotals, loggedReliabilityTotals);
      if (line) console.log(line);
      loggedReliabilityTotals = { ...reliabilityTotals };
    }
    for (const [code, room] of rooms) {
      for (const ws of room.sockets.values()) if (nowMs - ws.zaismaSeenAtMs > DEAD_MS) ws.terminate();
      room.core.sweep();
      if (room.core.listingChanged) syncMatchmaker(code, room);
      pace(code, room);
      closeIfEmpty(code, room);
    }
    if (roomStates && nowMs - roomStatesSweptAtMs >= ROOM_STATE_SWEEP_MS) {
      roomStatesSweptAtMs = nowMs;
      try {
        roomStates.removeOlder(nowMs - KEEP_EMPTY_MS, rooms.keys());
      } catch (error) {
        console.error("Couldn't delete old room states:", error);
      }
    }
  }, SWEEP_MS);
  sweeper.unref?.();

  // Players who were backed up get what waited for them once their socket drains (ws has no event for it).
  const catcher = setInterval(() => {
    for (const room of rooms.values()) if (room.core.isCatchingUp) room.core.catchUp();
  }, CATCH_UP_MS);
  catcher.unref?.();

  wss.on("connection", (ws, request) => connected(ws, request.url ?? "", request.headers.origin));

  /** A player's connection to /v1/rooms/<game>/<code>: a ws WebSocket, or a fast-lane socket with the same surface. */
  function connected(ws, url, origin) {
    const pathname = url.split("?")[0] ?? "";
    const address = /^\/v1\/rooms\/([a-z0-9-]{1,40})\/([A-Z0-9]{6})$/.exec(pathname);
    // What the player's side said of this join (the hello's joinReport): the way in, how long it took and how many tries.
    let joinReport = readJoinReport(null);
    const refuse = (code, message) => {
      // A page on another site can open sockets at will, so its refusals never count against the game.
      if (code !== "bad_origin") noteJoinFailure(reliability, joinReport, code);
      ws.send(errorMessage(code, message));
      // Busy is a try-again (1013); every other refusal is final (4001).
      ws.close(code === "busy" ? BUSY_CLOSE_CODE : REMOVED_CLOSE_CODE, code);
    };
    // Refused before the hello too, with a code the SDK reads: a browser never sees why a socket closed otherwise.
    if (!address || address[1] !== gameSlug || !isRoomCode(address[2])) return refuse("game_unavailable");
    if (origins.length && !origins.includes(origin)) return refuse("bad_origin");
    if (typeof definition.setup !== "function") return refuse("game_unavailable", "This game server has no setup(), so it runs no rooms: it only answers requests, runs on schedules or takes webhooks.");
    const code = address[2];
    let playerId = null;
    let lanePlayerId = null;
    // Whether the connection closed: one that closes while its hello is still being checked takes no seat, since nothing would free it.
    let isClosed = false;
    const helloTimer = setTimeout(() => (playerId || lanePlayerId) || refuse("no_hello"), HELLO_MS);
    ws.zaismaSeenAtMs = Date.now();

    const onMessage = async (received, isBinary, isDatagram) => {
      // Datagrams carry only latest-only sends, from a player already in.
      if (isDatagram && !playerId) return;
      const text = isBinary ? null : received.toString();
      ws.zaismaSeenAtMs = Date.now();
      // Games ping every 25 seconds or so, so a connection that stops answering can be dropped.
      if (text === "ping") return ws.send("pong");
      if (lanePlayerId) {
        const room = rooms.get(code);
        if (!room || room.lanes.get(lanePlayerId) !== ws || !room.sockets.has(lanePlayerId)) return ws.close(1000, "Gone");
        const errorCode = text === null ? room.core.receiveBytes(lanePlayerId, binaryBytes(received), true) : room.core.receive(lanePlayerId, text, true);
        if (errorCode) room.sockets.get(lanePlayerId)?.send(errorMessage(errorCode));
        pace(code, room);
        return;
      }
      if (playerId) {
        const room = rooms.get(code);
        // Replaced by the same player's newer connection: what this one still brings, the player's game sends again on that
        // one (the room told it how much had arrived), so here it would count twice.
        if (room && room.sockets.get(playerId) !== ws) return;
        // Chat goes through Zaisma's filter (checkChat) on its way, so the room takes it before the game's messages.
        const chat = text === null ? null : readChatMessage(text);
        if (chat && room) return chatIn(room, playerId, chat);
        // Bytes (a binary frame) go to the game server's onBytes, under the same limits as messages.
        const errorCode = text === null ? room?.core.receiveBytes(playerId, binaryBytes(received), isDatagram) : room?.core.receive(playerId, text, isDatagram);
        if (errorCode) ws.send(errorMessage(errorCode));
        if (room) pace(code, room);
        return;
      }
      if (text !== null && text.length < 256 && text.includes('"lane"')) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === "object" && parsed.type === "lane") {
            const targetId = parsed.playerId;
            const token = parsed.token;
            const room = rooms.get(code);
            const expectedToken = room?.laneTokens.get(targetId);
            const isMatchingToken = typeof expectedToken === "string" && typeof token === "string" && expectedToken.length > 0 && Buffer.byteLength(expectedToken) === Buffer.byteLength(token) && timingSafeEqual(Buffer.from(expectedToken), Buffer.from(token));
            if (!room || typeof targetId !== "string" || !isMatchingToken || !room.sockets.has(targetId)) {
              clearTimeout(helloTimer);
              return ws.close(REMOVED_CLOSE_CODE, "bad_lane");
            }
            clearTimeout(helloTimer);
            room.closeLane(targetId, true);
            if (!room.laneSeqs.has(targetId)) room.laneSeqs.set(targetId, { message: 0, bytes: 0 });
            room.lanes.set(targetId, ws);
            lanePlayerId = targetId;
            ws.send(JSON.stringify({ type: "lane_open" }));
            return;
          }
        } catch {
          // Falls through to hello's normal rejection.
        }
      }
      let pass;
      let playerToken;
      let made = {};
      // Come to watch, not to play (joinRoom({ isSpectator: true })).
      let isSpectator = false;
      // A join to a code Zaisma gave the player (a link, a friend's Join, an invite, a list): it never opens a room.
      let isStrictJoin = false;
      let isQuickJoin = false;
      let avoidsBlockedPlayers = false;
      let seatHoldId = null;
      const refuseHello = (refusalCode, message, roomEntry = null) => {
        if (seatHoldId || (roomEntry && (refusalCode === "room_full" || refusalCode === "room_closed" || refusalCode === "ended"))) {
          if (roomEntry) syncMatchmaker(code, roomEntry, { releasedSeatHoldIds: seatHoldId ? [seatHoldId] : undefined });
          else if (seatHoldId) matchmaker.releaseSeatHold(seatHoldId);
        }
        return refuse(refusalCode, message);
      };
      try {
        const hello = JSON.parse(text ?? "");
        // A Zaisma pass, or from a game played off Zaisma, its playerToken (null for a guest).
        const isOutside = hello.pass === undefined && isPlayerToken(hello.playerToken);
        if (hello.type !== "hello" || (typeof hello.pass !== "string" && !isOutside) || roomMessageProblem("hello", hello)) return refuse("no_hello");
        if (isOutside) playerToken = hello.playerToken;
        else pass = hello.pass;
        isSpectator = hello.isSpectator === true;
        isStrictJoin = hello.isStrictJoin === true;
        isQuickJoin = hello.isQuickJoin === true;
        avoidsBlockedPlayers = hello.avoidBlockedPlayers === true;
        seatHoldId = typeof hello.seatHoldId === "string" && hello.seatHoldId ? hello.seatHoldId : null;
        joinReport = readJoinReport(hello.joinReport, hello.unusedLinkJoinSource);
        if (hello.room && typeof hello.room === "object") made = { ...(hello.room.isListed === true ? { isListed: true } : {}), ...(hello.room.friendJoinsEnabled === false ? { friendJoinsEnabled: false } : {}), ...tidyRoomInfo(hello.room) };
        made.clientIdle = clientIdle(hello);
        // The stay the player's game carries on after a dropped connection, which the room reads itself.
        made.resume = hello.resume;
        const checked = checkRoomData(hello.joinData, ROOM_LIMITS.maximumJoinDataSizeBytes);
        if (!checked.isValid) return refuseHello("too_big");
        made.joinData = checked.checkedData;
      } catch {
        return refuseHello("no_hello");
      }
      const checked = await playerFrom({ pass, playerToken, origin, hasPlaceFor: (playerId) => rooms.get(code)?.core.hasPlaceFor(playerId) === true });
      if (checked.code) return refuseHello(checked.code, checked.message);
      if (isClosed) return void (seatHoldId && matchmaker.releaseSeatHold(seatHoldId));
      const { player, claims } = checked;
      clearTimeout(helloTimer);
      // The bench's scripted players (opened through its API) don't press keys: "Still there?" stays off for them unless their game asks for it.
      if (benchIdleOffPlayerIds.has(player.id) && made.clientIdle && made.clientIdle.idleCheckEnabled === undefined) made.clientIdle.idleCheckEnabled = false;
      // A spectator watches a match: one with nobody in it isn't running, and a spectator never starts one.
      if (isSpectator && !(rooms.get(code)?.core.players.size > 0)) return refuseHello("room_not_running");
      // As in Zaisma's rooms: a strict join to a room that isn't running, with no saved match to wake, says so and opens nothing.
      if (isStrictJoin && !rooms.has(code) && !roomStates?.read(code)) return refuseHello("room_not_running");
      const room = roomFor(code);
      // quickJoin prefers rooms without anyone the player has a block with, and comes back only when nothing else fits.
      if (!isSpectator && avoidsBlockedPlayers && claims) {
        for (const [otherPlayerId, otherClaims] of room.passes) {
          if (otherPlayerId !== player.id && room.core.players.has(otherPlayerId) && passesHaveBlockBetween(claims, otherClaims)) {
            return refuseHello("blocked_player_here", undefined, room);
          }
        }
      }
      const party = !isSpectator && claims ? partyOfPass(claims) : null;
      const partyMemberCount = !isSpectator && claims ? partyMemberCountOfPass(claims) : 1;
      if (!isSpectator) {
        room.core.setParty(player.id, party);
        if (isQuickJoin && party && partyMemberCount >= 2 && !room.core.canFitPartyJoin(player.id, party.partyTagId, partyMemberCount)) {
          closeIfEmpty(code, room);
          return refuseHello("room_full", undefined, rooms.get(code) === room ? room : null);
        }
      }
      // The room's rules and the game's canJoin, before anyone hears about this player.
      const admitted = await room.core.admit(player, made.joinData, { isSpectator });
      if (!admitted.isAllowed) {
        closeIfEmpty(code, room);
        return refuseHello(admitted.code, admitted.message, rooms.get(code) === room ? room : null);
      }
      // The room went while canJoin decided (its last player left, say): the SDK tries again at once, and the room comes back from its save.
      if (rooms.get(code) !== room) return refuseHello("busy");
      if (isClosed) {
        closeIfEmpty(code, room);
        if (seatHoldId) matchmaker.releaseSeatHold(seatHoldId);
        return;
      }
      room.closeLane(player.id);
      room.laneTokens.delete(player.id);
      room.sockets.get(player.id)?.close(REMOVED_CLOSE_CODE, "Joined from somewhere else");
      room.sockets.set(player.id, ws);
      // Blocks between accounts come in their passes: this player's and those of everyone the room remembers.
      // Spectators send nothing, so nothing of theirs reaches a player to block.
      // Who the player may chat with, from their pass: the room keeps it, and the game never sees it. Spectators send nothing, chat included.
      // A player from outside Zaisma has no pass: no account blocks or friends, and chat as OUTSIDE_ZAISMA_CHAT_SETTINGS says.
      room.core.setChatSettings(player.id, isSpectator ? null : claims ? chatSettingsOf(claims) : OUTSIDE_ZAISMA_CHAT_SETTINGS);
      if (!isSpectator && !claims) {
        room.passes.delete(player.id);
        room.passTexts.delete(player.id);
        room.core.setAccountBlocks(player.id, []);
        room.core.setFriends(player.id, []);
        room.core.setParty(player.id, null);
      } else if (!isSpectator) {
        room.passes.set(player.id, claims);
        room.passTexts.set(player.id, pass);
        for (const id of room.passes.keys()) {
          if (room.core.known.has(id) || id === player.id) continue;
          room.passes.delete(id);
          room.passTexts.delete(id);
        }
        room.core.setAccountBlocks(player.id, [...room.passes].filter(([id, other]) => id !== player.id && passesHaveBlockBetween(claims, other)).map(([id]) => id));
        room.core.setFriends(player.id, [...room.passes].filter(([id, other]) => id !== player.id && passesAreFriends(claims, other)).map(([id]) => id));
        room.core.setParty(player.id, partyOfPass(claims));
      }
      // Rooms here aren't in Zaisma's room lists, but listed, open and closed work the same for the game.
      // Players who come on their own take a seat; those the game moved here (or reserved this room for), reconnects and spectators don't.
      const takesSeat = !isSpectator && !room.core.players.has(player.id) && !room.core.isArrivingByMove(player.id);
      // Still in the match (a dropped connection coming back): this hello ends a drop, and starts no new stay.
      const isComeback = room.core.players.has(player.id);
      const joined = room.core.join(player, { ...made, isSpectator });
      if (!joined.isAllowed) {
        room.sockets.delete(player.id);
        closeIfEmpty(code, room);
        return refuseHello(joined.code, joined.message, rooms.get(code) === room ? room : null);
      }
      if (!isSpectator && party && partyMemberCount >= 2 && (isQuickJoin || party.isLeader)) {
        room.core.reservePartySeats({ partyTagId: party.partyTagId, seatCount: partyMemberCount });
      }
      syncMatchmaker(code, room, { consumedSeatHoldIds: seatHoldId && !isSpectator ? [seatHoldId] : undefined });
      if (!isSpectator && definition.ticksPerSec && ws.datagramWriter === undefined) {
        const laneToken = randomUUID();
        room.laneTokens.set(player.id, laneToken);
        room.laneSeqs.set(player.id, { message: 0, bytes: 0 });
        try {
          ws.send(JSON.stringify({ type: "lane_ready", token: laneToken }));
        } catch {
          // Closed already.
        }
      }
      if (!isSpectator) noteJoin(reliability, `${code} ${player.id}`, joinReport, isComeback, Date.now());
      playerId = player.id;
      room.joinedAtMs.set(player.id, Date.now());
      room.waiting = false;
      if (takesSeat) takeSeat(player.id, code, room);
      pace(code, room);
    };
    // Whatever a message hits, it ends that connection or that message, never the process and the matches on it.
    ws.on("message", (received, isBinary, isDatagram = false) => {
      onMessage(received, isBinary, isDatagram).catch((error) => {
        console.error("Couldn't handle a message:", error);
        if (!playerId) refuse("busy");
      });
    });

    // A frame over the size limit (or a broken one) is an error on this one socket: it closes and the close handler below takes it out, the runner keeps going.
    ws.on("error", () => ws.terminate());

    // Closed on purpose (1000, or 1001 as a page goes away), or lost: then the room holds the seat a while.
    ws.on("close", (closeCode) => {
      isClosed = true;
      clearTimeout(helloTimer);
      const room = rooms.get(code);
      if (lanePlayerId) {
        if (room && room.lanes.get(lanePlayerId) === ws) room.lanes.delete(lanePlayerId);
        return;
      }
      if (!room || !playerId || room.sockets.get(playerId) !== ws) return;
      room.closeLane(playerId);
      room.laneTokens.delete(playerId);
      room.sockets.delete(playerId);
      const hasLeft = closeCode === 1000 || closeCode === 1001;
      if (hasLeft) noteLeft(reliability, `${code} ${playerId}`);
      else noteDrop(reliability, `${code} ${playerId}`, Date.now());
      room.core.leave(playerId, hasLeft ? "left" : "lost");
      dismissSpectatorsIfAlone(room);
      pace(code, room);
      closeIfEmpty(code, room);
      // A lost connection is the room's own business for ROOM_TUNING.dropGraceMs: right after it, the room looks, so a game
      // server that doesn't tick hears of a drop that lasted on time and not at the next sweep.
      if (!hasLeft) setTimeout(() => {
        if (isStopping || rooms.get(code) !== room) return;
        room.core.sweep();
        pace(code, room);
        closeIfEmpty(code, room);
      }, ROOM_TUNING.dropGraceMs + 1).unref?.();
    });
  }

  // Every room saves as the server stops, so a clean restart loses nothing.
  const close = async () => {
    clearInterval(sweeper);
    clearInterval(catcher);
    schedules.stop();
    for (const room of rooms.values()) stopTimers(room);
    isStopping = true;
    // A handler still waiting (on its database, say) has a moment to finish, so what it changes is saved too.
    const busyRooms = [...rooms.values()].filter((room) => !room.core.ended && !room.core.isSettled);
    if (busyRooms.length) {
      let waitTimer;
      await Promise.race([Promise.all(busyRooms.map((room) => room.core.settled())), new Promise((resolve) => (waitTimer = setTimeout(resolve, CLOSE_HANDLER_WAIT_MS)))]);
      clearTimeout(waitTimer);
    }
    for (const [code, room] of rooms) {
      if (!room.core.ended) saveRoom(code, room, room.sockets.size === 0 && room.core.players.size === 0);
      else forgetSaved(code);
    }
    // Players' games hear a restart (1012) and reconnect, to the same room once this server is back.
    for (const ws of wss.clients) ws.close(1012, "Server restarting");
    setTimeout(() => {
      for (const ws of wss.clients) ws.terminate();
    }, 2000).unref?.();
    void fastLaneReady.then((fastLane) => {
      if (!fastLane) return;
      for (const socket of fastLane.sockets) socket.close(1012, "Server restarting");
      setTimeout(() => fastLane.close(), 2000).unref?.();
    }, () => {});
    await new Promise((done) => {
      wss.close(() => httpServer.close(() => done()));
      httpServer.closeAllConnections?.();
    });
  };
  const running = { close, httpServer, fastLaneReady: fastLaneReady.then(() => undefined) };
  // The local bench's sends to rooms (POST /bench/api/room-messages), as the developer API sends them: local-play-runner.js reaches it.
  const developerReach = roomReachFrom(null, "developer");
  Object.defineProperty(running, LOCAL_BENCH_ROOM_MESSAGE, { value: (message, roomCode) => (roomCode ? developerReach.sendToRoom(roomCode, message) : developerReach.sendToEveryRoom(message, null)) });
  // Its rooms' states, which the runner copies and puts back as Zaisma's rooms do when a copy of the game server starts again.
  Object.defineProperty(running, LOCAL_BENCH_ROOMS, { value: rooms });
  // How playing in its rooms went so far, for GET /bench/api's room_reliability.
  Object.defineProperty(running, LOCAL_BENCH_RELIABILITY, { value: reliabilityNow });
  // Players the bench's API opened, for scripts: their idle check stays off unless their game turns it on.
  Object.defineProperty(running, LOCAL_BENCH_IDLE_OFF, { value: (playerId) => (benchIdleOffPlayerIds.size < 1000 ? benchIdleOffPlayerIds.add(playerId) : null) });
  // A version published on the bench (POST /bench/api/version-updates): local-play-runner.js reaches it.
  Object.defineProperty(running, LOCAL_BENCH_VERSION_UPDATE, { value: (matchUpdateMode, isReloading) => benchVersions.publish(matchUpdateMode, isReloading) });
  return running;
}

/** Where the local bench's runner says it's the bench, which runs on older Node than a server: never one of startServer's options. */
const LOCAL_BENCH = Symbol.for("zaisma.localBench");
/** Where the local bench's runner (local-play-runner.js) finds its way to send room messages as the developer: never part of what startServer answers. */
const LOCAL_BENCH_ROOM_MESSAGE = Symbol.for("zaisma.localBenchRoomMessage");
/** Where the local bench's runner reads how playing in the rooms went: never part of what startServer answers. */
const LOCAL_BENCH_RELIABILITY = Symbol.for("zaisma.localBenchReliability");
/** Where the local bench's runner finds the rooms (code to { core }), for their states: never part of what startServer answers. */
const LOCAL_BENCH_ROOMS = Symbol.for("zaisma.localBenchRooms");
/** Where the local bench's runner publishes a version to the rooms: never part of what startServer answers. */
const LOCAL_BENCH_VERSION_UPDATE = Symbol.for("zaisma.localBenchVersionUpdate");
/** Where the local bench's runner names a scripted player, whose idle check stays off: never part of what startServer answers. */
const LOCAL_BENCH_IDLE_OFF = Symbol.for("zaisma.localBenchIdleOff");

/** Whether a room's labels hold every label given (null: every room does). */
function hasLabels(roomLabels, labels) {
  return !labels || Object.entries(labels).every(([labelName, labelValue]) => roomLabels[labelName] === labelValue);
}

/** A saved state's key: its JSON, who was in the match and the room's own settings, since any of them changing is worth a save. */
function stateKeyOf(stateJson, matchPlayers, savedRoom) {
  return `${matchPlayers.map((player) => player.id).join(" ")}\n${JSON.stringify(savedRoom)}\n${stateJson}`;
}

/** How long this server holds a purchase while its hook runs, as Zaisma rooms do; and how long it remembers one it handled. */
const HANDLING_LEASE_MS = 60 * 1000;
const HANDLED_KEPT_MS = 10 * 60 * 1000;
/** How long this server keeps the game's purchase_delivery before reading it again. */
const DELIVERY_KEPT_MS = 60 * 1000;

/**
 * room.awardAchievement and server.awardAchievement on your own server: the developer API's award_achievement with the
 * key, answered as Zaisma's rooms answer it, its errors the same AchievementError codes.
 */
function ownServerAchievementAwards(gameSlug, zaismaKey, developerApiUrl) {
  const CODES = { no_player: "account_needed", no_achievement: "no_achievement", bad_achievement: "no_achievement", bad_player_id: "bad_player_id", wrong_id_kind: "bad_player_id" };
  return async (playerId, achievementName) => {
    let response;
    try {
      response = await fetch(`${developerApiUrl}/games/${encodeURIComponent(gameSlug)}/achievement-awards`, { method: "POST", headers: { authorization: `Bearer ${zaismaKey}`, "content-type": "application/json" }, body: JSON.stringify({ player_id: playerId, achievement_name: achievementName }) });
    } catch (error) {
      throw new AchievementError("unavailable", `Zaisma's developer API couldn't be reached (${error instanceof Error ? error.message : String(error)}).`, "Try the award again later.");
    }
    const answer = await response.json().catch(() => null);
    if (response.ok && answer?.achievement) {
      const answered = answer.achievement;
      return { achievement: { id: answered.id, achievementName: answered.achievement_name, title: answered.title, description: answered.description, earnedPct: answered.earned_pct, isRare: answered.is_rare === true }, isAlreadyEarned: answer.is_already_earned === true };
    }
    const code = response.status === 429 ? "slow_down" : CODES[answer?.error?.code] ?? "unavailable";
    throw new AchievementError(code, answer?.error?.message ?? `Zaisma's developer API answered ${response.status}.`, answer?.error?.fix ?? "Try the award again later.");
  };
}

/**
 * room.grantAvatarItem and server.grantAvatarItem on your own server: the developer API's grant_avatar_item with the
 * key, answered as Zaisma's rooms answer it. The API's errors become the same AvatarItemError codes: a guest's or a
 * deleted account's player ID is account_needed, and a key that can't grant, or an API that can't be reached, unavailable.
 */
function ownServerAvatarItemGrants(gameSlug, zaismaKey, developerApiUrl) {
  const CODES = { no_player: "account_needed", no_avatar_item: "no_avatar_item", bad_avatar_item: "no_avatar_item", bad_player_id: "bad_player_id", wrong_id_kind: "bad_player_id" };
  return async (playerId, itemName) => {
    let response;
    try {
      response = await fetch(`${developerApiUrl}/games/${encodeURIComponent(gameSlug)}/avatar-item-grants`, { method: "POST", headers: { authorization: `Bearer ${zaismaKey}`, "content-type": "application/json" }, body: JSON.stringify({ player_id: playerId, item_name: itemName }) });
    } catch (error) {
      throw new AvatarItemError("unavailable", `Zaisma's developer API couldn't be reached (${error instanceof Error ? error.message : String(error)}).`, "Try the grant again later.");
    }
    const answer = await response.json().catch(() => null);
    if (response.ok && answer?.avatar_item) {
      const answeredItem = answer.avatar_item;
      return { avatarItem: { id: answeredItem.id, itemName: answeredItem.item_name, label: answeredItem.label, slotName: answeredItem.slot_name, partItemName: answeredItem.part_item_name, mainColor: answeredItem.main_color, accentColor: answeredItem.accent_color }, isAlreadyOwned: answer.is_already_owned === true };
    }
    const code = response.status === 429 ? "slow_down" : CODES[answer?.error?.code] ?? "unavailable";
    throw new AvatarItemError(code, answer?.error?.message ?? `Zaisma's developer API answered ${response.status}.`, answer?.error?.fix ?? "Try the grant again later.");
  };
}

/** A purchase from the developer API, as onPurchase and onRefund get it. */
function purchaseOf(answered) {
  return {
    id: answered.id,
    itemName: answered.item_name,
    itemKind: answered.item_kind,
    itemCount: answered.item_count,
    purchaseSource: answered.purchase_source,
    purchaseStatus: answered.purchase_status,
    gameAccountId: answered.game_account_id,
    paidMinorUnits: answered.paid_minor_units,
    currencyCode: answered.currency_code,
    purchasedAt: answered.purchased_at,
    refundedAt: answered.refunded_at,
    receipt: answered.receipt,
  };
}

/**
 * Handing purchases over on your own server: Zaisma's record of what's handled, through the developer API
 * with the developer's key, so a purchase comes once across restarts and Zaisma's own rooms. Rooms on this
 * server don't race each other for one: each is held here while its hook runs. An API that can't be reached,
 * or a key that ended, hands nothing over, and the player's next join tries again.
 */
function ownServerPurchaseHandling(gameSlug, zaismaKey, developerApiUrl) {
  const heldUntilMs = new Map(); // "<purchase id> purchase|refund" -> when this server lets go of it
  const keyOf = (purchase) => `${purchase.id} ${purchase.purchaseStatus === "completed" ? "purchase" : "refund"}`;
  async function callApi(method, path) {
    const response = await fetch(`${developerApiUrl}${path}`, { method, headers: { authorization: `Bearer ${zaismaKey}`, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
    const answer = await response.json().catch(() => null);
    return { status: response.status, answer };
  }
  const failure = (what, { status, answer }) => new Error(`Zaisma's developer API answered ${status} ${what}${answer?.error ? `: ${answer.error.code}, ${answer.error.message} ${answer.error.fix}` : "."}`);
  // Where the game's purchases go, read again at most once a minute: only game_server hands them to this server,
  // so a game whose page or own backend takes them never races it for them.
  let delivery = { purchaseDelivery: null, readAtMs: 0 };
  async function isDeliveredHere() {
    if (Date.now() - delivery.readAtMs >= DELIVERY_KEPT_MS) {
      const answered = await callApi("GET", `/games/${encodeURIComponent(gameSlug)}/items`);
      if (answered.status !== 200) throw failure("for the game's purchase settings", answered);
      delivery = { purchaseDelivery: answered.answer.purchase_delivery, readAtMs: Date.now() };
    }
    return delivery.purchaseDelivery === "game_server";
  }
  return {
    isReceiptNeeded: true,
    async unhandledFor(playerId) {
      if (!(await isDeliveredHere())) return [];
      const answered = await callApi("GET", `/games/${encodeURIComponent(gameSlug)}/players/${encodeURIComponent(playerId)}/items`);
      if (answered.status !== 200) throw failure(`for ${playerId}'s purchases`, answered);
      return (answered.answer.unhandled_purchases ?? []).map(purchaseOf);
    },
    async startHandling(playerId, purchase) {
      const nowMs = Date.now();
      for (const [key, untilMs] of heldUntilMs) if (untilMs <= nowMs) heldUntilMs.delete(key);
      if (heldUntilMs.has(keyOf(purchase))) return false;
      heldUntilMs.set(keyOf(purchase), nowMs + HANDLING_LEASE_MS);
      return true;
    },
    async finishHandling(playerId, purchase) {
      // Remembered here first, so a room on this server can't hand it over again while the call is on its way.
      heldUntilMs.set(keyOf(purchase), Date.now() + HANDLED_KEPT_MS);
      const answered = await callApi("POST", `/games/${encodeURIComponent(gameSlug)}/purchases/${encodeURIComponent(purchase.id)}/handled`);
      if (answered.status !== 200 && answered.answer?.error?.code !== "already_handled") throw failure(`marking ${purchase.id} handled`, answered);
    },
    async releaseHandling(playerId, purchase) {
      heldUntilMs.delete(keyOf(purchase));
    },
  };
}

/** A binary frame from ws (a Buffer, an ArrayBuffer or a fragmented frame's pieces) as a Uint8Array of its own. */
function binaryBytes(received) {
  if (Array.isArray(received)) return new Uint8Array(Buffer.concat(received));
  if (received instanceof ArrayBuffer) return new Uint8Array(received.slice(0));
  return new Uint8Array(received.buffer.slice(received.byteOffset, received.byteOffset + received.byteLength));
}

const USAGE = "Usage: zaisma-game-server <server.ts | relay> --game <slug> [--port 8080] [--origin <url>,<url>] [--issuer-url https://rooms.zaisma.com] [--database-file zaisma-database.sqlite] [--room-state-file zaisma-room-states.sqlite] [--data-folder <folder>] [--webtransport-port 443 --certificate-path fullchain.pem --certificate-key-path privkey.pem]\n   or: zaisma-game-server play-locally [folder] [--port 4800] [--game <slug>] [--on-network] [--no-open] [--json]";
const FLAGS = ["game", "port", "origin", "issuer-url", "database-file", "room-state-file", "data-folder", "webtransport-port", "certificate-path", "certificate-key-path"];
/** The fast lane's flags: all three or none. */
const FAST_LANE_FLAGS = ["webtransport-port", "certificate-path", "certificate-key-path"];

/** The command line's flags by name, or null for one this runner doesn't take (or one missing its value). */
function flagsFrom(argumentList) {
  const flags = {};
  for (let i = 0; i < argumentList.length; i += 2) {
    const name = /^--(.+)$/.exec(argumentList[i])?.[1];
    if (!name || !FLAGS.includes(name) || argumentList[i + 1] === undefined || argumentList[i + 1].startsWith("--")) return null;
    flags[name] = argumentList[i + 1];
  }
  return flags;
}

/** play-locally's flags: whether each takes a value. */
const PLAY_LOCALLY_FLAGS = { port: true, game: true, "on-network": false, "post-quantum": false, "no-open": false, json: false };

/** play-locally [folder] and its flags, or null with the refusal printed: said plainly, before anything listens. */
function playLocallyArguments(argumentList) {
  const refuse = (message, fix) => {
    console.error(`${message} ${fix} (bad_option)`);
    return null;
  };
  const flags = {};
  let folder = null;
  for (let i = 0; i < argumentList.length; i++) {
    const given = argumentList[i];
    if (!given.startsWith("--")) {
      if (folder !== null) return refuse(`play-locally takes one folder, and got ${folder} and ${given}.`, "Give the folder of your game, the one with index.html at the top.");
      folder = given;
      continue;
    }
    const name = given.slice(2);
    if (!(name in PLAY_LOCALLY_FLAGS)) return refuse(`${given} isn't a play-locally flag.`, `play-locally takes: ${Object.keys(PLAY_LOCALLY_FLAGS).map((each) => `--${each}`).join(", ")}.`);
    if (!PLAY_LOCALLY_FLAGS[name]) {
      flags[name] = true;
      continue;
    }
    const flagValue = argumentList[++i];
    if (flagValue === undefined || flagValue.startsWith("--")) return refuse(`${given} needs a value.`, name === "port" ? "Give the first of four ports, like --port 4800." : "Give your game's slug, like --game sky-hopper.");
    flags[name] = flagValue;
  }
  // Left out, the bench takes the first four free ports from 4800 itself; given, those four or a stop naming what holds them.
  const portNumber = flags.port === undefined ? null : Number(flags.port);
  if (portNumber !== null && (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65532)) return refuse("--port isn't a whole number from 1 to 65532.", "Give the first of four ports, like --port 4800: the bench, the game's site, the stand-in rooms and your game server take it and the next three.");
  if (flags.game !== undefined && !/^[a-z0-9-]{1,40}$/.test(flags.game)) return refuse("--game isn't a game's slug.", "A slug is 1 to 40 lowercase letters, digits or hyphens, like sky-hopper.");
  return { folder: folder ?? ".", portNumber, gameSlug: flags.game ?? null, isOnNetwork: flags["on-network"] === true, isPostQuantum: flags["post-quantum"] === true, isOpening: flags["no-open"] !== true, isJson: flags.json === true };
}

/** How this copy of a package was installed, from where its file sits: through npx, in a project, globally, or a source checkout. */
function installKindOf(filePath) {
  const path = filePath.replaceAll("\\", "/");
  if (path.includes("/_npx/")) return "npx";
  return installKindAt(path);
}

/**
 * A project's or a global install, from the folder that holds the outermost node_modules: a project has its package.json there,
 * npm's global folder (lib/ under its prefix, wherever that is) has none. A path outside any node_modules is a source checkout.
 */
function installKindAt(path) {
  const index = path.indexOf("/node_modules/");
  if (index === -1) return "checkout";
  try {
    readFileSync(`${path.slice(0, index)}/package.json`);
    return "project";
  } catch {
    return "global";
  }
}

/** Whether a version is above another, both x.y.z. */
function isVersionAbove(version, otherVersion) {
  const [first, second] = [version, otherVersion].map((version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "")?.slice(1).map(Number));
  if (!first || !second) return false;
  for (let index = 0; index < 3; index++) if (first[index] !== second[index]) return first[index] > second[index];
  return false;
}

/**
 * The one line saying a newer version of a package is out, or null when this one is the latest (or npm wasn't reached). What to do
 * follows from how it was installed: npx gets the latest when it starts again; a project's or a global install moves up with npm.
 */
function newerVersionLine({ packageName, version, latestVersion, installKind, command }) {
  if (!latestVersion || !isVersionAbove(latestVersion, version)) return null;
  if (installKind === "project") return `${packageName} ${latestVersion} is out, and this project has ${version}: run npm install ${packageName}@latest, then ${command} again.`;
  if (installKind === "global") return `${packageName} ${latestVersion} is out, and this computer has ${version}: run npm install -g ${packageName}@latest, then ${command} again.`;
  return `${packageName} ${latestVersion} is out (this is ${version}): stop it and run ${command} again to use it.`;
}

/**
 * npm's newest version of a package in the given major, or null when npm doesn't answer within UPDATE_CHECK_TIMEOUT_MS: a start never
 * waits on it. Within the major, since the CLI runs @zaisma/game-server@2 and a restart never reaches a later one.
 */
async function npmLatestVersion(packageName, major) {
  const registryUrl = (process.env.npm_config_registry || "https://registry.npmjs.org").replace(/\/+$/, "");
  try {
    const response = await fetch(`${registryUrl}/${packageName.replace("/", "%2f")}`, { headers: { accept: "application/vnd.npm.install-v1+json" }, signal: AbortSignal.timeout(UPDATE_CHECK_TIMEOUT_MS) });
    if (!response.ok) return null;
    const { versions } = await response.json();
    return Object.keys(versions ?? {}).filter((version) => /^\d+\.\d+\.\d+$/.test(version) && version.split(".")[0] === major).reduce((highest, version) => (highest === null || isVersionAbove(version, highest) ? version : highest), null);
  } catch {
    return null;
  }
}

/** How long play-locally waits for npm to say whether a newer version is out, after it has started. */
const UPDATE_CHECK_TIMEOUT_MS = 3000;

/**
 * The lines play-locally prints when a newer bench is out: this package's, and the CLI's when the CLI started it
 * (ZAISMA_CLI_VERSION and ZAISMA_CLI_INSTALL_KIND). A source checkout checks nothing: it moves up with git.
 */
async function newerVersionLines() {
  const packageFile = new URL("../package.json", import.meta.url);
  const own = { packageName: "@zaisma/game-server", version: JSON.parse(readFileSync(packageFile, "utf8")).version, installKind: installKindOf(realpathSync(fileURLToPath(import.meta.url))) };
  const cli = process.env.ZAISMA_CLI_VERSION ? { packageName: "@zaisma/cli", version: process.env.ZAISMA_CLI_VERSION, installKind: process.env.ZAISMA_CLI_INSTALL_KIND ?? "npx" } : null;
  const checked = [cli, own].filter((each) => each && each.installKind !== "checkout");
  const lines = await Promise.all(checked.map(async (each) => newerVersionLine({ ...each, latestVersion: await npmLatestVersion(each.packageName, each.version.split(".")[0]), command: "play-locally" })));
  return lines.filter(Boolean);
}

/** zaisma-game-server play-locally: your game and its game server on this computer, with a test bench (bin/local-play.js). */
async function playLocally(argumentList) {
  const given = playLocallyArguments(argumentList);
  if (!given) process.exit(1);
  if (!hasTypeStripping()) {
    console.error(`play-locally needs Node 22.18 or newer, and this is Node ${process.version}. Install it from https://nodejs.org (the LTS version), then start it again. (needs_newer_node)`);
    process.exit(1);
  }
  const newerLines = newerVersionLines();
  const { startLocalPlay, terminalQr } = await import("./local-play.js");
  const say = given.isJson ? (line) => console.error(line) : (line) => console.log(line);
  let running;
  try {
    running = await startLocalPlay({ gameFolder: given.folder, ...(given.portNumber === null ? {} : { port: given.portNumber }), isOnNetwork: given.isOnNetwork, isPostQuantum: given.isPostQuantum, gameSlug: given.gameSlug, log: say });
  } catch (error) {
    // A GameServerError's message already ends with its fix and code.
    console.error(error instanceof GameServerError ? error.message : error);
    process.exit(1);
  }
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => running.close().then(() => process.exit(0)));
  if (given.isJson) console.log(JSON.stringify({ bench_url: running.benchUrl, game_site_url: running.gameSiteUrl, rooms_url: running.roomsUrl, network_url: running.networkUrl, game_slug: running.gameSlug, is_game_slug_from_folder: running.isGameSlugFromFolder, bench_folder: running.benchFolder }));
  say(`Playing ${running.gameSlug} on this computer${running.isGameSlugFromFolder ? ` (the slug from the folder's name: give --game <slug> to play it as your game's own slug)` : ""}. The test bench is at ${running.benchUrl}`);
  say("Each player plays on Zaisma's own game page. Add a player in the dev bar to play with yourself in another tab. A saved game file reaches the running game (what its makers made changes in place, anything else reloads it), and a change to the game server starts it again with its rooms kept.");
  say(`Your game stays on this computer: only a phone you add joins through zaisma.com. What the bench keeps (its keys, players, saves and the game's database) is in ${running.benchFolder}, outside the game's folder. Press Ctrl-C to stop.`);
  if (running.networkUrl) {
    say(`On a phone on the same Wi-Fi: ${running.networkUrl}`);
    say(terminalQr(running.networkUrl));
    say("Your phone will say the connection isn't private, because the bench signs its own certificate. Continue to the site.");
  }
  // A newer bench on npm: one line once npm answers, nothing when it doesn't or this is the latest.
  newerLines.then((lines) => lines.forEach((line) => say(line)));
  if (given.isOpening) {
    const { spawn } = await import("node:child_process");
    const opener = process.platform === "darwin" ? ["open", [running.benchUrl]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", running.benchUrl]] : ["xdg-open", [running.benchUrl]];
    spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
}

// Run as a command. An npm bin is a symlink to this file, so both sides are resolved before they're compared.
async function runCommand() {
  if (process.argv[2] === "play-locally") return playLocally(process.argv.slice(3));
  const file = process.argv[2];
  const flags = file ? flagsFrom(process.argv.slice(3)) : null;
  if (!file || file.startsWith("--") || !flags?.game) {
    console.log(USAGE);
    process.exit(1);
  }
  const missingFastLaneFlags = FAST_LANE_FLAGS.filter((name) => flags[name] === undefined);
  if (missingFastLaneFlags.length && missingFastLaneFlags.length < FAST_LANE_FLAGS.length) {
    console.log(`The fast lane needs ${missingFastLaneFlags.map((name) => `--${name}`).join(" and ")} too: give all three of ${FAST_LANE_FLAGS.map((name) => `--${name}`).join(", ")}, or none.\n${USAGE}`);
    process.exit(1);
  }
  // Before the game server's file is read, which an older Node may not be able to.
  const nodeError = newerNodeError();
  if (nodeError) {
    console.error(nodeError.message);
    process.exit(1);
  }
  if (file !== "relay") loadWasmAsModules(dirname(resolve(file)));
  const gameServer = file === "relay" ? relay : (await import(pathToFileURL(resolve(file)).href)).default;
  const portNumber = Number(flags.port ?? "8080");
  let running;
  try {
    running = startServer({
      gameServer,
      gameSlug: flags.game,
      port: portNumber,
      ...(flags.origin !== undefined ? { origins: flags.origin.split(",").filter(Boolean) } : {}),
      ...(flags["issuer-url"] !== undefined ? { issuerUrl: flags["issuer-url"] } : {}),
      ...(flags["database-file"] !== undefined ? { database: localDatabase(resolve(flags["database-file"])) } : {}),
      roomStateFile: resolve(flags["room-state-file"] ?? "zaisma-room-states.sqlite"),
      // Data files sit beside the game server's code: zaisma-server/index.js reads zaisma-server/maps/docks.bin.
      // The game server's own folder, never the project's: a lone server file reads from zaisma-server/ beside it.
      dataFolder: resolve(flags["data-folder"] ?? (file === "relay" ? "zaisma-server" : basename(dirname(resolve(file))) === "zaisma-server" ? dirname(resolve(file)) : join(dirname(resolve(file)), "zaisma-server"))),
      ...(flags["webtransport-port"] !== undefined ? { webtransportPort: Number(flags["webtransport-port"]), certificatePath: resolve(flags["certificate-path"]), certificateKeyPath: resolve(flags["certificate-key-path"]) } : {}),
    });
  } catch (error) {
    // A bad flag, or an option the runner refuses: said plainly, before anything listens.
    console.error(error instanceof GameServerError ? error.message : error);
    process.exit(1);
  }
  // Stopped (a restart, Ctrl-C): every room saves first, so its match comes back where it was.
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => running.close().then(() => process.exit(0)));
  const scheduleNames = (gameServer.schedules ?? []).map((schedule) => `${schedule.name} (${schedule.cron})`);
  const webhookNote = ` Webhooks come to POST /v1/webhooks${process.env.ZAISMA_WEBHOOK_SIGNING_SECRET ? "" : " once ZAISMA_WEBHOOK_SIGNING_SECRET is set"}${typeof gameServer.onWebhook === "function" ? "" : " (account_deleted only: it erases the player from the database)"}.`;
  running.fastLaneReady.then(
    () => flags["webtransport-port"] !== undefined && console.log(`Fast lane (WebTransport) on UDP port ${flags["webtransport-port"]}, for games that join with transport: "webtransport".`),
    (error) => {
      console.error(error instanceof GameServerError ? error.message : error);
      process.exit(1);
    },
  );
  console.log(`Game server for "${flags.game}" on port ${portNumber}. Players connect to /v1/rooms/${flags.game}/<code>; requests come to POST /v1/requests/${flags.game}.${scheduleNames.length ? ` Schedules, in UTC: ${scheduleNames.join(", ")}.` : ""}${webhookNote}`);
}

// Started as the command, not imported: `node server` (no file extension) names a file realpathSync can't find, and that is an import, not the command.
let isCommand = false;
try {
  isCommand = Boolean(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
} catch {}
if (isCommand) await runCommand();
