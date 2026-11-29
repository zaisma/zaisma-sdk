// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/physics",
  "piece_version": "1.0.0",
  "kind": "foundation",
  "standard": "@zaisma/standard",
  "summary": "Physics that works as it's added, alone and online: one world of bodies and characters that walk, jump, push, grab, carry and throw, with its feel a setting (realistic, cartoony or floppy). Online it's a world on the online core: each player's push answers at once, several players carry one thing together, and a body at rest costs nothing.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": "server.js",
  "file_paths": [
    "index.js",
    "index.d.ts",
    "world.js",
    "declare.js",
    "feel.js",
    "engine.js",
    "simulation.js",
    "sync.js",
    "piece.json.js",
    "rapier/rapier.js",
    "rapier/rapier.wasm",
    "rapier/LICENSE.txt",
    "README.md",
    "LICENSE.txt"
  ],
  "server_file_paths": [
    "server.js",
    "server.d.ts",
    "index.d.ts",
    "world.js",
    "declare.js",
    "feel.js",
    "engine.js",
    "simulation.js",
    "sync.js",
    "piece.json.js",
    "rapier/rapier.js",
    "rapier/rapier.wasm",
    "rapier/LICENSE.txt"
  ],
  "needs": [
    {
      "name": "@zaisma/net",
      "version_range": "^2.0.0",
      "kind": "piece"
    },
    {
      "name": "@zaisma/piece",
      "version_range": "^1.0.0",
      "kind": "piece"
    }
  ],
  "settings": [
    {
      "name": "feel",
      "value_kind": "choice",
      "default_value": "floppy",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": [
        "realistic",
        "cartoony",
        "floppy"
      ],
      "summary": "How the world behaves. realistic is the world as it is; cartoony is snappy and forgiving, things fall fast, bounce and settle quickly, and a character turns on the spot; floppy is the loose blend of physics party games, where characters carry momentum, what they hold swings, and everything knocks everything else about."
    },
    {
      "name": "gravity_pct",
      "value_kind": "number",
      "default_value": 100,
      "minimum_number": 0,
      "maximum_number": 400,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How strongly things fall, as a share of the feel's own gravity: 100 as the feel has it, 16 for the moon, 0 for none."
    },
    {
      "name": "walk_speed_m_per_sec",
      "value_kind": "number",
      "default_value": 4.5,
      "minimum_number": 0,
      "maximum_number": 30,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast a character moves with its stick pushed all the way, in metres a second. Carrying something heavy slows it."
    },
    {
      "name": "jump_height_m",
      "value_kind": "number",
      "default_value": 1,
      "minimum_number": 0,
      "maximum_number": 20,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How high a character's jump reaches, in metres, whatever the gravity."
    },
    {
      "name": "carry_strength_kg",
      "value_kind": "number",
      "default_value": 25,
      "minimum_number": 0,
      "maximum_number": 10000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The weight one character carries with ease, in kilograms. Its hands pull a little harder than that and no more, so a heavier thing only drags or tips for one character and lifts for several: their strengths add up."
    },
    {
      "name": "reach_m",
      "value_kind": "number",
      "default_value": 1,
      "minimum_number": 0.2,
      "maximum_number": 10,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far in front of it a character reaches to grab something, in metres."
    },
    {
      "name": "throw_speed_m_per_sec",
      "value_kind": "number",
      "default_value": 6,
      "minimum_number": 0,
      "maximum_number": 60,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast a thrown thing leaves a character's hands, in metres a second; a thing heavier than the character carries with ease leaves slower."
    }
  ],
  "hooks": [
    {
      "name": "before_grab",
      "hook_kind": "decision",
      "summary": "Where the world is run (the game server, the host's game on the relay, or a game played alone), asked before a character holds a body, with true and the grab ({ characterId, bodyId, roomState }); answer false to refuse it."
    },
    {
      "name": "before_put_back",
      "hook_kind": "decision",
      "summary": "Where the world is run, asked before something that fell out of the world is put back, with the place it started ({ id, isCharacter, roomState }); answer another place as { x, y, z } to put it there."
    },
    {
      "name": "grabbed",
      "hook_kind": "event",
      "summary": "Told when a character takes hold of a body, with { characterId, bodyId }: in every player's game as it shows there, and where the world is run."
    },
    {
      "name": "released",
      "hook_kind": "event",
      "summary": "Told when a character lets go of a body, with { characterId, bodyId, isThrown }: in every player's game as it shows there, and where the world is run."
    },
    {
      "name": "body_hit",
      "hook_kind": "event",
      "summary": "Told when a moving body hits something hard enough to hear, with { bodyId, otherBodyId, otherCharacterId, speedMPerSec }: for a thud, dust or a rumble."
    }
  ]
};
