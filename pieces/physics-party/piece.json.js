// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/physics-party",
  "piece_version": "1.0.0",
  "kind": "extension",
  "standard": "@zaisma/standard",
  "summary": "Party characters for the physics piece: they walk with momentum, push as hard as they're strong, and grab, carry and throw, several on one heavy thing lifting what one can't. How the world behaves is one setting, feel: realistic, cartoony or floppy.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": "index.js",
  "file_paths": [
    "index.js",
    "index.d.ts",
    "party.js",
    "feel.js",
    "piece.json.js",
    "README.md",
    "LICENSE.txt"
  ],
  "server_file_paths": [
    "index.js",
    "index.d.ts",
    "party.js",
    "feel.js",
    "piece.json.js"
  ],
  "needs": [
    {
      "name": "@zaisma/physics",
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
      "name": "grabbed",
      "hook_kind": "event",
      "summary": "Told when a character takes hold of a body, with { characterId, bodyId }: in every player's game as it shows there, and where the world is run."
    },
    {
      "name": "released",
      "hook_kind": "event",
      "summary": "Told when a character lets go of a body, with { characterId, bodyId, isThrown }: in every player's game as it shows there, and where the world is run."
    }
  ]
};
