// Characters: things that each move on their own every step from inputs, like a player's character or a bot. A
// piece declares what a character shares (its state's fields, its input's fields) and how it moves (step); the
// core decides how it's sent:
//
// - With a game server, the server is the word. Each player's game moves its own character at once from its own
//   inputs (prediction), a few steps ahead of the server so each input is there before its step; when the server's
//   state for a step arrives and differs from what the game had at that step, the game goes back to it and runs
//   its inputs since again, and what was off eases away instead of jumping. The server takes one input a step,
//   never more, holds the last one a moment when one is late, and never loses a press.
// - On the relay, each player's game is the word on its own character and the host's on the bots.
// - Everyone else's characters are drawn a moment behind, blended between snapshots, with a short guess when one
//   is late, and the game server keeps a second of where everyone was so a hit can be judged by what the attacker saw.
import { createObjectAdaptor } from "../simulation.js";
import { defineShape } from "../shape.js";
import { refuse, refuseUnknown } from "../wire.js";
import { checkKindName } from "./define.js";
import { checkEventNames, simulatedClientApi, simulatedKind, simulatedServerApi } from "./world.js";

const PLAYER_CHARACTER_MODES = ["on_join", "by_game"];
const ENTITY_KIND_NAME = "character";

/**
 * Characters. stateFields and inputFields declare what a character shares and what moves it (index.d.ts,
 * "Shapes"); step(state, input, stepContext) answers the state one fixed step later, the same function in every
 * player's game and on the game server; startState(characterId) answers where a character starts (fields left
 * out start at their defaults). playerCharacterMode "on_join" (the default) gives every player a character as
 * they join, with their id; "by_game" leaves it to the game. name tells two kinds of character in one room apart.
 */
export function charactersKind(given) {
  refuseUnknown(given, ["name", "stateFields", "inputFields", "step", "startState", "playerCharacterMode", "eventNames"], "charactersKind");
  const { name = "characters", step, startState = null, playerCharacterMode = "on_join" } = given ?? {};
  checkKindName(name);
  const stateShape = defineShape(given?.stateFields, { what: "stateFields", isPressAllowed: false });
  const inputShape = defineShape(given?.inputFields, { what: "inputFields", isPressAllowed: true });
  if (typeof step !== "function") refuse("step_missing", "charactersKind needs step: how a character moves in one fixed step.", "step", "Give step(state, input, { characterId, tickDurationSec, isReplay }) answering the next state, the same function in the game and on its game server.");
  if (startState !== null && typeof startState !== "function") refuse("bad_argument", "startState isn't a function.", "startState", "Give startState(characterId) answering the fields a character starts with, or leave it out.");
  if (!PLAYER_CHARACTER_MODES.includes(playerCharacterMode)) refuse("bad_argument", `playerCharacterMode is ${JSON.stringify(playerCharacterMode)}.`, "playerCharacterMode", `Use: ${PLAYER_CHARACTER_MODES.join(", ")}.`);
  const idleInput = inputShape.defaults();
  const definition = {
    name,
    entityKinds: [{ name: ENTITY_KIND_NAME, shape: stateShape, hasInput: true }],
    inputShape,
    isIndependent: true,
    isInputShared: false,
    relayAuthorityKind: "controller",
    toleranceStepCount: 0,
    playerEntityKindName: playerCharacterMode === "on_join" ? ENTITY_KIND_NAME : null,
    startState: startState ? (characterId) => startState(characterId) : null,
    declaredEntities: [],
    eventNames: checkEventNames(given?.eventNames),
    open: () =>
      createObjectAdaptor({
        stepEntity: (state, input, stepContext) =>
          step(state, input, { characterId: stepContext.entityId, tickDurationSec: stepContext.tickDurationSec, tickIndex: stepContext.tickIndex, isReplay: stepContext.isReplay, isInCharge: stepContext.isInCharge, emit: stepContext.emit }),
        idleInput,
      }),
  };
  return simulatedKind({
    name,
    definition,
    clientApi(runtime, kindContext) {
      const shared = simulatedClientApi(runtime, kindContext, { noun: "character", defaultEntityKindName: ENTITY_KIND_NAME });
      const addOwn = () => {
        if (kindContext.authorityKind === "host" && playerCharacterMode === "on_join" && !kindContext.isSpectator && !runtime.entitiesById.has(kindContext.myPlayerId)) shared.add(kindContext.myPlayerId);
      };
      addOwn();
      // Moved to another room: this player's own character starts again there.
      kindContext.onReset(addOwn);
      return {
        ...shared,
        stateShape,
        inputShape,
        /** This player's own character's id: their player id. */
        get ownCharacterId() {
          return kindContext.myPlayerId;
        },
        /**
         * This player's input from now on (or with characterId, a bot this game moves). viewTickNumber says which step
         * the player is seeing everyone else at, when the game draws them itself: a hit is judged by it.
         */
        setInput(input, setOptions) {
          refuseUnknown(setOptions, ["characterId", "viewTickNumber"], "setOptions");
          if (setOptions?.viewTickNumber !== undefined && !(typeof setOptions.viewTickNumber === "number" && Number.isFinite(setOptions.viewTickNumber))) refuse("bad_argument", `setOptions.viewTickNumber is ${JSON.stringify(setOptions.viewTickNumber)}.`, "viewTickNumber", "Give the step (with its fraction) the player is seeing everyone else at, like drawnTickNumber answers, or leave it out.");
          return shared.setInput(input, setOptions?.characterId, setOptions?.viewTickNumber);
        },
        add(characterId, addOptions) {
          refuseUnknown(addOptions, ["state"], "addOptions");
          return shared.add(characterId, addOptions);
        },
      };
    },
    serverApi(runtime, kindContext) {
      const shared = simulatedServerApi(runtime, kindContext, { defaultEntityKindName: ENTITY_KIND_NAME });
      return {
        ...shared,
        add(characterId, addOptions) {
          refuseUnknown(addOptions, ["state"], "addOptions");
          return shared.add(characterId, addOptions);
        },
        get tickIndex() {
          return shared.tickIndex;
        },
      };
    },
  });
}
