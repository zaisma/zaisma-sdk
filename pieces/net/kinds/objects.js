// Objects: shared things that change now and then, each with an owner and plain properties (a door, a score
// board, a dropped item). Only an object's owner changes it and everyone else's copy follows; a player who joins
// late gets them all; a leaver's objects are removed or handed on. The owner of an object nobody owns is whoever
// is in charge of the room. Every change carries the object's change number, so a change that arrives after a
// newer one (a late joiner's first copy crossing a change on its way) never puts anything back.
import { SHARED_ID_PATTERN, isPlainObject, jsonSizeBytes, refuse, refuseUnknown } from "../wire.js";
import { defineKind } from "./define.js";

/** One object's properties as JSON, at most. */
export const MAXIMUM_OBJECT_SIZE_BYTES = 8 * 1024;
/** Objects one room holds, at most. */
export const MAXIMUM_OBJECT_COUNT = 2000;
/** How long a removed object's id remembers its last change number, so a copy still on its way doesn't bring it back. */
const REMOVED_KEPT_DURATION_MS = 15_000;
/** How often a game that hasn't got the room's objects yet asks for them again. */
const ASK_INTERVAL_MS = 2000;
const DELIVERIES = ["reliable", "latest_only"];

const shown = (objectId, object) => ({ id: objectId, ownerPlayerId: object.owner_player_id, properties: structuredClone(object.properties) });

function checkId(objectId) {
  if (typeof objectId !== "string" || !SHARED_ID_PATTERN.test(objectId)) refuse("bad_object_id", `${JSON.stringify(objectId)} isn't an object's id.`, "objectId", 'Give 1 to 64 letters, digits, "_", ".", ":" or "-", like "ball" or "door:3".');
  return objectId;
}
function checkProperties(properties, field) {
  if (!isPlainObject(properties)) refuse("bad_properties", `${field} isn't an object.`, field, 'Give plain JSON like { x: 0, color: "red" }.');
  if (jsonSizeBytes(properties) > MAXIMUM_OBJECT_SIZE_BYTES) refuse("object_too_big", `${field} is over ${MAXIMUM_OBJECT_SIZE_BYTES} bytes as JSON, or isn't JSON.`, field, "Keep an object's properties under 8 KB of plain JSON: split a big thing into several objects.");
  return properties;
}
/** What another player sent, checked without throwing: what others send is never trusted. */
const isSentPropertiesFine = (properties) => isPlainObject(properties) && jsonSizeBytes(properties) <= MAXIMUM_OBJECT_SIZE_BYTES;
const isPlayerIdOrNull = (given) => given === null || (typeof given === "string" && given.length > 0 && given.length <= 128);
const isChangeNumber = (given) => Number.isInteger(given) && given >= 0 && given < 2 ** 50;

/**
 * Shared objects. Each has an id, an owner and properties (plain JSON up to 8 KB). The setting objectsOwnerLeftMode
 * says what happens to a leaver's objects; on a game server the hook beforeObjectChange may refuse a player's change.
 */
export function objectsKind(given = {}) {
  refuseUnknown(given, [], "objectsKind");
  return defineKind({
    name: "objects",
    client(kindContext) {
      const isOnHost = kindContext.authorityKind === "host";
      /** Every object, by id: { owner_player_id, change_number, properties }. */
      const objects = new Map();
      /** Ids removed lately, with the change number they were removed at. */
      const removed = new Map();
      const listeners = { created: new Set(), changed: new Set(), removed: new Set() };
      /** Changes that came for objects this game hasn't been told of yet: a late joiner's full copy is still on its way. */
      let earlyChanges = [];
      // The room's first player has every object there is (none); anyone else waits for the full copy.
      let hasAll = !isOnHost ? false : kindContext.isAuthority();
      let lastAskedAtMs = -Infinity;
      const telling = (eventName, objectId, object) => {
        for (const listener of [...listeners[eventName]]) listener(shown(objectId, object));
      };
      const mayChange = (object) => !kindContext.isSpectator && (object.owner_player_id === kindContext.myPlayerId || (isOnHost && object.owner_player_id === null && kindContext.isAuthority()));
      const forget = (objectId, changeNumber) => {
        const object = objects.get(objectId);
        if (!object) return;
        objects.delete(objectId);
        removed.set(objectId, { changeNumber, atMs: kindContext.serverTimeMs() });
        telling("removed", objectId, object);
      };
      /** Takes an object as someone said it, unless this game already has it newer. The game server's word is always taken. */
      const take = (objectId, said) => {
        const removedBefore = removed.get(objectId);
        if (isOnHost && removedBefore && removedBefore.changeNumber >= said.change_number) return;
        const earlier = objects.get(objectId);
        if (isOnHost && earlier && earlier.change_number >= said.change_number) return;
        if (!earlier && objects.size >= MAXIMUM_OBJECT_COUNT) return;
        removed.delete(objectId);
        objects.set(objectId, { owner_player_id: said.owner_player_id, change_number: said.change_number, properties: structuredClone(said.properties) });
        telling(earlier ? "changed" : "created", objectId, objects.get(objectId));
      };
      const isSaidObject = (said) => isPlainObject(said) && isPlayerIdOrNull(said.owner_player_id) && isChangeNumber(said.change_number) && isSentPropertiesFine(said.properties);
      const allMessage = () => ({ type: "all", objects: [...objects].map(([objectId, object]) => ({ id: objectId, ...object })) });

      kindContext.onMessage((kindMessage, fromPlayerId) => {
        if (!isPlainObject(kindMessage) || typeof kindMessage.type !== "string") return;
        // With a game server only the server is heard; on the relay, the object's owner (or the host, for one nobody owns).
        if (!isOnHost && fromPlayerId !== null && kindMessage.type !== "put") return;
        if (kindMessage.type === "ask") {
          if (isOnHost && kindContext.isAuthority() && hasAll) kindContext.send(allMessage());
          return;
        }
        if (kindMessage.type === "all") {
          if (isOnHost && fromPlayerId !== kindContext.authorityPlayerId()) return;
          if (hasAll && isOnHost) return;
          if (!Array.isArray(kindMessage.objects) || kindMessage.objects.length > MAXIMUM_OBJECT_COUNT) return;
          const saidIds = new Set();
          for (const said of kindMessage.objects) {
            if (!isSaidObject(said) || typeof said.id !== "string" || !SHARED_ID_PATTERN.test(said.id)) continue;
            saidIds.add(said.id);
            take(said.id, said);
          }
          // With a game server the full copy is the truth: what it doesn't hold is gone. (Sent again when a player is back after a drop.)
          if (!isOnHost) for (const objectId of [...objects.keys()]) if (!saidIds.has(objectId)) forget(objectId, objects.get(objectId).change_number);
          hasAll = true;
          // Changes that crossed the copy on its way go on top of it, in the order they came.
          for (const early of earlyChanges) {
            const held = objects.get(early.id);
            if (!held || early.change_number <= held.change_number || held.owner_player_id !== early.fromPlayerId) continue;
            const next = { ...held.properties, ...early.changes };
            if (!isSentPropertiesFine(next)) continue;
            held.properties = structuredClone(next);
            held.change_number = early.change_number;
            telling("changed", early.id, held);
          }
          earlyChanges = [];
          return;
        }
        const objectId = kindMessage.id;
        if (typeof objectId !== "string" || !SHARED_ID_PATTERN.test(objectId)) return;
        const held = objects.get(objectId) ?? null;
        const isFromOwnerOf = (object) => !isOnHost || object.owner_player_id === fromPlayerId || (object.owner_player_id === null && fromPlayerId === kindContext.authorityPlayerId());
        if (kindMessage.type === "put") {
          // An object whole: made, changed, handed on, or put right after the game server refused this player's change.
          if (!isSaidObject(kindMessage.object)) return;
          if (isOnHost && !isFromOwnerOf(held ?? kindMessage.object)) return;
          take(objectId, kindMessage.object);
        } else if (kindMessage.type === "set") {
          if (!held && !hasAll && isOnHost && earlyChanges.length < 500 && isChangeNumber(kindMessage.change_number) && isPlainObject(kindMessage.changes)) earlyChanges.push({ id: objectId, fromPlayerId, change_number: kindMessage.change_number, changes: kindMessage.changes });
          if (!held || !isFromOwnerOf(held) || !isChangeNumber(kindMessage.change_number) || (isOnHost && kindMessage.change_number <= held.change_number) || !isPlainObject(kindMessage.changes)) return;
          const next = { ...held.properties, ...kindMessage.changes };
          if (!isSentPropertiesFine(next)) return;
          held.properties = structuredClone(next);
          held.change_number = kindMessage.change_number;
          telling("changed", objectId, held);
        } else if (kindMessage.type === "remove") {
          if (!isChangeNumber(kindMessage.change_number)) return;
          if (held && isFromOwnerOf(held) && (!isOnHost || kindMessage.change_number > held.change_number)) forget(objectId, kindMessage.change_number);
          else if (!held) removed.set(objectId, { changeNumber: kindMessage.change_number, atMs: kindContext.serverTimeMs() });
        }
      });

      kindContext.onPlayersChanged((playerIds) => {
        if (!isOnHost) return;
        // What every copy does when a player is gone, the same everywhere: their objects go, or pass to whoever is in charge.
        const present = new Set(playerIds);
        const ownerLeftMode = kindContext.settings.get("objectsOwnerLeftMode");
        for (const [objectId, object] of [...objects]) {
          if (object.owner_player_id === null || present.has(object.owner_player_id)) continue;
          if (ownerLeftMode === "remove") forget(objectId, object.change_number + 1);
          else {
            object.owner_player_id = null;
            object.change_number += 1;
            telling("changed", objectId, object);
          }
        }
        // A host with nobody before it has everything there is.
        if (!hasAll && kindContext.isAuthority() && playerIds.length === 1) hasAll = true;
      });
      kindContext.onReset(() => {
        for (const objectId of [...objects.keys()]) forget(objectId, 0);
        removed.clear();
        hasAll = isOnHost && kindContext.isAuthority();
        lastAskedAtMs = -Infinity;
      });
      kindContext.onFrame((frameDurationSec, nowMs) => {
        for (const [objectId, entry] of removed) if (nowMs - entry.atMs > REMOVED_KEPT_DURATION_MS) removed.delete(objectId);
        // On the relay a late joiner asks the host for every object, and again if the answer is lost with a leaving host.
        if (isOnHost && !hasAll && !kindContext.isSpectator && nowMs - lastAskedAtMs >= ASK_INTERVAL_MS) {
          lastAskedAtMs = nowMs;
          if (kindContext.isAuthority()) hasAll = true;
          else kindContext.send({ type: "ask" });
        }
      });

      const heldOrRefuse = (objectId) => {
        checkId(objectId);
        return objects.get(objectId) ?? null;
      };
      return {
        /**
         * Makes an object this player owns, or with ownerPlayerId null one that belongs to whoever is in charge
         * (only the host may, on the relay). Answers false when the id is taken or it isn't this player's to make.
         */
        create(objectId, properties = {}, createOptions) {
          refuseUnknown(createOptions, ["ownerPlayerId"], "createOptions");
          checkId(objectId);
          checkProperties(properties, "properties");
          const ownerPlayerId = createOptions?.ownerPlayerId === undefined ? kindContext.myPlayerId : createOptions.ownerPlayerId;
          if (ownerPlayerId !== null && !kindContext.playerIds().includes(ownerPlayerId)) refuse("unknown_player", `There's no player ${JSON.stringify(ownerPlayerId)} in the room.`, "ownerPlayerId", "Give a player's id from room.players, or null for whoever is in charge.");
          if (kindContext.isSpectator || objects.has(objectId)) return false;
          if (isOnHost && ownerPlayerId !== kindContext.myPlayerId && !kindContext.isAuthority()) return false;
          if (objects.size >= MAXIMUM_OBJECT_COUNT) refuse("too_many_objects", `A room holds at most ${MAXIMUM_OBJECT_COUNT} objects.`, "objectId", "Remove objects nobody needs.");
          const object = { owner_player_id: ownerPlayerId, change_number: (removed.get(objectId)?.changeNumber ?? 0) + 1, properties: structuredClone(properties) };
          removed.delete(objectId);
          objects.set(objectId, object);
          kindContext.send({ type: "put", id: objectId, object });
          telling("created", objectId, object);
          return true;
        },
        /**
         * Changes some of an object's properties, for everyone. Only whoever may change it can: answers false
         * otherwise. With { delivery: "latest_only" } a send may be dropped for a newer one: for something that
         * changes every frame.
         */
        set(objectId, changes, sendOptions) {
          refuseUnknown(sendOptions, ["delivery"], "sendOptions");
          const delivery = sendOptions?.delivery ?? "reliable";
          if (!DELIVERIES.includes(delivery)) refuse("bad_argument", `delivery is ${JSON.stringify(delivery)}.`, "delivery", `Use: ${DELIVERIES.join(", ")}.`);
          const object = heldOrRefuse(objectId);
          if (!isPlainObject(changes)) refuse("bad_properties", "changes isn't an object.", "changes", 'Give the properties that change, like { x: 2 }.');
          if (!object || !mayChange(object)) return false;
          const next = checkProperties({ ...object.properties, ...changes }, "changes");
          object.properties = structuredClone(next);
          object.change_number += 1;
          // A latest-only change carries the object whole: one that's dropped for a newer one loses nothing.
          if (delivery === "latest_only") kindContext.send({ type: "put", id: objectId, object }, { delivery, latestKey: `object:${objectId}`.slice(0, 40) });
          else kindContext.send({ type: "set", id: objectId, change_number: object.change_number, changes });
          telling("changed", objectId, object);
          return true;
        },
        /** Hands an object to another player in the room, or with null to whoever is in charge. Only whoever may change it can. */
        setOwner(objectId, ownerPlayerId) {
          const object = heldOrRefuse(objectId);
          if (ownerPlayerId !== null && !kindContext.playerIds().includes(ownerPlayerId)) refuse("unknown_player", `There's no player ${JSON.stringify(ownerPlayerId)} in the room.`, "ownerPlayerId", "Give a player's id from room.players, or null for whoever is in charge.");
          if (!object || !mayChange(object)) return false;
          object.owner_player_id = ownerPlayerId;
          object.change_number += 1;
          kindContext.send({ type: "put", id: objectId, object });
          telling("changed", objectId, object);
          return true;
        },
        /** Removes an object. Only whoever may change it can: answers false otherwise. */
        remove(objectId) {
          const object = heldOrRefuse(objectId);
          if (!object || !mayChange(object)) return false;
          kindContext.send({ type: "remove", id: objectId, change_number: object.change_number + 1 });
          forget(objectId, object.change_number + 1);
          return true;
        },
        /** One object (a copy), or null. */
        get(objectId) {
          const object = objects.get(objectId);
          return object ? shown(objectId, object) : null;
        },
        /** Every object (copies), in the order they were made. */
        all: () => [...objects].map(([objectId, object]) => shown(objectId, object)),
        /** Whether this player may change an object now. */
        canChange: (objectId) => Boolean(objects.get(objectId) && mayChange(objects.get(objectId))),
        /** Hears "created", "changed" or "removed", for this player's own changes too. Answers a function that stops listening. */
        on(eventName, listener) {
          if (!(eventName in listeners)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", "Listen for: created, changed, removed.");
          if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (object) => { ... }.");
          listeners[eventName].add(listener);
          return () => listeners[eventName].delete(listener);
        },
      };
    },
    server: {
      setup: () => ({ objects: {} }),
      onJoin(kindState, player, kindContext) {
        kindContext.send(player.id, { type: "all", objects: Object.entries(kindState.objects).map(([objectId, object]) => ({ id: objectId, ...object })) });
      },
      onBack(kindState, player, kindContext) {
        kindContext.send(player.id, { type: "all", objects: Object.entries(kindState.objects).map(([objectId, object]) => ({ id: objectId, ...object })) });
      },
      onLeave(kindState, player, kindContext) {
        const ownerLeftMode = kindContext.settings.get("objectsOwnerLeftMode");
        for (const [objectId, object] of Object.entries(kindState.objects)) {
          if (object.owner_player_id !== player.id) continue;
          object.change_number += 1;
          if (ownerLeftMode === "remove") {
            delete kindState.objects[objectId];
            kindContext.broadcast({ type: "remove", id: objectId, change_number: object.change_number });
          } else {
            object.owner_player_id = null;
            kindContext.broadcast({ type: "put", id: objectId, object });
          }
        }
      },
      onMessage(kindState, player, kindMessage, kindContext) {
        if (!isPlainObject(kindMessage) || typeof kindMessage.id !== "string" || !SHARED_ID_PATTERN.test(kindMessage.id)) return;
        const objectId = kindMessage.id;
        const held = kindState.objects[objectId] ?? null;
        /** Puts the player's copy right: the object as the server has it, or gone. */
        const correct = () => {
          if (held) kindContext.send(player.id, { type: "put", id: objectId, object: held, is_correction: true });
          else kindContext.send(player.id, { type: "remove", id: objectId, change_number: 0, is_correction: true });
        };
        const isAllowed = (changeKind, changes) => kindContext.ask("beforeObjectChange", true, { playerId: player.id, changeKind, object: held ? shown(objectId, held) : null, changes, roomState: kindContext.roomState }) !== false;
        if (kindMessage.type === "put") {
          const said = kindMessage.object;
          const isMaking = !held;
          // A player makes only their own, changes only their own, and hands on only their own.
          const isTheirs = isMaking ? isPlainObject(said) && said.owner_player_id === player.id : held.owner_player_id === player.id;
          if (!isTheirs || !isPlainObject(said) || !isPlayerIdOrNull(said.owner_player_id) || !isSentPropertiesFine(said.properties) || (isMaking && Object.keys(kindState.objects).length >= MAXIMUM_OBJECT_COUNT)) return correct();
          if (said.owner_player_id !== null && !kindContext.playerIds().includes(said.owner_player_id)) return correct();
          if (!isAllowed(isMaking ? "create" : "change", isMaking ? said.properties : { ...said.properties })) return correct();
          kindState.objects[objectId] = { owner_player_id: said.owner_player_id, change_number: (held?.change_number ?? 0) + 1, properties: structuredClone(said.properties) };
          kindContext.broadcast({ type: "put", id: objectId, object: kindState.objects[objectId] }, { exceptPlayerId: player.id });
        } else if (kindMessage.type === "set") {
          if (!held || held.owner_player_id !== player.id || !isPlainObject(kindMessage.changes)) return correct();
          const next = { ...held.properties, ...kindMessage.changes };
          if (!isSentPropertiesFine(next) || !isAllowed("change", kindMessage.changes)) return correct();
          held.properties = structuredClone(next);
          held.change_number += 1;
          kindContext.broadcast({ type: "set", id: objectId, change_number: held.change_number, changes: kindMessage.changes }, { exceptPlayerId: player.id });
        } else if (kindMessage.type === "remove") {
          if (!held || held.owner_player_id !== player.id || !isAllowed("remove", null)) return correct();
          delete kindState.objects[objectId];
          kindContext.broadcast({ type: "remove", id: objectId, change_number: held.change_number + 1 }, { exceptPlayerId: player.id });
        }
      },
      api: (kindState, kindContext) => ({
        /** Makes an object: the server's own, or with ownerPlayerId a player's. Answers false when the id is taken. */
        create(objectId, properties = {}, createOptions) {
          refuseUnknown(createOptions, ["ownerPlayerId"], "createOptions");
          checkId(objectId);
          checkProperties(properties, "properties");
          if (objectId in kindState.objects) return false;
          if (Object.keys(kindState.objects).length >= MAXIMUM_OBJECT_COUNT) refuse("too_many_objects", `A room holds at most ${MAXIMUM_OBJECT_COUNT} objects.`, "objectId", "Remove objects nobody needs.");
          kindState.objects[objectId] = { owner_player_id: createOptions?.ownerPlayerId ?? null, change_number: 1, properties: structuredClone(properties) };
          kindContext.broadcast({ type: "put", id: objectId, object: kindState.objects[objectId] });
          return true;
        },
        /** Changes any object's properties. Answers false when there's none. */
        set(objectId, changes) {
          checkId(objectId);
          const object = kindState.objects[objectId];
          if (!isPlainObject(changes)) refuse("bad_properties", "changes isn't an object.", "changes", 'Give the properties that change, like { x: 2 }.');
          if (!object) return false;
          object.properties = structuredClone(checkProperties({ ...object.properties, ...changes }, "changes"));
          object.change_number += 1;
          kindContext.broadcast({ type: "set", id: objectId, change_number: object.change_number, changes });
          return true;
        },
        setOwner(objectId, ownerPlayerId) {
          checkId(objectId);
          const object = kindState.objects[objectId];
          if (!object) return false;
          object.owner_player_id = ownerPlayerId;
          object.change_number += 1;
          kindContext.broadcast({ type: "put", id: objectId, object });
          return true;
        },
        remove(objectId) {
          checkId(objectId);
          const object = kindState.objects[objectId];
          if (!object) return false;
          delete kindState.objects[objectId];
          kindContext.broadcast({ type: "remove", id: objectId, change_number: object.change_number + 1 });
          return true;
        },
        get(objectId) {
          const object = kindState.objects[objectId];
          return object ? shown(objectId, object) : null;
        },
        all: () => Object.entries(kindState.objects).map(([objectId, object]) => shown(objectId, object)),
      }),
    },
  });
}
