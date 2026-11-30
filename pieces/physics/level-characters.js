// Characters over a level: a shooter's soldiers, a racer's runners. Each moves on its own every step by its kind's
// rules against the world's fixed and kinematic bodies (the level), and the online core shares them as characters,
// not as a world: each player's game predicts only its own character, everyone else is drawn a moment behind, and a
// hit is judged by what the shooter saw (stateAt and viewTickNumber). Nothing in the level moves, and characters walk
// through each other: where another player is differs in every game, so it can't be stood against. One copy of the
// level serves every room a game server runs.
import { openPiece } from "../piece/index.js";
import statement from "./piece.json.js";
import { MAXIMUM_TRIANGLE_GROUP_NUMBER, refuse, worldOf } from "./declare.js";
import { physicsEngine } from "./engine.js";
import { defineCharacterKind, walkingCharacters } from "./characters.js";
import { characterFieldsOf, characterViewOf, levelTuningOf, queriesOver } from "./sync.js";
import { createSimulation } from "./simulation.js";

const GIVEN_KEYS = ["name", "characters", "settings", "playerCharacterMode", "eventNames", "roomFields"];
/** The fields a character over a level keeps of the piece's own: no seat, nothing to ride. */
const RIDING_FIELD_NAMES = ["rideBodyNumber", "seatIndex"];
/** How long a character nobody has stepped stays in the level's memory, in seconds: one that left, or another room's that ended. */
const FORGOTTEN_AFTER_SEC = 3;
/** The room's field that says which of the level's triangle groups are off. */
const GROUPS_FIELD_NAME = "offTriangleGroupMaskNumber";

/**
 * Answers levelCharactersKind for one side's online core (its charactersKind, from index.js in a game and server.js
 * on a game server): levelCharactersKind(world, { characters, settings, ... }) is characters that each move on their
 * own over the world's level, a kind of sync for createNet(room).use and defineNetServer's kinds.
 */
export const levelCharactersKindFrom = (charactersKind) => (givenWorld, given = {}) => {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => !GIVEN_KEYS.includes(key))) refuse("unknown_argument", `levelCharactersKind takes a world, then { ${GIVEN_KEYS.join(", ")} }.`, "given", "Give the world first, then an object with any of those.");
  const world = worldOf(givenWorld);
  const kind = given.characters === undefined ? walkingCharacters() : defineCharacterKind(given.characters);
  const { settings } = openPiece(statement, { settings: given.settings });
  // The level: what doesn't move. Bodies that move, and joints, are a world's (physicsKind), never a level's.
  const level = { ...world, bodies: world.bodies.filter((body) => body.motionKind !== "moving"), joints: [] };
  const sharedFields = characterFieldsOf(kind).filter((field) => !RIDING_FIELD_NAMES.includes(field.name));
  // A level whose meshes have triangle groups (doors, bridges) switches them room by room: which are off is the room's own.
  const hasGroups = level.bodies.some((body) => body.shapes.some((shape) => shape.triangleGroupNumbers));
  const roomFields = [...(given.roomFields ?? []), ...(hasGroups ? [{ name: GROUPS_FIELD_NAME, valueKind: "integer", minimumNumber: 0, maximumNumber: 2 ** MAXIMUM_TRIANGLE_GROUP_NUMBER - 1 }] : [])];
  const sharedNames = sharedFields.map((field) => field.name);
  let startCount = 0;
  let simulation = null;
  /** Each room's number, by the core's own part of its state: one level holds every room's characters, apart. */
  const roomNumbers = new WeakMap();
  let nextRoomNumber = 1;
  /** When each character was last stepped, by its key in the level. */
  const steppedAtTickIndex = new Map();
  let lastSweptTickIndex = 0;

  const simulationFor = (tickDurationSec) => {
    simulation ??= createSimulation(physicsEngine(), level, { tickDurationSec, characterKind: kind, tuning: levelTuningOf(kind, settings), isEachCharacterAlone: true });
    return simulation;
  };
  const roomNumberOf = (roomState) => {
    const holder = roomState?.net;
    if (!holder || typeof holder !== "object") return 0;
    if (!roomNumbers.has(holder)) roomNumbers.set(holder, nextRoomNumber++);
    return roomNumbers.get(holder);
  };
  /** Takes characters nobody has stepped for a while out of the level. */
  function sweep(tickIndex, tickDurationSec) {
    if (tickIndex - lastSweptTickIndex < 1 / tickDurationSec) return;
    lastSweptTickIndex = tickIndex;
    for (const [key, atTickIndex] of steppedAtTickIndex) {
      if (Math.abs(tickIndex - atTickIndex) * tickDurationSec < FORGOTTEN_AFTER_SEC) continue;
      steppedAtTickIndex.delete(key);
      const characterIndex = simulation.characterIndexById.get(key);
      if (characterIndex !== undefined) simulation.removeCharacter(characterIndex);
    }
  }

  const netKind = charactersKind({
    name: given.name ?? "characters",
    stateFields: sharedFields,
    inputFields: kind.inputFields,
    ...(given.playerCharacterMode === undefined ? {} : { playerCharacterMode: given.playerCharacterMode }),
    ...(given.eventNames === undefined ? {} : { eventNames: given.eventNames }),
    ...(roomFields.length ? { roomFields } : {}),
    // Each new character takes the next of the world's start places, its feet on the ground.
    startState() {
      const feetM = world.startPositionsM[startCount % world.startPositionsM.length];
      startCount += 1;
      return { x: feetM.x, y: feetM.y + world.character.heightM / 2, z: feetM.z, layerNumber: world.collisionLayers.findIndex((layer) => layer.name === "character") };
    },
    step(state, input, stepContext) {
      const level = simulationFor(stepContext.tickDurationSec);
      const key = `${roomNumberOf(stepContext.roomState)}|${stepContext.characterId}`;
      let characterIndex = level.characterIndexById.get(key);
      if (characterIndex === undefined) characterIndex = level.addCharacter(key, { x: state.x, y: state.y - world.character.heightM / 2, z: state.z });
      steppedAtTickIndex.set(key, stepContext.tickIndex);
      if (hasGroups) level.setOffTriangleGroups(stepContext.room?.[GROUPS_FIELD_NAME] ?? 0);
      level.writeCharacter(characterIndex, state);
      level.stepCharacterAlone(characterIndex, input, { ...level.stepTools, ...stepContext });
      const read = level.readCharacter(characterIndex);
      for (const name of sharedNames) state[name] = read[name];
      sweep(stepContext.tickIndex, stepContext.tickDurationSec);
      return state;
    },
  });

  const viewOf = (fields, characterId) => (fields ? characterViewOf(world, kind, fields, characterId, simulation) : null);
  const clientApi = netKind.clientApi;
  netKind.clientApi = (runtime, kindContext) => {
    const characters = clientApi(runtime, kindContext);
    return Object.assign(characters, {
      world,
      settings,
      /** Where and how to draw a character this frame: its feet, facing, speed, footing and its kind's own fields; null for one not here. */
      drawnCharacter: (characterId) => viewOf(characters.drawn(characterId), characterId),
      /** A character as this game has it now. */
      characterState: (characterId) => viewOf(characters.state(characterId), characterId),
      // The level's queries (rays, casts, overlaps): the same level every side steps against, its groups as this room has them.
      ...queriesOver(() => withRoomGroups(characters)),
    });
  };
  /** The level with a room's triangle groups switched as that room has them, before it's asked anything. */
  const withRoomGroups = (characters) => {
    if (simulation && hasGroups) simulation.setOffTriangleGroups(characters.room()?.[GROUPS_FIELD_NAME] ?? 0);
    simulation?.refreshScene();
    return simulation;
  };
  const onServer = netKind.onServer;
  netKind.onServer = (state, room) => {
    const characters = onServer(state, room);
    return Object.assign(characters, {
      world,
      characterState: (characterId) => viewOf(characters.has(characterId) ? characters.state(characterId) : null, characterId),
      ...queriesOver(() => withRoomGroups(characters)),
      /** Switches one of the level's triangle groups on or off in this room (a door, a bridge), 1 to 31, for every player from the next step. */
      setTriangleGroup(groupNumber, isEnabled) {
        if (!hasGroups) refuse("no_triangle_groups", "This level's meshes have no triangleGroupNumbers.", "groupNumber", "Give a mesh triangleGroupNumbers in the world's declaration, in the game and on its game server.");
        if (!Number.isInteger(groupNumber) || groupNumber < 1 || groupNumber > MAXIMUM_TRIANGLE_GROUP_NUMBER || typeof isEnabled !== "boolean") refuse("bad_argument", `setTriangleGroup was given ${JSON.stringify(groupNumber)}, ${JSON.stringify(isEnabled)}.`, "groupNumber", `Give a group from 1 to ${MAXIMUM_TRIANGLE_GROUP_NUMBER}, then true to have it there or false to take it away.`);
        const maskNumber = characters.room()?.[GROUPS_FIELD_NAME] ?? 0;
        const bitNumber = 1 << (groupNumber - 1);
        return characters.setRoom({ [GROUPS_FIELD_NAME]: isEnabled ? maskNumber & ~bitNumber : maskNumber | bitNumber });
      },
    });
  };
  return Object.assign(netKind, { world, settings, characterKind: kind });
};
