// Events: named messages, like an emote, a goal or a door opening. On the relay an event goes to everyone else;
// with a game server it goes through the server, which may stop it (the hook beforeEvent) and passes it on
// saying whose it is. The names are a closed list, so a typo is said at once.
import { jsonSizeBytes, isPlainObject, refuse, refuseUnknown } from "../wire.js";
import { defineKind } from "./define.js";

const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const MAXIMUM_PAYLOAD_SIZE_BYTES = 8 * 1024;
const DELIVERIES = ["reliable", "latest_only"];

/** Named messages. eventNames is the closed list of them: lowercase words joined by underscores. */
export function eventsKind(given) {
  refuseUnknown(given, ["eventNames"], "eventsKind");
  const eventNames = given?.eventNames;
  if (!Array.isArray(eventNames) || !eventNames.length || eventNames.length > 200 || eventNames.some((eventName) => typeof eventName !== "string" || !EVENT_NAME_PATTERN.test(eventName)) || new Set(eventNames).size !== eventNames.length) {
    refuse("bad_event_names", "eventsKind needs eventNames: 1 to 200 different names.", "eventNames", 'Give lowercase words joined by underscores, like ["emote", "goal_scored"].');
  }
  const checkEvent = (eventName, payload) => {
    if (!eventNames.includes(eventName)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", `Use one of: ${eventNames.join(", ")}; or add it to eventNames, in the game and on its game server.`);
    if (payload !== undefined && jsonSizeBytes(payload) > MAXIMUM_PAYLOAD_SIZE_BYTES) refuse("payload_too_big", `The payload of "${eventName}" is over 8 KB as JSON.`, "payload", "Send less: ids instead of whole things.");
  };
  const isPlayerIdList = (given) => Array.isArray(given) && given.length <= 100 && given.every((playerId) => typeof playerId === "string");
  const messageOf = (eventName, payload, toPlayerIds) => {
    const message = { event_name: eventName };
    if (payload !== undefined) message.payload = payload;
    if (toPlayerIds) message.to_player_ids = toPlayerIds;
    return message;
  };

  return defineKind({
    name: "events",
    client(kindContext) {
      const listeners = new Map(eventNames.map((eventName) => [eventName, new Set()]));
      kindContext.onMessage((kindMessage, fromPlayerId) => {
        if (!isPlainObject(kindMessage) || !listeners.has(kindMessage.event_name)) return;
        // On the relay an event for some players still reaches everyone: the others let it pass.
        if (kindMessage.to_player_ids !== undefined && !(isPlayerIdList(kindMessage.to_player_ids) && kindMessage.to_player_ids.includes(kindContext.myPlayerId))) return;
        for (const listener of [...listeners.get(kindMessage.event_name)]) listener(kindMessage.payload, fromPlayerId);
      });
      return {
        /** Sends an event to everyone else in the room, or with toPlayerIds only to them. Answers false for a spectator. */
        send(eventName, payload, sendOptions) {
          refuseUnknown(sendOptions, ["delivery", "toPlayerIds"], "sendOptions");
          checkEvent(eventName, payload);
          const delivery = sendOptions?.delivery ?? "reliable";
          if (!DELIVERIES.includes(delivery)) refuse("bad_argument", `delivery is ${JSON.stringify(delivery)}.`, "delivery", `Use: ${DELIVERIES.join(", ")}.`);
          if (sendOptions?.toPlayerIds !== undefined && !isPlayerIdList(sendOptions.toPlayerIds)) refuse("bad_argument", "toPlayerIds isn't a list of player ids.", "toPlayerIds", "Give the ids of players in the room, or leave it out for everyone else.");
          return Boolean(kindContext.send(messageOf(eventName, payload, sendOptions?.toPlayerIds), delivery === "latest_only" ? { delivery, latestKey: `event:${eventName}` } : undefined));
        },
        /** Hears an event: fromPlayerId is who sent it, null when the game server itself did. Answers a function that stops listening. */
        on(eventName, listener) {
          if (!listeners.has(eventName)) refuse("unknown_event", `There's no event ${JSON.stringify(eventName)}.`, "eventName", `Use one of: ${eventNames.join(", ")}.`);
          if (typeof listener !== "function") refuse("bad_argument", "on takes a listener function.", "listener", "Give (payload, fromPlayerId) => { ... }.");
          listeners.get(eventName).add(listener);
          return () => listeners.get(eventName).delete(listener);
        },
      };
    },
    server: {
      onMessage(kindState, player, kindMessage, kindContext) {
        if (!isPlainObject(kindMessage) || !eventNames.includes(kindMessage.event_name)) return;
        const payload = kindMessage.payload;
        if (payload !== undefined && jsonSizeBytes(payload) > MAXIMUM_PAYLOAD_SIZE_BYTES) return;
        const toPlayerIds = isPlayerIdList(kindMessage.to_player_ids) ? kindMessage.to_player_ids : null;
        if (kindContext.ask("beforeEvent", true, { playerId: player.id, eventName: kindMessage.event_name, payload, toPlayerIds, roomState: kindContext.roomState }) === false) return;
        const passed = messageOf(kindMessage.event_name, payload, null);
        if (!toPlayerIds) return kindContext.broadcast(passed, { exceptPlayerId: player.id, fromPlayerId: player.id });
        const present = kindContext.playerIds();
        for (const playerId of new Set(toPlayerIds)) if (playerId !== player.id && present.includes(playerId)) kindContext.send(playerId, passed, { fromPlayerId: player.id });
      },
      api: (kindState, kindContext) => ({
        /** From the game server to every player, or all but one. */
        broadcast(eventName, payload, broadcastOptions) {
          refuseUnknown(broadcastOptions, ["exceptPlayerId"], "broadcastOptions");
          checkEvent(eventName, payload);
          kindContext.broadcast(messageOf(eventName, payload, null), broadcastOptions?.exceptPlayerId ? { exceptPlayerId: broadcastOptions.exceptPlayerId } : undefined);
        },
        /** From the game server to one player. */
        send(playerId, eventName, payload) {
          checkEvent(eventName, payload);
          kindContext.send(playerId, messageOf(eventName, payload, null));
        },
      }),
    },
  });
}
