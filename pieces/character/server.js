// @zaisma/character, on the game server: the same definition as the online core's characters, with the game server as
// the word on every character, and hits judged here by what each attacker saw. Plain game server code: the same in
// Zaisma's rooms, in `npx @zaisma/cli play-locally` and on your own server. MIT licensed.
import { charactersKind } from "../net/server.js";
import { ABILITY_SLOT_COUNT, castOf, colorOf, defineCharacter, defineLevel, hitChanges, hitTouches, lookFields } from "./define.js";
import { refuse } from "./level.js";

export { ABILITY_SLOT_COUNT, castOf, colorOf, defineCharacter, defineLevel, hitTouches, lookFields };
export { PieceError } from "../piece/index.js";

const kinds = new WeakMap();

/**
 * The definition as the online core's characters, for defineNetServer's kinds: the same kind the game makes with
 * index.js's characterKind. Its judgeHits(state, room, tickDurationSec), called in the game server's onTick, judges
 * every open swing against where its attacker saw each target, and puts the hit on the target for everyone.
 */
export function characterKind(definition) {
  if (!definition?.isCharacterDefinition) refuse("bad_argument", "That isn't a character's definition.", "definition", "Give what defineCharacter answered: the same file the game builds it from.");
  if (kinds.has(definition)) return kinds.get(definition);
  const kind = charactersKind({
    name: definition.name,
    stateFields: definition.stateFields,
    inputFields: definition.inputFields,
    step: definition.step,
    startState: definition.startState,
  });
  // Each attacker's cast now, and whom it has hit: in the game server's memory, never in the room's state.
  const castsByRoom = new WeakMap();
  kind.judgeHits = (state, room, tickDurationSec) => {
    if (!(tickDurationSec > 0)) refuse("bad_argument", `tickDurationSec is ${tickDurationSec}.`, "tickDurationSec", "Pass onTick's own tickDurationSec.");
    const characters = kind.onServer(state, room);
    if (!castsByRoom.has(room)) castsByRoom.set(room, new Map());
    const casts = castsByRoom.get(room);
    const ids = characters.ids();
    for (const attackerId of ids) {
      const attackerState = characters.state(attackerId);
      const cast = castOf(definition, attackerState, tickDurationSec);
      if (!cast?.isHitWindowOpen) continue;
      const castKey = `${attackerState.castAbilityNumber}:${characters.tickIndex - attackerState.castTickCount}`;
      let record = casts.get(attackerId);
      if (!record || record.castKey !== castKey) casts.set(attackerId, (record = { castKey, hitIds: new Set() }));
      const viewTickNumber = characters.controllerPlayerId(attackerId) ? characters.viewTickNumber(characters.controllerPlayerId(attackerId)) : characters.tickIndex;
      for (const targetId of ids) {
        if (targetId === attackerId || record.hitIds.has(targetId) || record.hitIds.size >= cast.ability.hit.maximumTargetCount) continue;
        const targetState = characters.state(targetId);
        if (targetState.healthPointCount <= 0) continue;
        const seenState = characters.stateAt(targetId, viewTickNumber);
        if (!hitTouches(definition, cast.ability, attackerState, seenState)) continue;
        record.hitIds.add(targetId);
        const changes = hitChanges(definition, cast.ability, attackerId, targetId, attackerState, targetState, tickDurationSec, state);
        if (changes) characters.set(targetId, changes, { isTeleport: false });
      }
    }
    for (const attackerId of casts.keys()) if (!ids.includes(attackerId)) casts.delete(attackerId);
  };
  kinds.set(definition, kind);
  return kind;
}

/** Dresses a character: a look's colours and numbers into its state, for everyone. */
export function dressCharacter(serverCharacters, characterId, look) {
  return serverCharacters.set(characterId, lookFields(look), { isTeleport: false });
}
