// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/physics",
  "piece_version": "2.2.0",
  "kind": "foundation",
  "standard": "@zaisma/standard",
  "summary": "Physics that works as it's added, alone and online, for every kind of game: one world of bodies (moving, kinematic or fixed), ground for big outdoor maps, joints, wheeled vehicles, seats, collision layers and queries, with characters that move by the game's own rules. Rapier is the engine, shipped inside.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": "server.js",
  "file_paths": [
    "index.js",
    "index.d.ts",
    "world.js",
    "world.d.ts",
    "declare.js",
    "engine.js",
    "characters.js",
    "data.js",
    "rapier/rapier.d.ts",
    "simulation.js",
    "sync.js",
    "level-characters.js",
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
    "rapier/rapier.d.ts",
    "world.js",
    "world.d.ts",
    "declare.js",
    "engine.js",
    "characters.js",
    "data.js",
    "simulation.js",
    "sync.js",
    "level-characters.js",
    "piece.json.js",
    "rapier/rapier.js",
    "rapier/rapier.wasm",
    "rapier/LICENSE.txt"
  ],
  "needs": [
    {
      "name": "@zaisma/net",
      "version_range": "^2.1.0",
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
      "name": "gravity_m_per_sec_per_sec",
      "value_kind": "number",
      "default_value": 9.81,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast things fall, in metres a second each second: 9.81 is Earth's. Online, whoever runs the world decides it."
    },
    {
      "name": "bounce_pct",
      "value_kind": "number",
      "default_value": 10,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much of a hit's speed comes back, for bodies that don't say their own."
    },
    {
      "name": "grip_pct",
      "value_kind": "number",
      "default_value": 70,
      "minimum_number": 0,
      "maximum_number": 300,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much surfaces hold on (friction), for bodies that don't say their own."
    },
    {
      "name": "walk_speed_m_per_sec",
      "value_kind": "number",
      "default_value": 4.5,
      "minimum_number": 0,
      "maximum_number": 40,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast the piece's walking characters walk; running is 1.8 times this. A character kind of the game's own reads it too, as tuning.walkSpeedMPerSec."
    },
    {
      "name": "jump_height_m",
      "value_kind": "number",
      "default_value": 1,
      "minimum_number": 0,
      "maximum_number": 20,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How high the piece's walking characters jump, whatever the gravity."
    },
    {
      "name": "character_mass_kg",
      "value_kind": "number",
      "default_value": 70,
      "minimum_number": 1,
      "maximum_number": 1000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How heavy a character is beside what it walks into and pushes."
    }
  ],
  "hooks": [
    {
      "name": "before_put_back",
      "hook_kind": "decision",
      "summary": "Where the world is run, asked before something that fell out of the world is put back, with the place it started ({ id, isCharacter, roomState }); answer another place as { x, y, z } to put it there."
    },
    {
      "name": "body_hit",
      "hook_kind": "event",
      "summary": "Told when a moving body hits something hard enough to hear, with { bodyId, otherBodyId, otherCharacterId, speedMPerSec }: for a thud, dust or a rumble."
    }
  ]
};
